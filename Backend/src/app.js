import express from "express";
import {createServer} from "node:http";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, "../.env"), quiet: true });

import mongoose from "mongoose";
import { connectToSocket } from "./controllers/socketManager.js";

import cors from "cors";
import userRoutes from "./routes/users.routes.js";

const app = express();
const server = createServer(app);
connectToSocket(server);

app.set("port", process.env.PORT || 8000);

app.use(cors());
app.use(express.json({ limit: "40kb" }));
app.use(express.urlencoded({ limit: "40kb", extended: true }));

app.use("/api/v1/users", (req, res, next) => {
    if (!process.env.MONGO_URL) {
        return res.status(503).json({ message: "Login needs a database. Set MONGO_URL, or join as a guest." });
    }
    if (mongoose.connection.readyState !== 1) {
        return res.status(503).json({ message: "Login can't reach the database right now. Try again in a minute, or join as a guest." });
    }
    return next();
}, userRoutes);

// How browsers find each other. STUN is enough on most home networks. Others, such as
// many mobile networks, need a TURN relay, which has a username and password.
const TURN_URLS = process.env.TURN_URLS || [
    "turn:standard.relay.metered.ca:80",
    "turn:standard.relay.metered.ca:80?transport=tcp",
    "turn:standard.relay.metered.ca:443",
    "turns:standard.relay.metered.ca:443?transport=tcp",
].join(",");
app.get("/api/v1/ice", (req, res) => {
    const { TURN_USERNAME: username, TURN_PASSWORD: credential } = process.env;
    const servers = [{ urls: "stun:stun.l.google.com:19302" }];
    if (username && credential) servers.push({ urls: TURN_URLS.split(","), username, credential });
    res.json(servers);
});

// Online, this server also serves the built website. On your computer, npm start does that.
const website = path.join(here, "../../Frontend/build");
if (existsSync(website)) {
    app.use(express.static(website));
    app.get("/{*page}", (req, res, next) => {
        if (/^\/(api|static)\//.test(req.path)) return next();
        return res.sendFile(path.join(website, "index.html"));
    });
}

// Meetings work without a database. Accounts and history need one.
const connectDatabase = async () => {
    try {
        const { connection } = await mongoose.connect(process.env.MONGO_URL, { serverSelectionTimeoutMS: 10_000 });
        console.log(`MONGO CONNECTED DB Host: ${connection.host}`);
    } catch (error) {
        console.error("Can't connect to MongoDB, trying again in 30 seconds:", error.message);
        setTimeout(connectDatabase, 30_000);
    }
};

server.listen(app.get("port"), () => {
    console.log(`LISTENING ON PORT ${app.get("port")}`);
});

if (process.env.MONGO_URL) connectDatabase();
else console.warn("MONGO_URL is not set: guests can meet, but login and history are off.");
