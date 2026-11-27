<div align="center">

<a href="https://github.com/Aswin-Sparky/XBOTMD">
  <img src="https://url.aswinsparky.qzz.io/xbotmd.jpg" alt="X-BOT-MD Banner" width="520" style="border-radius: 16px;" />
</a>

# X-BOT-MD

**A fast, modular, multi-device WhatsApp automation bot built on Baileys v7, Node.js, MongoDB, and FFmpeg.**

</div>

---

## Overview

**X-BOT-MD** is a production-ready WhatsApp UserBot powered by **Baileys v7** and **MongoDB**. It features a CommonJS plugin architecture (`plugins/` + `plugins/pluginsCore/`), interactive quality-selectable downloaders, FFmpeg media processing, Groq-powered AI chat, full group moderation, status & call automation, and an official `Dockerfile` pre-configured with `ffmpeg` and `yt-dlp`.

<p align="left">
  <img src="https://img.shields.io/badge/Version-4.0.0-orange?style=for-the-badge" alt="Version 4.0.0" />
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 20+" />
  <img src="https://img.shields.io/badge/Baileys-v7.0.0--rc14-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Baileys v7" />
  <img src="https://img.shields.io/badge/MongoDB-Mongoose%20v9-47A248?style=for-the-badge&logo=mongodb&logoColor=white" alt="MongoDB" />
  <img src="https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Ready" />
  <img src="https://img.shields.io/badge/License-GPL--3.0-blue?style=for-the-badge" alt="License GPL-3.0" />
</p>

---

## Prerequisites

Complete these two required steps before deploying on any platform:

### 1. Fork This Repository
Create your own copy of X-BOT-MD on GitHub so you can connect and deploy it to any cloud platform or server.

<a href="https://github.com/Aswin-Sparky/XBOTMD/fork" target="_blank">
  <img src="https://img.shields.io/badge/Fork%20Repo-111111?style=for-the-badge&logo=github&logoColor=white" alt="Fork Repo" />
</a>

### 2. Get Your Session ID
Link your WhatsApp account by scanning the QR code or entering a pairing code, then copy the generated `SESSION_ID`.

<a href="https://xbotsession.aswinsparky.qzz.io" target="_blank">
  <img src="https://img.shields.io/badge/Get%20Session%20ID-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="Get Session ID" />
</a>

---

## Deployment Platforms

X-BOT-MD includes a `Dockerfile` that automatically installs **Node.js 20**, **git**, **ffmpeg**, **Python 3**, and **yt-dlp** so all media and YouTube commands work out of the box.

### 1. Deploy to Koyeb (Recommended Cloud Container)

Koyeb builds directly from the repository's `Dockerfile` with `ffmpeg` and `yt-dlp` pre-installed.

1. Create a [Koyeb account](https://app.koyeb.com/auth/signup) and copy your [Koyeb API Key](https://app.koyeb.com/settings/api).
2. Click the button below to deploy with Docker pre-selected:

<a href="https://app.koyeb.com/services/deploy?type=git&repository=github.com/Aswin-Sparky/XBOTMD&branch=main&name=xbotmd&builder=dockerfile&env[SESSION_ID]=&env[SUDO]=917012984396&env[WORK_TYPE]=public&env[HANDLERS]=.&env[BOT_INFO]=X-BOT-MD;ASWIN%20SPARKY;https://url.aswinsparky.qzz.io/xbotmd.jpg&env[STICKER_DATA]=X%20BOT%20MD;ASWIN%20SPARKY&env[KOYEB_SERVICE_NAME]=xbotmd&env[KOYEB_API_KEY]=" target="_blank">
  <img src="https://img.shields.io/badge/Deploy%20to%20Koyeb-121212?style=for-the-badge&logo=koyeb&logoColor=white" alt="Deploy to Koyeb" />
</a>

> Fill in `SESSION_ID`, `SUDO`, and `KOYEB_API_KEY` on the Koyeb deployment screen.

---

### 2. Deploy to Heroku

1. Create or sign in to [Heroku](https://signup.heroku.com/).
2. Click below to deploy from your forked repository:

<a href="https://dashboard.heroku.com/new?template=https://github.com/Aswin-Sparky/XBOTMD" target="_blank">
  <img src="https://img.shields.io/badge/Deploy%20to%20Heroku-430098?style=for-the-badge&logo=heroku&logoColor=white" alt="Deploy to Heroku" />
</a>

3. Set `SESSION_ID`, `SUDO`, `HEROKU_API_KEY`, and `HEROKU_APP_NAME` in **Settings -> Config Vars**.
4. Ensure the `ffmpeg` buildpack (or Heroku Container/Docker stack) is enabled for media and `.ytmp4` support.

---

### 3. Deploy to Render

1. Create an account on [Render](https://dashboard.render.com/register) and grab your [Render API Key](https://dashboard.render.com/u/settings#api-keys).
2. Create a new Web Service:

<a href="https://dashboard.render.com/web/new" target="_blank">
  <img src="https://img.shields.io/badge/Deploy%20to%20Render-46E3B7?style=for-the-badge&logo=render&logoColor=black" alt="Deploy to Render" />
</a>

3. Connect your forked GitHub repository and select **Docker** as the **Runtime / Language** (uses the included `Dockerfile`).
4. Add your environment variables (`SESSION_ID`, `SUDO`, `RENDER_API_KEY`, `RENDER_APP_NAME`) and click **Create Web Service**.

---

### 4. Deploy to Railway

1. Sign in to [Railway](https://railway.app/) and click **New Project -> Deploy from GitHub repo**.

<a href="https://railway.app/new" target="_blank">
  <img src="https://img.shields.io/badge/Deploy%20on%20Railway-0B0D0E?style=for-the-badge&logo=railway&logoColor=white" alt="Deploy on Railway" />
</a>

2. Select your forked `XBOTMD` repository — Railway automatically detects the `Dockerfile` (`ffmpeg` + `yt-dlp` included).
3. Open **Variables** and add `SESSION_ID`, `SUDO`, `HANDLERS`, and `WORK_TYPE`.

---

### 5. Deploy to Hosting Panels (Pterodactyl / Bot Panels)

<a href="https://github.com/Aswin-Sparky/XBOTMD/wiki/deploy%E2%80%90vps" target="_blank">
  <img src="https://img.shields.io/badge/Panel%20Deploy%20Guide-100000?style=for-the-badge&logo=pterodactyl&logoColor=white" alt="Panel Deploy Guide" />
</a>

1. Select a **Node.js 20+** egg in your panel.
2. Upload the repository files (or configure Git auto-pull with your fork URL).
3. Set the startup command to:
   ```bash
   npm install --legacy-peer-deps && node index.js
   ```
4. Configure `config.env` in the File Manager (or use Panel Startup Variables) with `SESSION_ID` and `SUDO`.
5. Ask your host to include `ffmpeg` and `yt-dlp` in the panel container if not already present.

---

### 6. Deploy with Docker (Self-Hosted / Fly.io / Cloud Run / Coolify / Dokploy)

```bash
git clone https://github.com/Aswin-Sparky/XBOTMD.git
cd XBOTMD

# Build image (includes Node 20, ffmpeg, python3, and yt-dlp)
docker build -t x-bot-md .

# Run container with your config.env
docker run -d --name xbotmd --restart unless-stopped --env-file config.env -p 8080:8080 x-bot-md
```

---

### 7. Deploy on a VPS / Linux Server (Ubuntu / Debian + PM2)

```bash
# 1. Install system dependencies (Node.js 20+, ffmpeg, yt-dlp, git)
sudo apt update && sudo apt install -y git ffmpeg curl
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

sudo wget https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -O /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp

# 2. Clone repository and install dependencies
git clone https://github.com/Aswin-Sparky/XBOTMD.git
cd XBOTMD
npm install --legacy-peer-deps

# 3. Configure environment
cp .env.example config.env
nano config.env   # Set SESSION_ID, SUDO, etc.

# 4. Start with PM2
npm start
```

---

### 8. Note on Vercel

<a href="https://vercel.com/new" target="_blank">
  <img src="https://img.shields.io/badge/Vercel%20Import-000000?style=for-the-badge&logo=vercel&logoColor=white" alt="Vercel" />
</a>

> **Important Technical Note:** Vercel is a **serverless** platform designed for stateless HTTP functions with short execution timeouts, whereas WhatsApp bots built on Baileys require a **persistent long-running WebSocket connection** and background workers (`pm2` / `node index.js` + `ffmpeg`/`yt-dlp`). While you can import repositories into Vercel, **live 24/7 bot hosting should use a persistent container/Node host** such as **Koyeb, Railway, Render, Heroku, Docker, or a VPS**.

---

## Key Features

- **YouTube & Music Engine** — Search YouTube, download audio/MP3 (`.yta`, `.song`, `.play`, `.ytmp3`), and download quality-selectable videos (`.ytmp4`, `.ytv`, `.video`) backed by Innertube (`youtubei.js`), `yt-dlp`, `ffmpeg`, BotGuard PoToken support, TV OAuth login (`.ytlogin`), and cookie support (`cookies.txt` / `YT_COOKIE`).
- **Downloaders & Auto-DL** — Automatic link detection & downloading (`AUTODL`) and Google Image Search (`.img` / `.gis`).
- **Media, Converters & AI TTS** — Sticker creation, sticker/media conversions, FFmpeg audio effects, PDF generation, fancy text fonts, and Text-to-Speech / AI TTS (`.tts`, `.aitts`, `.say`).
- **AI Chatbot & Scheduler** — Groq LLM conversational AI (`GROQ_API_KEY`) for private/group chats, scheduled messages, and BGM auto-replies.
- **Privacy, Status & Call Automation** — Anti-Delete & Anti-ViewOnce message recovery, Auto Status View / Reaction / Reply, and Auto Call Reject / Blocker with `SUDO` and `ALLOWED_CALLS` whitelisting.
- **Group Moderation** — Welcome/goodbye greetings, Anti-Link, Anti-Word, Anti-Bot, Anti-Promote/Demote alerts, warning system, and custom auto-reply filters.
- **Remote Bot Management** — Interactive `.settings` menu, `.setvar`, `.mode`, `.setsudo`, runtime plugin installer, and cloud sync/restart support for Heroku, Koyeb, and Render.

---

## Configuration (`config.env` / Environment Variables)

Copy [`.env.example`](.env.example) to `config.env` or set these variables directly in your hosting dashboard:

| Variable | Required | Default | Description |
| :--- | :---: | :--- | :--- |
| `SESSION_ID` | **Yes** | `""` | Session string generated from the QR/Pairing scanner |
| `SUDO` | **Yes** | `917012984396` | Owner/admin phone numbers (comma-separated, with country code) |
| `DATABASE_URL` | Optional | `""` | Custom MongoDB connection URI (`MONGODB_URL` also supported) |
| `HANDLERS` | No | `.` | Command prefix (`.` / `!` / `#`, or `false` for prefix-less) |
| `WORK_TYPE` | No | `public` | `public` (everyone) or `private` (owner/sudo only) |
| `BOT_INFO` | No | `X-BOT-MD;ASWIN SPARKY;...` | Bot name, author, and banner image/video URL (`;`-separated) |
| `STICKER_DATA` | No | `X BOT MD;ASWIN SPARKY` | Default sticker pack name & author (`;`-separated) |
| `AUDIO_DATA` | No | `X BOT MD;ASWIN SPARKY;...` | Audio metadata (`title;artist;thumbnailUrl`) |
| `PORT` | No | `8080` | HTTP health-check / Express port |
| `GROQ_API_KEY` | No | `""` | API key for Groq AI chatbot commands |
| `YT_COOKIE` | No | `""` | Path to `cookies.txt` or raw YouTube cookie string |
| `AUTO_STATUS_VIEW` | No | `true` | Automatically mark incoming WhatsApp statuses as viewed |
| `STATUS_REACTION` | No | `false` | Automatically react to statuses using `STATUS_REACTION_EMOJI` |
| `REJECT_CALL` | No | `true` | Automatically reject incoming voice/video calls (ignores `SUDO` & `ALLOWED_CALLS`) |
| `ALLOWED_CALLS` | No | `""` | Extra phone numbers allowed to call without being rejected |
| `CALL_BLOCK` | No | `false` | Automatically block callers when `true` |
| `AUTODL` | No | `false` | Automatically download supported media links posted in chats |

See [`.env.example`](.env.example) and [`config.js`](config.js) for all available options (`ALWAYS_ONLINE`, `DISABLE_PM`, `BGMBOT`, `WELCOME_MSG`, `GOODBYE_MSG`, `WARN_COUNT`, etc.).

---

## YouTube Authentication (Cookies & TV Login)

To prevent YouTube `"Sign in to confirm you're not a bot"` blocks on cloud IPs:

1. **Cookies for `.ytmp4`, `yt-dlp`, & Innertube:**
   Export YouTube cookies in Netscape format (e.g. with *Get cookies.txt LOCALLY*) and either:
   - Place the file at the project root as `cookies.txt` or `yt_cookies.txt`, **or**
   - Set `YT_COOKIE="./cookies.txt"` (or the cookie string) in your environment variables.
2. **In-Chat OAuth Login:**
   Run `.ytlogin` inside WhatsApp and link your Google account via the displayed TV device code on `google.com/device`.

---

## Project Architecture

```text
XBOTMD/
├── index.js                  # Entry point, MongoDB setup, Baileys socket & event bridge
├── config.js                 # Environment loader & runtime configuration
├── Dockerfile                # Node 20 Alpine image with ffmpeg, python3 & yt-dlp
├── package.json              # Dependencies & PM2/Node startup scripts
├── lib/                      # Core infrastructure (Baileys serialization, DB models, automation controller)
└── plugins/                  # Modular CommonJS command plugins
    └── pluginsCore/          # Shared media, YouTube/yt-dlp, FFmpeg, TTS & helper engines
```

---

## License & Mandatory Attribution

**X-BOT-MD** is open-source software licensed under the [**GNU General Public License v3.0 (GPL-3.0)**](LICENSE) with **compulsory author attribution** (under GPLv3 Sections 7(b) & 7(c)):

- **Free to Use & Fork:** You are free to fork, use, modify, and deploy this repository as open-source software.
- **Compulsory Credits Required:** You **must** give clear, visible credit to the original developer and first owner, [**Aswin Sparky**](https://github.com/Aswin-Sparky), with a link back to the original repository ([`Aswin-Sparky/XBOTMD`](https://github.com/Aswin-Sparky/XBOTMD)) in any fork, re-upload, modified source, README, or deployment.
- **Zero-Tolerance Takedown Policy:** Removing developer credits, hiding attribution, or claiming ownership of this codebase immediately voids your license rights and will result in a **DMCA / copyright takedown**.

---

## Join Updates & Credits

<p align="left">
  <a href="https://whatsapp.com/channel/0029Va9ZOf36rsR1Ym7O2x00" target="_blank">
    <img src="https://img.shields.io/badge/Join%20WhatsApp%20Channel-25D366?style=for-the-badge&logo=whatsapp&logoColor=white" alt="WhatsApp Channel" />
  </a>
</p>

- **Original Owner & Developer:** [Aswin Sparky](https://github.com/Aswin-Sparky)
- **Sub Developer:** [Kawshik Subash](https://github.com/KawshikSubash)
- **Beta Testing & Debugging:** [THEJUS](https://github.com/jarviss4334)

<p align="center">
  <sub>Copyright &copy; 2025-2026 Aswin Sparky • Licensed under <a href="LICENSE">GPL-3.0 (Mandatory Attribution)</a></sub>
</p>
