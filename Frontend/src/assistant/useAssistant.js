import { useCallback, useEffect, useRef, useState } from "react";

const MAX_LINES = 500;
const VOICE_RATE = 24000;      // the rate Gemini speaks at
const PASSWORD_KEY = "assistant-password";
const START_DELAY = 0.12;      // seconds kept in hand, so a slow network doesn't chop the voice

// Everything the meeting page needs for the AI assistant: whether it is in the
// meeting, sending our microphone, playing its voice, and the live transcript.
export const useAssistant = (socketRef, micOn) => {
    const [state, setState] = useState({ active: false, name: "Nova", status: "listening", who: "", language: "auto" });
    const [lines, setLines] = useState([]);
    const [partials, setPartials] = useState({}); // words still being spoken
    const [notice, setNotice] = useState("");
    const [error, setError] = useState("");
    const [playHere, setPlayHere] = useState(true);
    const [mic, setMic] = useState("off"); // off, starting or on

    const voiceContext = useRef(null);
    const playing = useRef(new Set());
    const playAt = useRef(0);
    const isSpeaker = useRef(false); // whether this tab is the one that plays the voice

    const stopVoice = useCallback(() => {
        playing.current.forEach((source) => source.stop());
        playing.current.clear();
        playAt.current = 0;
    }, []);

    const playVoice = useCallback(({ pcm, sampleRate }) => {
        const context = voiceContext.current;
        if (!context || !isSpeaker.current) return;
        if (context.state !== "running") context.resume();

        const samples = new Int16Array(pcm);
        const buffer = context.createBuffer(1, samples.length, sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;

        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.onended = () => playing.current.delete(source);
        playing.current.add(source);
        // The voice arrives in small pieces, so each one starts exactly where the last ends
        if (playAt.current < context.currentTime) playAt.current = context.currentTime + START_DELAY;
        source.start(playAt.current);
        playAt.current += buffer.duration;
    }, []);

    // Call once per socket, from the click that joins the meeting
    const listen = useCallback((socket) => {
        // Browsers only allow sound that starts from a click
        if (!voiceContext.current) voiceContext.current = new AudioContext({ sampleRate: VOICE_RATE });
        voiceContext.current.resume();

        socket.on("assistant-state", ({ notice, ...next }) => {
            setState((state) => ({ ...state, ...next }));
            setNotice(notice || "");
            if (!next.active) {
                stopVoice();
                setPartials({});
            }
        });
        socket.on("assistant-status", ({ status, who }) => setState((state) => ({ ...state, status, who })));
        socket.on("assistant-caption", ({ id, name, text, final }) => {
            const line = { name, text, ai: id === "assistant" };
            setPartials((partials) => {
                const next = { ...partials };
                if (final) delete next[id];
                else next[id] = line;
                return next;
            });
            if (final) setLines((lines) => [...lines, line].slice(-MAX_LINES));
        });
        socket.on("assistant-sources", (sources) => setLines((lines) => [...lines, { sources }].slice(-MAX_LINES)));
        socket.on("assistant-audio", (sound) => {
            setError("");
            playVoice(sound);
        });
        socket.on("assistant-stop", stopVoice);
        // Only asked for online, and remembered in this browser
        socket.on("assistant-password", (wasWrong) => {
            const password = window.prompt(wasWrong ? "Wrong password. Try again:" : "Password to add the assistant:");
            if (!password) return;
            localStorage.setItem(PASSWORD_KEY, password);
            socket.emit("assistant-add", password);
        });
        socket.on("assistant-error", setError);
        socket.on("disconnect", () => {
            stopVoice();
            setState((state) => ({ ...state, active: false }));
        });
    }, [playVoice, stopVoice]);

    // With the meeting open in two tabs of one browser, only one of them plays the voice
    useEffect(() => {
        if (!state.active || !playHere) return undefined;
        if (!navigator.locks) {
            isSpeaker.current = true;
            return () => { isSpeaker.current = false };
        }
        const waiting = new AbortController();
        let release = () => {};
        navigator.locks.request(`assistant-voice${window.location.pathname}`, { signal: waiting.signal }, () => {
            if (waiting.signal.aborted) return undefined;
            isSpeaker.current = true;
            return new Promise((resolve) => { release = resolve });
        }).catch(() => {}); // we stopped waiting
        return () => {
            isSpeaker.current = false;
            stopVoice();
            waiting.abort();
            release();
        };
    }, [state.active, playHere, stopVoice]);

    // Send our microphone, only while the assistant is here and we are not muted
    useEffect(() => {
        if (!state.active || !micOn) return undefined;
        const track = window.localStream?.getAudioTracks()[0];
        if (!track) return undefined;

        let stopped = false;
        const context = new AudioContext();
        setMic("starting");
        const start = async () => {
            await context.audioWorklet.addModule(`${process.env.PUBLIC_URL}/mic-worklet.js`);
            if (stopped) return;
            const worklet = new AudioWorkletNode(context, "mic-worklet", { numberOfOutputs: 0 });
            worklet.port.onmessage = ({ data }) => {
                if (!stopped) socketRef.current.volatile.emit("assistant-mic", data);
            };
            context.createMediaStreamSource(new MediaStream([track])).connect(worklet);
            await context.resume();
            if (!stopped) setMic("on");
        };
        start().catch((e) => {
            if (stopped) return;
            console.error(e);
            setMic("off");
            setError("The assistant can't hear you. Check that the file Frontend/public/mic-worklet.js exists, then reload.");
        });

        return () => {
            stopped = true;
            setMic("off");
            context.close();
        };
    }, [state.active, micOn, socketRef]);

    useEffect(() => () => {
        voiceContext.current?.close();
        voiceContext.current = null;
    }, []);

    useEffect(() => {
        if (!notice) return undefined;
        const timer = setTimeout(() => setNotice(""), 8000);
        return () => clearTimeout(timer);
    }, [notice]);

    return {
        ...state,
        lines,
        partials: Object.values(partials),
        notice,
        error,
        mic,
        micOn,
        playHere,
        setPlayHere,
        listen,
        add: () => { setError(""); socketRef.current?.emit("assistant-add", localStorage.getItem(PASSWORD_KEY)) },
        remove: () => socketRef.current?.emit("assistant-remove"),
        ask: () => { setError(""); socketRef.current?.emit("assistant-ask") },
        setLanguage: (language) => socketRef.current?.emit("assistant-language", language),
    };
};
