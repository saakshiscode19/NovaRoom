import React from "react";
import SmartToyIcon from "@mui/icons-material/SmartToy";
import styles from "./assistant.module.css";

const lastWords = (text) => (text.length > 110 ? `…${text.slice(-110)}` : text);

const describe = ({ name, status, who, lines, partials, mic, micOn }) => {
    const speech = partials.find((line) => !line.ai);
    if (status === "speaking") {
        const reply = partials.find((line) => line.ai);
        return { look: "speaking", label: `${name} is speaking`, detail: reply && lastWords(reply.text) };
    }
    if (status === "searching") return { look: "thinking", label: `${name} is looking it up`, detail: "Searching the web" };
    if (status === "connecting") return { look: "thinking", label: `${name} is connecting`, detail: "Wait a moment before you talk" };
    if (status === "hearing") return { look: "hearing", label: `Hearing ${who}`, detail: speech && lastWords(speech.text) };
    if (status === "thinking") return { look: "thinking", label: `${name} is thinking`, detail: speech && lastWords(speech.text) };

    const last = speech || [...lines].reverse().find((line) => line.text);
    let detail = last ? `${last.name}: ${lastWords(last.text)}` : `Say "${name}" to ask it something`;
    if (!micOn) detail = "You are muted, so it can't hear you";
    else if (mic === "starting") detail = "Starting your microphone";
    else if (mic === "off") detail = "It can't hear your microphone";
    return { look: "listening", label: `${name} is listening`, detail };
};

// Always on screen while the assistant is in the meeting, so everyone knows it is
// there and can see what it is doing.
export default function AssistantBar({ assistant }) {
    if (!assistant.active) return null;
    const { look, label, detail } = describe(assistant);

    return (
        <div className={`${styles.bar} ${styles[look]}`}>
            <span className={styles.face}><SmartToyIcon /></span>
            <div className={styles.words}>
                <b role="status">{label}</b>
                {detail && <p>{detail}</p>}
            </div>
            <span className={styles.wave} aria-hidden="true"><i /><i /><i /><i /></span>
        </div>
    );
}
