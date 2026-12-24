# 📹 NovaRoom

Video meetings with an AI teammate. NovaRoom is a full-stack video conferencing app with **Nova**, an AI assistant that joins when you add it, listens, talks with you aloud and looks things up on the web.

🔗 **Live demo:** [novaroom-zwfa.onrender.com](https://novaroom-zwfa.onrender.com)

> The demo runs on a free server that sleeps when nobody is using it, so the first visit can take about a minute.

---

## ✨ Features

- 🎥 Peer-to-peer video and audio calls
- 🖥️ Screen sharing
- 💬 In-meeting text chat
- 🔗 Shareable meeting links, with guest access
- 🔒 User accounts and meeting history
- 🤖 Nova, an AI assistant that speaks, transcribes and gives its opinion
- 🌐 Live web search by Nova, with sources shown in the meeting
- 🗣️ English and Hindi conversations

---

## 🛠️ Tech stack

| Part | Built with |
|---|---|
| Frontend | React (Create React App), Material UI, CSS |
| Video and audio | WebRTC |
| Backend | Node.js, Express |
| Real-time messaging | Socket.IO |
| Database | MongoDB with Mongoose |
| AI voice | Google Gemini Live |
| Web search | Tavily |
| Hosting | Render |

---

## 🚀 Getting started

You need [Node.js](https://nodejs.org) 20.19 or newer. Google Chrome is recommended.

**1. Get the code and install it**

```bash
git clone https://github.com/saakshiscode19/NovaRoom.git
cd NovaRoom
npm run setup
```

**2. Add your keys**

Setup creates `Backend/.env`. Fill in what you want to use:

| Setting | Needed for | Where to get it, free |
|---|---|---|
| `GEMINI_API_KEY` | Nova | [Google AI Studio](https://aistudio.google.com/apikey) |
| `TAVILY_API_KEY` | Reliable web search by Nova | [Tavily](https://app.tavily.com/home) |
| `MONGO_URL` | Accounts and meeting history | [MongoDB Atlas](https://cloud.mongodb.com) free cluster, or local MongoDB at `mongodb://127.0.0.1:27017/zoom-clone` |

Guests can meet without any of these. Never commit `.env`.

**3. Start the app**

```bash
npm start
```

The app opens at http://localhost:3000. To try a call alone, open http://localhost:3000/test in two browser windows and mute one of them to avoid an echo.

---

## 🤖 Meet Nova

Click the robot button in a meeting, then **Add to meeting**. Until then, Nova hears nothing.

- **Talk to it:** say "Nova", or click **Ask for its view**.
- **Ask about today:** try "Nova, what's the weather in Delhi right now?" The sources appear under its answer.
- **Interrupt it:** start talking and it stops. Headphones help to avoid echo.
- **Read along:** the panel shows a live transcript with speaker names.
- **Choose its language:** the language you speak, English only or Hindi only.
- **Remove it:** anyone in the meeting can do this at any time.

Nova leaves by itself after 60 minutes, and you can add it again.

### Optional settings

Add these to `Backend/.env` to change the defaults:

| Setting | Default | What it does |
|---|---|---|
| `ASSISTANT_NAME` | `Nova` | The assistant's name |
| `ASSISTANT_VOICE` | `Kore` | Its Gemini voice |
| `ASSISTANT_LANGUAGES` | `en-IN,hi-IN` | Languages spoken in your meetings |
| `ASSISTANT_TIME_ZONE` | `Asia/Kolkata` | Used for "today" and "now" |
| `ASSISTANT_PAUSE_MS` | `600` | How long a pause must be before it may answer |
| `ASSISTANT_MAX_MINUTES` | `60` | How long it stays in a meeting |
| `ASSISTANT_MAX_ROOMS` | `3` | How many meetings can use it at once |

### Privacy and limits

- While Nova is in a meeting, microphone sound and chat messages are sent to Google Gemini. On the free plan, Google may use them to improve its products, so don't add Nova to confidential meetings.
- Nova's search queries are sent to Tavily.
- The app doesn't save the transcript after the meeting.
- The free plans have usage limits. If Gemini's limit is reached, Nova says so and tries again after about a minute.

---

## 📁 Project structure

```
NovaRoom/
├── Backend/
│   ├── src/
│   │   ├── app.js          # Server entry point
│   │   ├── assistant/      # Nova: live voice and web search
│   │   ├── controllers/    # Meetings, chat and accounts
│   │   ├── models/         # Users and meetings
│   │   └── routes/
│   └── test/
├── Frontend/
│   ├── public/
│   └── src/
│       ├── assistant/      # Nova's panel and audio
│       ├── context/        # Login state
│       ├── pages/          # Landing, login, home, meeting, history
│       ├── styles/
│       └── utils/
└── package.json            # Commands that run both parts
```

---

## 🌐 Deployment

One [Render](https://render.com) web service runs both the website and the backend.

| Render setting | Value |
|---|---|
| Language | Node |
| Build Command | `npm run build` |
| Start Command | `npm run online` |

Under **Environment**, add `GEMINI_API_KEY`, `TAVILY_API_KEY` and `MONGO_URL`, plus:

- `ASSISTANT_PASSWORD`: a password you make up. People enter it to add Nova, so strangers can't use up your free limits.
- `TURN_USERNAME` and `TURN_PASSWORD` (optional): relay details from [Metered](https://www.metered.ca), for people whose network blocks direct calls, such as some mobile networks.

If you use MongoDB Atlas, allow access from anywhere under **Network Access** so that Render can connect.

---

## 🤝 Contributing

Pull requests are welcome! For major changes, please open an issue first to discuss what you'd like to change.

1. Fork the repo
2. Create your feature branch (`git checkout -b feature/your-feature`)
3. Commit your changes (`git commit -m "Add your feature"`)
4. Push to the branch (`git push origin feature/your-feature`)
5. Open a pull request

---

Built with ❤️ by [Saakshi Sharma](https://github.com/saakshiscode19)
