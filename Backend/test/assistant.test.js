import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { loadAssistantConfig } from "../src/assistant/config.js";
import { AssistantSession } from "../src/assistant/session.js";
import { createAssistantManager } from "../src/assistant/index.js";
import { createBrain } from "../src/assistant/brain.js";

const config = { ...loadAssistantConfig({ GEMINI_API_KEY: "k" }), pauseMs: 20, cooldownMs: 10_000, checkGapMs: 0 };

const setup = ({ reply, durationMs = 30, ...overrides } = {}) => {
    const events = [];
    const asked = [];
    const session = new AssistantSession({
        config: { ...config, ...overrides },
        brain: {
            async *reply(request) {
                asked.push(request);
                yield* await reply(request, asked.length);
            },
        },
        timeToSay: () => durationMs,
        emit: (event, ...args) => events.push([event, ...args]),
        onEnd: (reason) => events.push(["ended", reason]),
    });
    const said = () => events.filter(([e, c]) => e === "assistant-caption" && c.id === "assistant").map(([, c]) => c.text);
    return { session, events, asked, said };
};

test("speaks after a pause, and remembers what it said", async () => {
    const { session, asked, said } = setup({ reply: async () => ["I prefer plan B."] });
    session.hearText("1", "Akshat", { text: "Should we do plan A or B?", isFinal: true });
    await sleep(120);
    assert.deepEqual(said(), ["I prefer plan B."]);
    session.hearText("1", "Akshat", { text: "Nova, why is that", isFinal: true });
    await sleep(120);
    assert.match(asked[1].chunks[1], /Nova \(you\): I prefer plan B\.\nAkshat: Nova, why/);
    assert.equal(asked[1].mustAnswer, true);
    session.end();
});

test("stays quiet when the model passes", async () => {
    const { session, said, events } = setup({ reply: async () => [] });
    session.hearText("1", "A", { text: "how was your weekend", isFinal: true });
    await sleep(80);
    assert.deepEqual(said(), []);
    assert.equal(events.at(-1)[1], "listening");
    session.end();
});

test("cooldown limits unasked comments, but its name gets through", async () => {
    const { session, asked } = setup({ reply: async () => ["Yes."] });
    session.hearText("1", "A", { text: "first topic", isFinal: true });
    await sleep(120);
    session.hearText("1", "A", { text: "second topic", isFinal: true });
    await sleep(80);
    assert.equal(asked.length, 1);
    session.hearText("1", "A", { text: "नोवा तुम क्या सोचते हो", isFinal: true });
    await sleep(80);
    assert.equal(asked.length, 2);
    assert.match(asked[1].chunks[1], /second topic/);
    session.end();
});

test("stops when interrupted, but not for its own echo or a lone okay", async () => {
    const { session, events } = setup({ reply: async () => ["We should launch in March.", "It is cheaper."], durationMs: 5000 });
    session.hearText("1", "A", { text: "when do we launch", isFinal: true });
    await sleep(60);
    session.hearText("1", "A", { text: "we should launch in march", isFinal: false });
    session.hearText("1", "A", { text: "okay", isFinal: true });
    assert.equal(session.status, "speaking");
    assert.ok(!events.some(([e]) => e === "assistant-stop"));
    session.hearText("1", "A", { text: "no that is too early", isFinal: false });
    assert.ok(events.some(([e]) => e === "assistant-stop"));
    // Only the sentence people heard is remembered
    assert.ok(session.pending.some((l) => l.includes("We should launch in March. [interrupted]")));
    assert.ok(!session.pending.some((l) => l.includes("cheaper")));
    session.end();
});

test("someone talking while it thinks makes it think again", async () => {
    const { session, asked, said } = setup({
        reply: async (_request, n) => { if (n === 1) await sleep(60); return [`answer ${n}.`]; },
    });
    session.hearText("1", "A", { text: "Nova what do you think", isFinal: true });
    await sleep(40);
    session.hearText("1", "A", { text: "about the budget", isFinal: true });
    await sleep(150);
    assert.deepEqual(said(), ["answer 2."]);
    assert.equal(asked[1].mustAnswer, true);
    session.end();
});

test("a failed reply is reported and it keeps listening", async (t) => {
    t.mock.method(console, "error", () => {});
    const { session, events } = setup({ reply: async () => { throw Object.assign(new Error("bad key"), { status: 401 }); } });
    session.ask("A");
    await sleep(50);
    assert.match(events.find(([e]) => e === "assistant-error")[1], /GEMINI_API_KEY/);
    assert.equal(session.status, "listening");
    session.end();
});

test("silent checks are spaced out to save free requests", async () => {
    const { session, asked } = setup({ reply: async () => [], checkGapMs: 150 });
    session.hearText("1", "A", { text: "one", isFinal: true });
    await sleep(50);
    session.hearText("1", "A", { text: "two", isFinal: true });
    await sleep(50);
    assert.equal(asked.length, 1);
    await sleep(120);
    assert.equal(asked.length, 2);
    session.end();
});

test("only hears the meeting while it is added", () => {
    const sent = [];
    const manager = createAssistantManager({ config, brain: {}, emitToRoom: (...args) => sent.push(args) });
    const captions = () => sent.filter(([, event]) => event === "assistant-caption").length;
    const hear = (room) => manager.heard(room, "1", "A", { text: "hello", final: false });
    hear("room");
    assert.equal(captions(), 0);
    manager.add("room", "A");
    hear("room");
    hear("other room");
    manager.heard("room", "1", "A", { text: { bad: 1 } });
    manager.heard("room", "1", "A", null);
    assert.equal(captions(), 1);
    manager.remove("room", "A");
    hear("room");
    assert.equal(captions(), 1);
    assert.equal(sent.at(-1)[2].active, false);
});

test("says when the key is missing", () => {
    const manager = createAssistantManager({ config: loadAssistantConfig({}), emitToRoom() {} });
    assert.match(manager.add("room", "A"), /GEMINI_API_KEY/);
});

const askBrain = async (deltas, mustAnswer = false) => {
    let request;
    const sse = deltas.map((content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`).join("") + "data: [DONE]\n\n";
    const bytes = new TextEncoder().encode(sse);
    // Tiny pieces, so letters and lines are split across them
    const body = new ReadableStream({
        start(controller) {
            for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
            controller.close();
        },
    });
    const fetchImpl = async (url, options) => { request = { url, ...options }; return new Response(body); };
    const out = [];
    for await (const s of createBrain({ config, fetchImpl }).reply({ chunks: ["A: hi\n", "B: yo\n"], mustAnswer })) out.push(s);
    return { out, request };
};

test("brain splits a streamed reply into sentences", async () => {
    const { out, request } = await askBrain(["Pa", "ssing 3.5 per", "cent is fine. ", "मुझे ठीक लगता है। I", " agree"], true);
    assert.deepEqual(out, ["Passing 3.5 percent is fine.", "मुझे ठीक लगता है।", "I agree"]);
    assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    assert.equal(request.headers.Authorization, "Bearer k");
    assert.match(JSON.parse(request.body).messages[1].content, /A: hi\nB: yo\n/);
});

test("brain says nothing on PASS", async () => {
    assert.deepEqual((await askBrain(["PA", "SS"])).out, []);
    assert.deepEqual((await askBrain(["PASS", "\n"])).out, []);
});

test("brain reports a used-up free limit", async () => {
    const brain = createBrain({ config, fetchImpl: async () => new Response("quota", { status: 429 }) });
    await assert.rejects(brain.reply({ chunks: ["A: hi\n"] }).next(), { status: 429 });
});
