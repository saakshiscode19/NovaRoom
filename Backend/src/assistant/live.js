import { createRequire } from "node:module";

// One connection to Gemini's Live API: sound goes in, sound comes out.
// https://ai.google.dev/api/live

const CONNECT_TIMEOUT_MS = 10_000;

// Node 22 and newer have WebSocket built in. On older ones, use the copy Socket.IO installed.
const WebSocketClient = globalThis.WebSocket || (() => {
    const require = createRequire(import.meta.url);
    return createRequire(require.resolve("engine.io"))("ws").WebSocket;
})();

const LANGUAGE_RULES = {
    auto: `Reply in the language of the person who spoke last, every time. If they spoke English, reply only in English, even when they have an Indian accent. If they spoke Hindi, reply in Hindi. If they mixed the two, mix them the same way. Never change language on your own.`,
    english: `Always reply in English, whatever language people speak.`,
    hindi: `Always reply in Hindi, whatever language people speak.`,
};

const instructions = ({ name, language, earlier }) => `You are ${name}, taking part in a live voice meeting as one of the people in it. You hear everyone in the meeting, one voice at a time, and everyone hears you.

LANGUAGE: ${LANGUAGE_RULES[language]}

Behave like a thoughtful colleague:
- Always answer when someone says your name, asks you something, or replies to what you just said.
- If you only ever hear one voice, that person is talking to you, so answer them every time, unless they are clearly presenting to others.
- Have opinions. When you think an idea is weak, say so politely and give the reason. When you prefer an option, name it.
- When several people are talking to each other, speak up only if a question goes unanswered or you have a fact, a risk, or an idea that changes what they do next. Otherwise stay silent.
- Never pretend to be human. If someone asks, say you are an AI.
- You can't look things up or take actions. If you are unsure of a fact, say so.

Speak naturally and get to the point: answer in the first sentence, then add at most two more, unless someone asks for detail.
Typed messages in square brackets come from the meeting app or its chat. Don't read them out.${earlier ? `

You were already in this meeting. What was said so far, for reference only:
<transcript>
${earlier}
</transcript>` : ""}`;

// `basic` leaves out the fine tuning, in case the service refuses part of it.
export const buildSetup = ({ config, language = "auto", handle, earlier, basic = false }) => ({
    setup: {
        model: `models/${config.liveModel}`,
        generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: config.voice } } },
        },
        systemInstruction: { parts: [{ text: instructions({ name: config.name, language, earlier }) }] },
        inputAudioTranscription: basic ? {} : {
            languageCodes: config.languages,
            customVocabulary: [config.name],
        },
        outputAudioTranscription: {},
        sessionResumption: handle ? { handle } : {},
        // Forget the oldest minutes, so long meetings stay quick and within the free limits
        contextWindowCompression: basic
            ? { slidingWindow: {} }
            : { triggerTokens: 16000, slidingWindow: { targetTokens: 8000 } },
        ...(!basic && {
            realtimeInputConfig: {
                automaticActivityDetection: { silenceDurationMs: config.pauseMs, prefixPaddingMs: 100 },
            },
        }),
    },
});

// Calls onMessage for each message, and onClose once with { reason, wasReady }.
export const connectLive = ({ config, setup, onReady, onMessage, onClose }) => {
    const socket = new WebSocketClient(`${config.liveUrl}?key=${encodeURIComponent(config.apiKey)}`);
    socket.binaryType = "arraybuffer";
    let ready = false;
    let closed = false;

    const finish = (reason) => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        socket.close();
        onClose({ reason, wasReady: ready });
    };
    const timer = setTimeout(() => finish("Gemini took too long to connect."), CONNECT_TIMEOUT_MS);

    socket.onopen = () => socket.send(JSON.stringify(setup));
    socket.onmessage = ({ data }) => {
        if (closed) return;
        const message = JSON.parse(typeof data === "string" ? data : Buffer.from(data).toString());
        if (message.setupComplete) {
            ready = true;
            clearTimeout(timer);
            onReady();
        }
        onMessage(message);
    };
    socket.onerror = () => {}; // a close event always follows, and has the reason
    socket.onclose = ({ code, reason }) => finish(String(reason || "") || `Connection closed (${code}).`);

    const sendInput = (realtimeInput) => {
        if (ready && !closed) socket.send(JSON.stringify({ realtimeInput }));
    };

    return {
        sendAudio: (pcm) => sendInput({ audio: { data: pcm.toString("base64"), mimeType: "audio/pcm;rate=16000" } }),
        sendText: (text) => sendInput({ text }),
        close() {
            closed = true;
            clearTimeout(timer);
            socket.close();
        },
    };
};
