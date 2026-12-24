import { buildSetup, connectLive } from "./live.js";
import { searchWeb } from "./search.js";

const TICK_MS = 100;
const SILENCE = Buffer.alloc(3200);   // 100 ms at 16 kHz, 16-bit

// Loudness from 0 to 1. A person near their microphone is usually above 0.03.
const LOUD = 0.012;                   // someone is talking
const LOUD_OVER_NOVA = 0.03;          // someone is talking over the assistant, not just echo
const SWITCH_SPEAKER = 2;             // how much louder a second person must be to take over
const KEEP_OPEN_MS = 700;             // keep sending this long after the last loud sound
const ECHO_TAIL_MS = 300;             // speakers and network lag behind the server a little

const CAPTION_PAUSE_MS = 2500;
const NUDGE_AFTER_MS = 3500;          // it finished its turn without a word
const NUDGE_IF_BUSY_MS = 10_000;      // it may still be working, and a nudge would interrupt that
const GIVE_UP_AFTER_MS = 20_000;
const QUOTA_WAIT_MS = 65_000;         // Gemini's per-minute limits clear in a minute
const MAX_FAILURES = 5;

const loudness = (pcm) => {
    let sum = 0;
    for (let i = 0; i < pcm.length; i += 2) sum += (pcm.readInt16LE(i) / 32768) ** 2;
    return Math.sqrt(sum / (pcm.length / 2));
};

const wordsOf = (text) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];

// Gemini's daily limits start again at midnight in California
const dailyReset = (timeZone) => {
    const [hours, minutes] = new Date()
        .toLocaleTimeString("en-GB", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit" })
        .split(":").map(Number);
    const reset = new Date(Date.now() + (24 * 60 - hours * 60 - minutes) * 60_000);
    return reset.toLocaleTimeString("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
};

const explain = (reason) => {
    if (/api.?key|unauthenticated|permission/i.test(reason)) {
        return { fatal: true, message: `Gemini refused the key. Check GEMINI_API_KEY in Backend/.env, then restart. It said: ${reason}` };
    }
    if (/quota|exhausted|rate.?limit|billing/i.test(reason)) return { quota: true };
    if (/not found|not supported for/i.test(reason)) {
        return { fatal: true, message: `Your key can't use this Gemini voice model. Try another ASSISTANT_LIVE_MODEL in Backend/.env. It said: ${reason}` };
    }
    return { fatal: false, message: `The assistant can't reach Gemini. It said: ${reason}` };
};

// The assistant in one meeting. Everyone's microphone comes in, the person talking is
// passed on to Gemini, and Gemini's voice goes back out to everyone.
export class AssistantSession {
    constructor({ config, emit, onEnd, connect = connectLive, search = searchWeb }) {
        Object.assign(this, { config, emit, onEnd, connect, search });
        this.language = "auto";
        this.failures = 0;
        this.quotaAt = -Infinity;    // when Gemini last said a limit was reached
        this.plain = 0;              // how much is left out of the setup, see live.js
        this.ready = false;
        this.ended = false;
        this.shownStatus = "";

        // Listening
        this.mics = new Map();       // socket id -> { name, level, heardAt, loudAt, recent: last quiet chunks }
        this.floor = null;           // the person being passed on to Gemini
        this.open = false;           // whether their sound is being sent right now
        this.loudChunks = 0;
        this.lastLoudAt = 0;
        this.lastSentAt = 0;
        this.held = [];              // sound kept back while the assistant speaks

        // Speaking
        this.playEndsAt = 0;
        this.generating = false;     // Gemini is partway through a reply
        this.dropReply = false;      // the rest of this reply was talked over
        this.thinkingUntil = 0;
        this.wantedAt = 0;           // when someone called it by name or pressed "Ask"
        this.nudged = false;
        this.passed = false;         // it finished its turn without a word
        this.searches = new Map();   // web searches under way: id -> AbortController
        this.links = [];             // where the coming reply is from
        this.texts = [];             // chat to pass on once it stops speaking

        // Transcript
        this.userLine = null;
        this.ownLine = "";
        this.history = [];

        this.start();
        this.ticker = setInterval(() => this.tick(), TICK_MS);
        this.maxTimer = setTimeout(
            () => this.end(`${config.name} left after ${config.maxMinutes} minutes, its time limit. You can add it again.`),
            config.maxMinutes * 60_000
        );
    }

    // ---- connection ----

    start() {
        this.ready = false;
        this.reconnectSoon = false;
        this.generating = false;
        this.dropReply = false;
        this.cancelSearches();
        const setup = buildSetup({
            config: this.config,
            language: this.language,
            handle: this.handle,
            earlier: this.handle ? "" : this.history.join("\n"),
            plain: this.plain,
        });
        this.live = this.connect({
            config: this.config,
            setup,
            onReady: () => {
                this.ready = true;
                this.readyAt = Date.now();
                console.log(`${this.config.name} is connected to ${this.config.liveModel}.`);
            },
            onMessage: (message) => this.receive(message),
            onClose: (details) => this.connectionLost(details),
        });
    }

    connectionLost({ reason, wasReady }) {
        if (this.ended) return;
        this.ready = false;
        console.error(`${this.config.name} lost its connection: ${reason}`);
        this.cancelSearches();
        const { fatal, quota, message } = explain(reason);
        if (quota) {
            this.waitForQuota(reason);
            return;
        }
        if (wasReady && Date.now() - this.readyAt > 30_000) {
            this.failures = 0; // it was working, so just come back
        } else if (this.handle) {
            this.handle = undefined; // the old conversation may be the reason we were refused
        } else {
            this.plain = Math.min(2, this.plain + 1); // or one of the optional settings
        }
        this.failures += 1;
        if (fatal || this.failures > MAX_FAILURES) {
            this.emit("assistant-error", message);
            this.end();
            return;
        }
        this.retryTimer = setTimeout(() => this.start(), 250 * 2 ** (this.failures - 1));
    }

    // The refusal doesn't say which limit it was. A minute's wait settles it.
    waitForQuota(reason) {
        const { name, timeZone } = this.config;
        if (Date.now() - this.quotaAt < 2 * QUOTA_WAIT_MS) {
            this.emit("assistant-error", `Gemini's free limit for today is used up, so waiting a minute won't help. It starts again at ${dailyReset(timeZone)}. It said: ${reason}`);
            this.end();
            return;
        }
        this.quotaAt = Date.now();
        this.emit("assistant-error", `Gemini's free limit was reached. ${name} will try again by itself in about a minute.`);
        this.retryTimer = setTimeout(() => this.start(), QUOTA_WAIT_MS);
    }

    reconnect() {
        clearTimeout(this.retryTimer);
        this.live.close();
        this.start();
    }

    setLanguage(language) {
        if (language === this.language) return;
        this.language = language;
        this.stopVoice();
        this.reconnect();
    }

    // ---- listening ----

    get speaking() {
        return Date.now() < this.playEndsAt;
    }

    hearMic(id, name, pcm) {
        if (this.ended || !this.ready) return;
        const now = Date.now();
        const level = loudness(pcm);
        const loud = level >= LOUD;

        let mic = this.mics.get(id);
        if (!mic) this.mics.set(id, (mic = { name, level: 0, loudAt: 0, recent: [] }));
        mic.level = Math.max(level, mic.level * 0.8);
        mic.heardAt = now;
        if (loud) mic.loudAt = now;

        // Pass on one person at a time. When two laptops share a room, both microphones
        // hear the same voice, and sending both would garble it.
        const other = this.floor !== mic && this.floor;
        const free = !other || now - other.loudAt > 400 || mic.level > other.level * SWITCH_SPEAKER;
        if (this.floor !== mic && loud && free) this.floor = mic;
        if (this.floor !== mic) {
            this.remember(mic, pcm);
            return;
        }

        if (now < this.playEndsAt + ECHO_TAIL_MS) this.hearOverOwnVoice(pcm, level);
        else {
            // Someone who began talking just as the assistant finished
            const held = this.held;
            this.held = [];
            if (held.filter((chunk) => chunk.loud).length >= 2) {
                held.forEach((chunk) => this.passOn(mic, chunk.pcm, chunk.loud));
            }
            this.passOn(mic, pcm, loud);
        }
    }

    // Keep the last 150 ms, so the start of a word isn't lost
    remember(mic, pcm) {
        mic.recent.push(pcm);
        if (mic.recent.length > 3) mic.recent.shift();
    }

    passOn(mic, pcm, loud) {
        const now = Date.now();
        if (loud) {
            this.lastLoudAt = now;
            this.loudChunks += 1;
            this.open = true;
        }
        if (!this.open) {
            this.remember(mic, pcm);
            return;
        }
        for (const chunk of [...mic.recent, pcm]) this.live.sendAudio(chunk);
        mic.recent = [];
        this.lastSentAt = now;
    }

    // While it speaks, its own voice can leak back into a microphone, and a cough or an
    // "okay" shouldn't cut it off. Only about 300 ms of clear speech counts as interrupting.
    hearOverOwnVoice(pcm, level) {
        this.held.push({ pcm, loud: level >= LOUD_OVER_NOVA });
        if (this.held.length > 10) this.held.shift();
        if (this.held.filter((chunk) => chunk.loud).length < 6) return;

        const held = this.held;
        this.held = [];
        if (this.speaking) console.log(`${this.floor.name} interrupted ${this.config.name}.`);
        this.stopVoice();
        this.playEndsAt = 0; // listen normally straight away
        held.forEach((chunk) => this.passOn(this.floor, chunk.pcm, chunk.loud));
    }

    leave(id) {
        if (this.floor === this.mics.get(id)) this.floor = null;
        this.mics.delete(id);
    }

    hearChat(name, text) {
        this.texts.push(`[Chat message from ${name}: ${text}]`);
        this.addHistory(`${name} (chat)`, text);
        if (this.isCalled(text)) this.want();
    }

    ask(name) {
        this.stopVoice();
        this.texts.push(`[${name} pressed the button that asks you to speak. Give your view on the discussion out loud now.]`);
        this.want();
    }

    // With one open microphone, that person can only be talking to the assistant
    get oneToOne() {
        return [...this.mics.values()].filter((mic) => Date.now() - mic.heardAt < 5000).length === 1;
    }

    isCalled(text) {
        const spoken = ` ${wordsOf(text).join(" ")} `;
        return this.config.wakeWords.some((word) => spoken.includes(` ${wordsOf(word).join(" ")} `));
    }

    want() {
        this.wantedAt = Date.now();
        this.nudged = false;
        this.passed = false;
        this.thinkingUntil = Date.now() + GIVE_UP_AFTER_MS;
    }

    // ---- speaking ----

    receive({ serverContent, toolCall, toolCallCancellation, goAway, sessionResumptionUpdate }) {
        if (this.ended) return;
        if (goAway) this.reconnectSoon = true;
        if (sessionResumptionUpdate?.resumable && sessionResumptionUpdate.newHandle) {
            this.handle = sessionResumptionUpdate.newHandle;
        }
        if (toolCall?.functionCalls?.length) {
            // "Let me check" is finished. The answer comes as a new reply.
            this.generating = false;
            this.finishOwnLine();
            toolCall.functionCalls.forEach((call) => this.lookUp(call));
        }
        if (toolCallCancellation) this.cancelSearches(toolCallCancellation.ids);
        if (!serverContent) return;

        if (serverContent.inputTranscription?.text) this.heardWords(serverContent.inputTranscription.text);
        if (serverContent.interrupted) {
            this.stopVoice();
            this.generating = false;
            this.dropReply = false;
        }
        for (const part of serverContent.modelTurn?.parts || []) {
            if (part.inlineData?.data) this.say(part.inlineData);
        }
        if (serverContent.outputTranscription?.text && !this.dropReply) {
            this.ownLine += serverContent.outputTranscription.text;
            this.caption("assistant", this.config.name, this.ownLine, false);
        }
        if (serverContent.generationComplete) this.generating = false;
        if (serverContent.turnComplete) {
            this.generating = false;
            this.dropReply = false;
            this.passed = Boolean(this.wantedAt);
            // It chose to stay quiet
            if (!this.speaking && !this.wantedAt) this.thinkingUntil = 0;
        }
    }

    say({ data, mimeType }) {
        if (this.dropReply) return;
        const pcm = Buffer.from(data, "base64");
        if (pcm.length <= 4) return;
        const sampleRate = Number(/rate=(\d+)/.exec(mimeType || "")?.[1]) || 24000;
        const now = Date.now();
        if (!this.speaking && !this.generating) {
            this.finishUserLine();
            this.held = [];
            this.open = false;
            if (this.lastLoudAt || this.wantedAt) {
                console.log(`${this.config.name} started speaking ${now - Math.max(this.lastLoudAt, this.wantedAt)} ms after the last words.`);
            }
        }
        this.generating = true;
        this.thinkingUntil = 0;
        this.wantedAt = 0;
        this.loudChunks = 0;
        this.playEndsAt = Math.max(now, this.playEndsAt) + (pcm.length / 2 / sampleRate) * 1000;
        this.emit("assistant-audio", { pcm, sampleRate });
        this.showStatus();
    }

    async lookUp({ id, name, args }) {
        const { live } = this;
        const abort = new AbortController();
        this.searches.set(id, abort);
        this.showStatus();
        let result;
        try {
            const found = await this.search(args || {}, { apiKey: this.config.searchKey, signal: abort.signal });
            console.log(`${this.config.name} searched the web for: ${args.query}`);
            result = { result: found };
        } catch (error) {
            if (!abort.signal.aborted) {
                const hint = this.config.searchKey ? "" : " (a free TAVILY_API_KEY makes searches reliable)";
                console.error(`${this.config.name}'s web search failed: ${error.message}${hint}`);
            }
            result = { error: `The search failed: ${error.message}` };
        }
        // Cancelled, or the connection changed meanwhile
        if (this.searches.get(id) !== abort) return;
        this.searches.delete(id);
        if (this.ended || this.live !== live) return;

        live.sendToolResult({ id, name }, result);
        this.want();
        for (const { url, title } of result.result?.results || []) {
            if (/^https?:\/\//.test(url) && !this.links.some((link) => link.url === url)) {
                this.links.push({ url, title: title || url });
            }
        }
    }

    cancelSearches(ids = [...this.searches.keys()]) {
        for (const id of ids) {
            this.searches.get(id)?.abort();
            this.searches.delete(id);
        }
    }

    stopVoice() {
        if (this.generating) this.dropReply = true;
        if (this.speaking) {
            this.playEndsAt = Date.now();
            this.emit("assistant-stop");
        }
        this.finishOwnLine(true);
    }

    // ---- transcript ----

    caption(id, name, text, final) {
        if (text.trim()) this.emit("assistant-caption", { id, name, text: text.trim(), final });
    }

    addHistory(name, text) {
        this.history.push(`${name}: ${text.trim()}`);
        if (this.history.length > 40) this.history.shift();
    }

    heardWords(text) {
        const name = this.floor?.name || "Someone";
        if (this.userLine && this.userLine.name !== name) this.finishUserLine();
        this.userLine ??= { name, text: "" };
        this.userLine.text += text;
        this.caption("people", name, this.userLine.text, false);
        clearTimeout(this.captionTimer);
        this.captionTimer = setTimeout(() => this.finishUserLine(), CAPTION_PAUSE_MS);
        if (!this.userLine.called && !this.speaking && (this.oneToOne || this.isCalled(this.userLine.text))) {
            this.userLine.called = true;
            this.want();
        }
    }

    finishUserLine() {
        clearTimeout(this.captionTimer);
        const line = this.userLine;
        this.userLine = null;
        if (!line?.text.trim()) return;
        this.caption("people", line.name, line.text, true);
        this.addHistory(line.name, line.text);
    }

    finishOwnLine(interrupted = false) {
        const text = this.ownLine;
        this.ownLine = "";
        if (text.trim()) {
            this.caption("assistant", this.config.name, interrupted ? `${text.trim()} …` : text, true);
            this.addHistory(this.config.name, text);
            if (this.links.length) this.emit("assistant-sources", { links: this.links });
        }
        if (text.trim() || interrupted) this.links = [];
    }

    // ---- ten times a second ----

    get status() {
        if (this.speaking) return "speaking";
        if (this.searches.size) return "searching";
        if (this.generating && !this.dropReply) return "speaking";
        if (!this.ready) return "connecting";
        if (this.open && Date.now() - this.lastLoudAt < 400) return "hearing";
        return Date.now() < this.thinkingUntil ? "thinking" : "listening";
    }

    showStatus() {
        const status = this.status;
        const who = status === "hearing" ? this.floor?.name || "" : "";
        if (this.ended || this.shownStatus === status + who) return;
        this.shownStatus = status + who;
        this.emit("assistant-status", { status, who });
    }

    tick() {
        const now = Date.now();

        if (this.open && now - this.lastLoudAt > KEEP_OPEN_MS) {
            this.open = false;
            // Long enough to be words: the assistant is now deciding what to say
            if (this.loudChunks >= 5) this.thinkingUntil = Math.max(this.thinkingUntil, now + 4000);
            this.loudChunks = 0;
        }
        // Gemini needs to hear the quiet to know that someone has finished
        if (this.ready && now - this.lastSentAt >= 150) this.live.sendAudio(SILENCE);

        if (!this.speaking && (!this.generating || this.dropReply) && this.ready && this.texts.length) {
            this.live.sendText(this.texts.join("\n"));
            this.texts = [];
        }
        if (!this.speaking && !this.generating && !this.searches.size) {
            this.finishOwnLine();
            if (this.wantedAt && !this.open) this.checkForAnswer(now - Math.max(this.wantedAt, this.lastLoudAt));
            if (this.reconnectSoon && !this.open && now > this.thinkingUntil) this.reconnect();
        }
        this.showStatus();
    }

    checkForAnswer(waited) {
        if (waited > GIVE_UP_AFTER_MS) {
            this.wantedAt = 0;
            this.thinkingUntil = 0;
            console.error(`${this.config.name} got no answer from Gemini in ${GIVE_UP_AFTER_MS / 1000} seconds.`);
            this.emit("assistant-error", "Gemini didn't answer. Its free service may be busy, so try again.");
        } else if (waited > (this.passed ? NUDGE_AFTER_MS : NUDGE_IF_BUSY_MS) && !this.nudged && this.ready) {
            this.nudged = true;
            this.live.sendText("[Someone is waiting for your answer. Give it out loud now.]");
        }
    }

    end(reason = "") {
        if (this.ended) return;
        this.finishUserLine();
        this.stopVoice();
        this.ended = true;
        this.cancelSearches();
        clearInterval(this.ticker);
        clearTimeout(this.maxTimer);
        clearTimeout(this.retryTimer);
        this.live.close();
        this.onEnd(reason);
    }
}
