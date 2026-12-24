import { loadAssistantConfig } from "./config.js";
import { AssistantSession } from "./session.js";

const MAX_TEXT = 2000;
const MAX_CHUNK_BYTES = 3200; // 100 ms of sound
const LANGUAGES = ["auto", "english", "hindi"];

// Keeps track of which meetings have the assistant. `connect` is replaced in tests.
export const createAssistantManager = ({ emitToRoom, config = loadAssistantConfig(), connect }) => {
    const sessions = new Map(); // room -> AssistantSession

    const stateOf = (room) => ({
        active: sessions.has(room),
        name: config.name,
        status: sessions.get(room)?.status || "listening",
        language: sessions.get(room)?.language || "auto",
    });

    return {
        stateOf,

        add(room, addedBy) {
            if (sessions.has(room)) return null;
            if (!config.apiKey) {
                return "Add your free GEMINI_API_KEY to Backend/.env, then restart with npm start.";
            }
            if (sessions.size >= config.maxRooms) return "The assistant is already in the maximum number of meetings.";

            sessions.set(room, new AssistantSession({
                config,
                connect,
                emit: (event, ...args) => emitToRoom(room, event, ...args),
                onEnd: (reason) => {
                    sessions.delete(room);
                    emitToRoom(room, "assistant-state", { ...stateOf(room), notice: reason });
                },
            }));
            emitToRoom(room, "assistant-state", {
                ...stateOf(room),
                notice: `${addedBy} added ${config.name}. It can hear and transcribe everyone in this meeting.`,
            });
            return null;
        },

        remove(room, removedBy) {
            sessions.get(room)?.end(`${removedBy} removed ${config.name}. It is no longer listening.`);
        },

        mic(room, id, name, pcm) {
            if (!Buffer.isBuffer(pcm) || !pcm.length || pcm.length % 2 || pcm.length > MAX_CHUNK_BYTES) return;
            sessions.get(room)?.hearMic(id, name, pcm);
        },

        setLanguage(room, language) {
            if (!sessions.has(room) || !LANGUAGES.includes(language)) return;
            sessions.get(room).setLanguage(language);
            emitToRoom(room, "assistant-state", stateOf(room));
        },

        left(room, id) {
            sessions.get(room)?.leave(id);
        },

        chat(room, name, text) {
            sessions.get(room)?.hearChat(name, String(text).slice(0, MAX_TEXT));
        },

        ask(room, name) {
            sessions.get(room)?.ask(name);
        },

        roomEmptied(room) {
            sessions.get(room)?.end();
        },
    };
};
