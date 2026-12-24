import React, { useEffect, useRef } from "react";
import { Button, IconButton } from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import styles from "./assistant.module.css";

const Sources = ({ links }) => (
    <p className={styles.sources}>
        Sources:{" "}
        {links.slice(0, 5).map((link, index) => (
            <React.Fragment key={link.url}>
                {index > 0 && ", "}
                <a href={link.url} target="_blank" rel="noopener noreferrer">{link.title}</a>
            </React.Fragment>
        ))}
    </p>
);

export default function AssistantPanel({ assistant, open, shifted, onClose }) {
    const { active, name, lines, partials, notice, error, language, setLanguage } = assistant;
    const end = useRef(null);

    useEffect(() => {
        end.current?.scrollIntoView({ block: "nearest" });
    }, [lines, partials, open]);

    const place = shifted ? `${styles.wrap} ${styles.shifted}` : styles.wrap;

    return (
        <div className={place}>
            {(error || notice) && (
                <div className={error ? styles.error : styles.notice} role="alert">{error || notice}</div>
            )}

            {open && (
                <section className={styles.panel} aria-label="AI assistant">
                    <header>
                        <h2>{name}, AI assistant</h2>
                        <IconButton onClick={onClose} aria-label="Close" size="small"><CloseIcon /></IconButton>
                    </header>

                    {active ? (
                        <div className={styles.actions}>
                            <Button variant="contained" onClick={assistant.ask}>Ask for its view</Button>
                            <Button color="error" onClick={assistant.remove}>Remove</Button>
                        </div>
                    ) : (
                        <>
                            <p>
                                {name} listens, writes a live transcript, speaks up with its own views, and can
                                look things up on the web.
                                Say "{name}" to talk to it. While it is here, everyone's microphone is sent to
                                Google Gemini. On the free plan, Google may use it to improve its products.
                                What it searches for is sent to Tavily, a search service.
                            </p>
                            <Button variant="contained" onClick={assistant.add}>Add to meeting</Button>
                        </>
                    )}

                    {active && (
                        <>
                            <label className={styles.language}>
                                {name} replies in{" "}
                                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                                    <option value="auto">the language I speak</option>
                                    <option value="english">English only</option>
                                    <option value="hindi">Hindi only</option>
                                </select>
                            </label>
                            {/* Two laptops in one room: turn it off on one, so the voice isn't doubled */}
                            <label className={styles.language}>
                                <input
                                    type="checkbox"
                                    checked={assistant.playHere}
                                    onChange={(e) => assistant.setPlayHere(e.target.checked)}
                                />{" "}
                                Play {name}'s voice on this device
                            </label>
                        </>
                    )}

                    {(active || lines.length > 0) && (
                        <div className={styles.transcript}>
                            {!lines.length && !partials.length && <p>The transcript appears here when someone talks.</p>}
                            {lines.map((line, index) => line.sources ? <Sources key={index} links={line.sources.links} /> : (
                                <p key={index} className={line.ai ? styles.ai : undefined}><b>{line.name}:</b> {line.text}</p>
                            ))}
                            {partials.map((line, index) => (
                                <p key={`partial-${index}`} className={line.ai ? styles.ai : styles.partial}><b>{line.name}:</b> {line.text}</p>
                            ))}
                            <div ref={end} />
                        </div>
                    )}
                </section>
            )}
        </div>
    );
}
