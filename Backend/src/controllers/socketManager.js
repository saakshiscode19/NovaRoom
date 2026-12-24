import { createHash, timingSafeEqual } from "node:crypto";
import { Server } from "socket.io";
import { createAssistantManager } from "../assistant/index.js";

let connections = {}
let messages = {}
let timeOnline = {}
let names = {}

const roomOf = (socketId) =>
    Object.keys(connections).find((room) => connections[room].includes(socketId));

const digest = (text) => createHash("sha256").update(String(text)).digest();
const samePassword = (given, expected) => timingSafeEqual(digest(given), digest(expected));

export const connectToSocket = (server, assistantOptions = {}) => {
    const io = new Server(server, {
        cors: {
            origin: "*",
            methods: ["GET", "POST"],
            allowedHeaders: ["*"],
            credentials: true
        }
    });

    const assistant = createAssistantManager({
        ...assistantOptions,
        emitToRoom: (room, event, ...args) => {
            (connections[room] || []).forEach((id) => io.to(id).emit(event, ...args));
        }
    });

    io.on("connection", (socket) => {

        socket.on("join-call", (path, username) => {
            try {
                if (connections[path] === undefined) {
                    connections[path] = [];
                }

                connections[path].push(socket.id);
                timeOnline[socket.id] = new Date();
                names[socket.id] = String(username || "Guest").slice(0, 60);

                // Notify everyone in room that a new user joined
                for (let a = 0; a < connections[path].length; a++) {
                    io.to(connections[path][a]).emit("user-joined", socket.id, connections[path]);
                }

                // Send existing chat history to the newly joined user
                if (messages[path] !== undefined) {
                    for (let a = 0; a < messages[path].length; a++) {
                        io.to(socket.id).emit(
                            "chat-message",
                            messages[path][a]['data'],
                            messages[path][a]['sender'],
                            messages[path][a]['socket-id-sender']  // FIX #1: was 'socket-id-sensor'
                        );
                    }
                }

                socket.emit("assistant-state", assistant.stateOf(path));
            } catch (e) {
                console.error("Error in join-call:", e);
            }
        });

        socket.on("signal", (toId, message) => {
            try {
                io.to(toId).emit("signal", socket.id, message);
            } catch (e) {
                console.error("Error in signal:", e);
            }
        });

        socket.on("chat-message", (data, sender) => {
            try {
                // Find which room this socket belongs to
                const [matchingRoom, found] = Object.entries(connections)
                    .reduce(([room, isFound], [roomKey, roomValue]) => {
                        if (!isFound && roomValue.includes(socket.id)) {
                            return [roomKey, true];
                        }
                        return [room, isFound];
                    }, ['', false]);

                if (found === true) {
                    if (messages[matchingRoom] === undefined) {
                        messages[matchingRoom] = [];
                    }

                    messages[matchingRoom].push({
                        'sender': sender,
                        'data': data,
                        'socket-id-sender': socket.id   // FIX #1: consistent key name
                    });

                    connections[matchingRoom].forEach((elem) => {
                        io.to(elem).emit("chat-message", data, sender, socket.id);
                    });

                    assistant.chat(matchingRoom, names[socket.id], data);
                }
            } catch (e) {
                console.error("Error in chat-message:", e);
            }
        });

        // The AI assistant only joins when someone in the meeting adds it
        socket.on("assistant-add", (password) => {
            const room = roomOf(socket.id);
            if (!room) return;
            // Online, strangers could use up the free Gemini requests, so adding it needs a password
            const expected = process.env.ASSISTANT_PASSWORD;
            if (!expected && process.env.RENDER) {
                socket.emit("assistant-error", "Set ASSISTANT_PASSWORD in Render under Environment, then try again.");
                return;
            }
            if (expected && !samePassword(password || "", expected)) {
                socket.emit("assistant-password", Boolean(password));
                return;
            }
            const problem = assistant.add(room, names[socket.id]);
            if (problem) socket.emit("assistant-error", problem);
        });

        socket.on("assistant-remove", () => {
            const room = roomOf(socket.id);
            if (room) assistant.remove(room, names[socket.id]);
        });

        socket.on("assistant-ask", () => {
            const room = roomOf(socket.id);
            if (room) assistant.ask(room, names[socket.id]);
        });

        socket.on("assistant-language", (language) => {
            const room = roomOf(socket.id);
            if (room) assistant.setLanguage(room, language);
        });

        // Microphone sound, sent only while the assistant is in the meeting
        socket.on("assistant-mic", (pcm) => {
            const room = roomOf(socket.id);
            if (room) assistant.mic(room, socket.id, names[socket.id], pcm);
        });

        socket.on("disconnect", () => {
            try {
                var diffTime = Math.abs(timeOnline[socket.id] - new Date());
                delete timeOnline[socket.id];
                delete names[socket.id];

                // FIX #2 & #3: removed JSON.parse/stringify deep clone, added break to stop after finding socket
                for (const [roomKey, roomValue] of Object.entries(connections)) {
                    const index = roomValue.indexOf(socket.id);

                    if (index !== -1) {
                        // Notify everyone in room that this user left
                        connections[roomKey].forEach((id) => {
                            io.to(id).emit('user-left', socket.id);
                        });

                        // Remove socket from room
                        connections[roomKey].splice(index, 1);
                        assistant.left(roomKey, socket.id);

                        // Clean up empty room
                        if (connections[roomKey].length === 0) {
                            delete connections[roomKey];
                            assistant.roomEmptied(roomKey);
                        }

                        break; // FIX #2: stop searching once found
                    }
                }
            } catch (e) {
                console.error("Error in disconnect:", e);
            }
        });

    });

    return io;
}