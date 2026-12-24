// Settings for the AI assistant. Everything can be changed from Backend/.env.
const number = (value, fallback) => {
    const parsed = Number(value);
    return value !== undefined && value !== "" && Number.isFinite(parsed) ? parsed : fallback;
};

const list = (value) => value.split(",").map((item) => item.trim()).filter(Boolean);

export const loadAssistantConfig = (env = process.env) => {
    const name = env.ASSISTANT_NAME || "Nova";

    return {
        name,
        wakeWords: [name, ...list(env.ASSISTANT_ALIASES || "नोवा,assistant")],
        apiKey: env.GEMINI_API_KEY || "",
        // Optional. Raises the limit on web searches, see search.js
        searchKey: env.TAVILY_API_KEY || "",
        // Gemini's live voice: it hears the meeting and answers in its own voice. Free plan.
        liveUrl: env.ASSISTANT_LIVE_URL ||
            "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent",
        liveModel: env.ASSISTANT_LIVE_MODEL || "gemini-4-live",
        voice: env.ASSISTANT_VOICE || "Kore",
        // Languages spoken in your meetings, so speech is written down in the right one
        languages: list(env.ASSISTANT_LANGUAGES || "en-IN,hi-IN"),
        // Used for "today" and "now" when it looks things up
        timeZone: env.ASSISTANT_TIME_ZONE || "Asia/Kolkata",
        // How long someone must pause before the assistant may answer
        pauseMs: number(env.ASSISTANT_PAUSE_MS, 600),
        // Usage limits: it leaves by itself after this long, and only so many rooms can use it.
        maxMinutes: number(env.ASSISTANT_MAX_MINUTES, 60),
        maxRooms: number(env.ASSISTANT_MAX_ROOMS, 3),
    };
};
