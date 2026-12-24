# 📹 Zoom Clone
 
A full-stack video conferencing web application inspired by Zoom — built with React on the frontend and Node.js/Express on the backend, with real-time communication powered by WebRTC and Socket.IO.
 
🔗 **Live Demo:** [zoom-clone-xi-teal.vercel.app](https://zoom-clone-xi-teal.vercel.app)
 
---
 
## ✨ Features
 
- 🎥 Real-time peer-to-peer video and audio conferencing
- 💬 In-meeting text chat
- 🔗 Shareable meeting room links
- 🖥️ Clean, responsive UI
- 🔒 User authentication
- 📜 Meeting history
- 🤖 AI assistant that joins when added, listens, transcribes and speaks
---
 
## 🛠️ Tech Stack
 
### Frontend
- **React.js** (Create React App)
- **Socket.IO Client** — real-time signaling
- **WebRTC** — peer-to-peer video/audio streams
- **CSS** — custom styling
### Backend
- **Node.js** + **Express.js** — REST API & signaling server
- **Socket.IO** — WebSocket-based communication
- **MongoDB** — data persistence (users, meeting history)
---
 
## 📁 Project Structure
 
```
Zoom-clone/
├── Frontend/          # React client application
│   ├── public/
│   └── src/
│       ├── pages/     # Home, Meeting Room, History
│       ├── context/  # Auth context
│       ├── styles/
│       └── App.js
├── Backend/           # Express + Socket.IO server
│   └── src/
│       ├── app.js
│       ├── controllers/
│       ├── models/
│       └── routes/
└── .gitignore
```
 
---
 
## 🚀 Getting Started

You need Node.js 20.19 or newer (24 also works). Open this folder in your IDE and use its terminal.

1. Install everything:

   ```bash
   npm run setup
   ```

2. Open `Backend/.env` (setup creates it) and fill in what you want to use:

   | Setting | Needed for | Where to get it, free |
   |---|---|---|
   | `GEMINI_API_KEY` | AI assistant | https://aistudio.google.com/apikey (no card) |
   | `MONGO_URL` | Login and meeting history | A MongoDB Atlas free cluster, or local MongoDB at `mongodb://127.0.0.1:27017/zoom-clone` |

   Guests can meet without any of these. Never commit `.env`.

3. Start the backend and the website together:

   ```bash
   npm start
   ```

The app opens at http://localhost:3000. **Use Google Chrome**, because the assistant hears through Chrome's built-in speech recognition. To try a meeting alone, open http://localhost:3000/test in two browser windows, and mute one of them to avoid an echo. To run the backend tests, use `npm test`.

Browsers only allow the camera and microphone on `localhost` or on an `https://` address, so to meet from another device you need to deploy the app.

---

## 🤖 AI assistant

Click the robot button in a meeting, then **Add to meeting**. Until then it hears nothing.

- It transcribes everyone, with the speaker's name, and reads the meeting chat.
- After a pause it decides whether it has something worth saying, then says it aloud. Say "Nova" or click **Ask for its view** to make it answer.
- It stops when someone talks over it. Headphones help, because it can otherwise hear itself through the speakers.
- Everyone sees a badge while it is listening, and anyone can remove it. It can't hear people who are muted.
- Each person chooses English or Hindi/Hinglish in the assistant panel.

**What it costs: nothing.** Hearing and speaking are built into the browser. Thinking uses Google Gemini's free plan, which limits how many requests you can make per minute and per day. See yours at https://aistudio.google.com/rate-limit. If you run out, the assistant says so and works again later.

**Privacy:** speech goes to the browser maker's speech service (Google, for Chrome) and the transcript goes to Gemini. On the free plan Google may use that text to improve its products, so don't use the assistant for confidential meetings. The app doesn't save the transcript after the meeting.

You can change its name, how often it speaks up, and its limits in `Backend/.env`. How it behaves is written in plain English at the top of `Backend/src/assistant/brain.js`.

**Before you put this online:** anyone who can open your site can add the assistant and use up your free requests.

---

## 🌐 Deployment
 
- **Frontend** is deployed on [Vercel](https://vercel.com)
- **Website:** set `REACT_APP_SERVER_URL` to your backend's address when you build it
- **Backend** can be deployed on [Render](https://render.com), [Railway](https://railway.app), or any Node.js hosting platform
---
 
## 🤝 Contributing
 
Pull requests are welcome! For major changes, please open an issue first to discuss what you'd like to change.
 
1. Fork the repo
2. Create your feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m 'Add your feature'`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a Pull Request
 ---
 
> Built with ❤️ by [Bhumi Singh](https://github.com/Bhumi-singh)
