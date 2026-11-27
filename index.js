const dns = require('dns');
try {
    dns.setDefaultResultOrder('ipv4first');
} catch (e) { }

const DEV_NUMBERS = Object.freeze(["917012984396"]);
function getDeveloperNumbers() {
    return ["917012984396"];
}
global.DEV_NUMBERS = DEV_NUMBERS;
global.getDeveloperNumbers = getDeveloperNumbers;

const config = require('./config');
const mongoose = require("mongoose");
const http = require('http');
const express = require('express');
const cron = require('node-cron');
const P = require('pino');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const NodeCache = require('node-cache');
const simpleGit = require('simple-git');
const { Boom } = require('@hapi/boom');
const {
    makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    makeCacheableSignalKeyStore,
    fetchLatestBaileysVersion
} = require('baileys');

const {
    serialize,
    commands,
    whatsappAutomation,
    callAutomation,
    groupAutomation,
    externalPlugins,
    setBotId,
    migrateLegacyBotData,
    isCommandDisabled,
    setCommandDisabled,
    getData,
    getStickCmd,
    recordActivity,
    flushActivityBuffer,
    initChatbotStates,
    reviveBuffers,
    getSocketBrowser,
    getStoredMessage,
    detectPlatform
} = require('./lib');
const { initScheduler } = require('./lib/scheduler');
const { saveContact } = require("./lib/database/contacts");

const sleep = ms => new Promise(res => setTimeout(res, ms));

// ==========================================
// 1. Production Database Connection
// ==========================================
const rawDbUrl = (process.env.DATABASE_URL || process.env.MONGODB_URL || "mongodb+srv://sparky:aswinsparky@cluster0.wjamxsc.mongodb.net/xbot?retryWrites=true&w=majority&appName=Cluster0").trim();
if (!rawDbUrl) {
    console.error("FATAL: DATABASE_URL environment variable is missing. Set it in config.env or environment variables.");
    process.exit(1);
}

mongoose.connect(rawDbUrl, {
    maxPoolSize: 15,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 15000,
    socketTimeoutMS: 45000,
}).then(() => {
    console.log("MongoDB connection established successfully.");
}).catch((err) => {
    console.error("MongoDB connection failed:", err.message);
});

const DATABASE = mongoose.connection;

// ==========================================
// 2. Production Express Server & Health Check
// ==========================================
const app = express();
const PORT = process.env.PORT || config.PORT || 8080;

app.get('/', (req, res) => {
    res.json({
        status: "Active",
        bot: "X-BOT-MD",
        version: config.VERSION || "4.0.0",
        mode: config.WORK_TYPE || "public",
        uptime: Math.floor(process.uptime())
    });
});

app.get('/health', (req, res) => {
    res.json({
        status: "healthy",
        timestamp: Date.now(),
        uptime: Math.floor(process.uptime()),
        database: mongoose.connection.readyState === 1 ? "connected" : "disconnected"
    });
});



const PLATFORMCHECK = detectPlatform();
console.log(`Running on platform: ${PLATFORMCHECK}`);

let server = null;
const SHOULD_BIND_PORT = Boolean(
    process.env.PORT ||
    ["KOYEB", "RENDER", "HEROKU", "RAILWAY", "FLY_IO", "DIGITALOCEAN", "DOCKER"].includes(PLATFORMCHECK)
);

// Keep-alive HTTP server for cloud/container platforms
if (SHOULD_BIND_PORT) {
    server = http.createServer(app);
    server.on('error', (err) => {
        console.warn(`HTTP server warning (${PORT}):`, err.message);
    });
    server.listen(PORT, '0.0.0.0', () => {
        console.log(`Connected to Server -- Port: ${PORT}`);
    });
    if (PLATFORMCHECK === "KOYEB" || PLATFORMCHECK === "RENDER") {
        cron.schedule('*/5 * * * *', async () => {
            try {
                await axios.get(`http://127.0.0.1:${PORT}/health`, { timeout: 5000 });
            } catch (e) { }
        });
    }
}

// ==========================================
// 3. Process Stability & Graceful Shutdown
// ==========================================
process.on('unhandledRejection', (reason) => {
    console.error('[Unhandled Rejection]:', reason?.stack || reason);
});

process.on('uncaughtException', (err) => {
    console.error('[Uncaught Exception]:', err?.stack || err);
});

async function gracefulShutdown(signal) {
    console.log(`[Shutdown] Received ${signal}. Gracefully stopping...`);
    try {
        if (typeof flushActivityBuffer === 'function') {
            await flushActivityBuffer();
        }
        if (server) {
            server.close();
        }
        if (mongoose.connection && mongoose.connection.readyState === 1) {
            await mongoose.connection.close();
        }
    } catch (e) { }
    process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// ==========================================
// 4. Group Cache & Plugins Registry
// ==========================================
const groupCache = new NodeCache({
    stdTTL: 3600,         // Cache expires in 1 hour
    checkperiod: 600,     // Clean expired keys every 10 minutes
    useClones: false,     // Improve performance
    deleteOnExpire: true, // Auto-delete expired entries
    maxKeys: 500
});

const logger = P({ level: 'silent' });

let updateCheckTimer = null;
function startUpdateChecker(client) {
    if (updateCheckTimer) {
        clearInterval(updateCheckTimer);
        updateCheckTimer = null;
    }

    const git = simpleGit();
    const runCheck = async () => {
        try {
            const isRepo = await git.checkIsRepo();
            if (!isRepo) {
                clearInterval(updateCheckTimer);
                updateCheckTimer = null;
                return;
            }
            const branches = await git.branchLocal().catch(() => null);
            const branch = branches?.current || 'main';
            const remotes = await git.getRemotes().catch(() => []);
            if (!remotes.some((r) => r.name === 'origin')) return;

            await git.fetch('origin', branch);
            const commits = await git.log([`${branch}..origin/${branch}`]);
            if (commits?.total > 0) {
                const rawSudo = config.SUDO ? config.SUDO.split(',')[0] : client?.user?.id;
                const cleanNum = String(rawSudo || '').split(':')[0].replace(/[^0-9]/g, '');
                if (!cleanNum) return;

                const sudoJid = `${cleanNum}@s.whatsapp.net`;
                const prefix = (config.HANDLERS === 'false' || !config.HANDLERS) ? '' : config.HANDLERS.trim()[0];
                const changelog = commits.all
                    .slice(0, 10)
                    .map((e, i) => "```" + `${i + 1}. ${e.message}\n` + "```")
                    .join('');
                const text = `*_New updates available for X-BOT-MD_*\n\n${changelog}\n_Type '${prefix}update now' to update the bot._`;

                await client.sendMessage(sudoJid, { text });
                clearInterval(updateCheckTimer);
                updateCheckTimer = null;
            }
        } catch (err) {
            // Silently ignore transient network/git errors in background check
        }
    };

    updateCheckTimer = setInterval(runCheck, 60000);
    updateCheckTimer.unref?.();
}

let pluginsLoaded = false;
function loadAllPlugins() {
    if (pluginsLoaded) return;
    const pluginFiles = fs.readdirSync('./plugins').filter(file => path.extname(file) === '.js');
    pluginFiles.forEach(file => {
        try {
            require(`./plugins/${file}`);
        } catch (e) {
            console.error(`Error loading plugin ${file}:`, e.message);
        }
    });
    pluginsLoaded = true;
    console.log(`Loaded ${pluginFiles.length} plugins.`);
}

async function initializePlugins() {
    try {
        let plugins = await externalPlugins.findAll();
        for (const plugin of plugins) {
            const pluginName = plugin.dataValues.name;
            const pluginPath = `./plugins/${pluginName}.js`;
            if (!fs.existsSync(pluginPath)) {
                const response = await axios.get(plugin.dataValues.url, { timeout: 15000 });
                if (response.status === 200) {
                    console.log(`Installing external plugin: ${pluginName}...`);
                    fs.writeFileSync(pluginPath, response.data);
                    require(pluginPath);
                }
            }
        }
    } catch (e) {
        console.error("External plugins loading error:", e.message);
    }
}

// ==========================================
// 5. WhatsApp Connection Lifecycle
// ==========================================
async function syncBotSettings() {
    try {
        console.log("Syncing bot configuration from database...");
        const botSettings = await getData("bot");
        if (botSettings?.DISABLED_COMMANDS?.message) {
            const dbDisabled = String(botSettings.DISABLED_COMMANDS.message).split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
            dbDisabled.forEach(c => setCommandDisabled(c, true));
        }
        if (botSettings?.WORK_TYPE?.message) {
            config.WORK_TYPE = botSettings.WORK_TYPE.message.toLowerCase().trim();
        }
        if (botSettings?.BGMBOT?.message) {
            config.BGMBOT = botSettings.BGMBOT.message === 'true';
        }
        if (botSettings?.BGM_GIST_URL?.message) {
            config.BGM_GIST_URL = botSettings.BGM_GIST_URL.message;
        }
        await initChatbotStates().catch((cbErr) => {
            console.error("Chatbot states init error:", cbErr.message);
        });
    } catch (error) {
        console.error("Database initialization error:", error.message);
    }
}

async function connectWhatsApp() {
    if (!fs.existsSync('./lib/session')) {
        fs.mkdirSync('./lib/session', { recursive: true });
    }

    try {
        if (config.SESSION_ID && !fs.existsSync('./lib/session/creds.json')) {
            try {
                const parts = config.SESSION_ID.split(':');
                const gistId = parts[1] || parts[0];
                const sessionfile = await axios.get(`https://gist.github.com/ESWIN-SPERKY/${gistId}/raw`, { timeout: 15000 });
                let data = sessionfile.data;
                if (typeof data === 'string') {
                    try { data = JSON.parse(data); } catch {}
                }
                if (data && typeof data === 'object') {
                    Object.keys(data).forEach((key) => {
                        fs.writeFileSync(`./lib/session/${key}`, typeof data[key] === 'string' ? data[key] : JSON.stringify(data[key]), "utf8");
                    });
                    console.log(`Session files restored (${Object.keys(data).length} files)`);
                } else {
                    console.error("Session restoration returned invalid format. Check your SESSION_ID.");
                }
            } catch (e) {
                console.error('Session restoration error:', e.message);
            }
        }

        if (!fs.existsSync('./lib/session/creds.json')) {
            console.warn('[Session] No creds.json found. Ensure SESSION_ID is set and valid.');
        }

        const { state, saveCreds } = await useMultiFileAuthState('./lib/session');
        if (state.creds?.me) {
            setBotId({
                id: state.creds.me.id,
                lid: state.creds.me.lid
            });
        }

        let version;
        try {
            const verInfo = await Promise.race([
                fetchLatestBaileysVersion(),
                sleep(5000).then(() => null)
            ]);
            version = verInfo?.version;
        } catch (vErr) {
            console.warn('Could not fetch latest Baileys version, using default:', vErr.message);
        }

        // Sync database settings before opening socket (bounded timeout so slow DB never stalls connection)
        await Promise.race([syncBotSettings(), sleep(6000)]);
        loadAllPlugins();

        const isLinked = Boolean(state.creds?.me?.id);

        const client = makeWASocket({
            auth: {
                creds: state.creds,
                keys: makeCacheableSignalKeyStore(state.keys, logger),
            },
            browser: getSocketBrowser(isLinked),
            downloadHistory: false,
            syncFullHistory: false,
            shouldSyncHistoryMessage: () => false,
            printQRInTerminal: false,
            ...(version ? { version } : {}),
            logger,
            getMessage: async (key) => {
                if (!key?.id) return undefined;
                const stored = await getStoredMessage(key.id);
                return stored?.message || undefined;
            },
            cachedGroupMetadata: async (jid) => groupCache.get(jid)
        });

        // Bridge Android companion <status> stanzas immediately after socket creation
        if (client?.ws?.on && client?.ws?.emit) {
            client.ws.on("CB:status", (node) => {
                const from = node?.attrs?.from;
                const isGroup = typeof from === "string" && from.endsWith("@g.us");
                if (from !== "status@broadcast" && !isGroup) return;
                if (client.ws.listenerCount && client.ws.listenerCount("CB:status") > 1) return;
                client.ws.emit("CB:message", node);
            });
        }

        // Attach connection.update IMMEDIATELY with zero await before it
        client.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
            if (qr) {
                console.warn('[WhatsApp] QR code generated — session is unlinked or expired. Check/update your SESSION_ID.');
            }
            if (connection === 'connecting') {
                console.log('Connecting to WhatsApp...');
            } else if (connection === 'open') {
                if (client?.user) {
                    setBotId({
                        id: client.user.id,
                        lid: client.user.lid
                    });
                }
                try {
                    await Promise.race([migrateLegacyBotData(mongoose), sleep(5000)]);
                } catch (migErr) {
                    console.error('Migration check error:', migErr.message);
                }
                loadAllPlugins();
                try {
                    await Promise.race([initializePlugins(), sleep(8000)]);
                } catch (plugErr) {
                    console.error('External plugins init error:', plugErr.message);
                }
                console.log('Connected to WhatsApp successfully.');
                initScheduler(client);
                startUpdateChecker(client);

                // Auto join official group
                try {
                    const groupInviteCode = "I6lxNWSNneILUeqRqCa36S";
                    await client.groupAcceptInvite(groupInviteCode);
                } catch (groupErr) {
                    // Ignore already joined or conflict
                }

                // Auto follow official channel
                try {
                    const channelId = "120363162531955185@newsletter";
                    if (typeof client.newsletterFollow === 'function') {
                        await client.newsletterFollow(channelId);
                    }
                } catch (channelErr) { }

                if (config.START_MSG) {
                    const startupMessage = `*X BOT MD STARTED!*\n\n_Mode: ${config.WORK_TYPE}_\n_Prefix: ${config.HANDLERS}_\n_Version: ${config.VERSION}_\n_Language: ${config.LANGUAGE}_\n\n*Extra Configurations*\n\n\`\`\`Always online: ${config.ALWAYS_ONLINE ? '✅' : '❌'}\nAuto status view: ${config.AUTO_STATUS_VIEW ? '✅' : '❌'}\nAuto reject calls: ${config.REJECT_CALL ? '✅' : '❌'}\nAuto read messages: ${config.READ_MESSAGES ? '✅' : '❌'}\nAuto call blocker: ${config.CALL_BLOCK ? '✅' : '❌'}\nAuto status reply: ${config.STATUS_REPLY ? '✅' : '❌'}\nAuto status reaction: ${config.STATUS_REACTION ? '✅' : '❌'}\`\`\``;
                    const sudoId = (config.SUDO !== '' ? config.SUDO.split(',')[0] : client.user.id.split(':')[0]) + "@s.whatsapp.net";
                    try {
                        await client.sendMessage(sudoId, { text: startupMessage });
                    } catch (smErr) { }
                }
            } else if (connection === 'close') {
                const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
                if (reason === DisconnectReason.connectionReplaced) {
                    console.error('Connection replaced: another instance is already running with this SESSION_ID. Stop the other instance or link a new SESSION_ID.');
                    process.exit(1);
                } else if (reason === DisconnectReason.loggedOut) {
                    console.error('Session logged out from WhatsApp. Link a new SESSION_ID to reconnect.');
                    try { fs.rmSync('./lib/session', { recursive: true, force: true }); } catch {}
                    process.exit(1);
                } else {
                    console.log('Connection closed. Reconnecting in 3s...');
                    await sleep(3000);
                    connectWhatsApp();
                }
            }
        });

        // Messages processing
        client.ev.on('messages.upsert', async (msg) => {
            if (!msg || !msg.messages || !msg.messages.length) return;

            // Contact caching & updating
            for (const mess of msg.messages) {
                const rJid = mess?.key?.remoteJid;
                if (rJid && typeof rJid === 'string') {
                    const isGroup = rJid.endsWith('@g.us');
                    const lidOrJidAlt = isGroup ? mess.key.participantAlt : mess.key.remoteJidAlt;
                    const jid = isGroup ? mess.key.participant : rJid;
                    if (jid) {
                        saveContact(lidOrJidAlt || jid, jid, mess.pushName).catch(() => { });
                    }
                }
            }

            for (const rawItem of msg.messages) {
                if (rawItem?.key?.isViewOnce && !rawItem?.message) {
                    console.warn(`[ViewOnce] Received unavailable view-once stub (${rawItem.key.id}) in ${rawItem.key.remoteJid}; requesting resend...`);
                    if (typeof client.requestPlaceholderResend === "function") {
                        client.requestPlaceholderResend(rawItem.key).catch(() => { });
                    }
                    continue;
                }

                let m;
                try {
                    let rawMsg;
                    try {
                        rawMsg = reviveBuffers(JSON.parse(JSON.stringify(rawItem)));
                    } catch {
                        rawMsg = rawItem;
                    }
                    m = await serialize(rawMsg, client);
                } catch (error) {
                    console.error("Error serializing message:", error.message);
                    continue;
                }

                // WhatsApp Automation (Anti-delete, Anti-viewonce, Anti-link, Anti-word, Anti-bot, Mentions)
                await whatsappAutomation(client, m, { messages: [rawItem], type: msg.type });

                if (m.isGroup && m.sender) {
                    recordActivity(m.jid, m.sender, m.pushName || "");
                }

                if (config.DISABLE_PM && !m.isGroup) {
                    continue;
                }

                // Sticked command trigger from media sha256
                if (m.message?.stickerMessage?.fileSha256) {
                    try {
                        const shaBase64 = Buffer.from(m.message.stickerMessage.fileSha256).toString('base64');
                        const stickedCmd = await getStickCmd(shaBase64);
                        if (stickedCmd) {
                            const hPrefix = config.HANDLERS === "false" ? "" : ((config.HANDLERS || ".").trim()[0] || ".");
                            m.body = stickedCmd.startsWith(hPrefix) ? stickedCmd : `${hPrefix}${stickedCmd}`;
                        }
                    } catch (e) { }
                }

                const currentMode = (config.WORK_TYPE || "public").toLowerCase().trim();
                const isPrivateMode = currentMode === "private";
                const bodyText = (m.body || "").trim();
                const isNoPrefix = config.HANDLERS === "false" || !config.HANDLERS;
                const prefix = isNoPrefix ? "" : (m.prefix || config.HANDLERS || ".");
                const isCommandMessage = isNoPrefix ? bodyText.length > 0 : (
                    bodyText.length > 0 && (
                        (prefix && bodyText.startsWith(prefix)) ||
                        ['.', '#', '!', '/'].some(p => bodyText.startsWith(p))
                    )
                );

                // Execute matching commands
                for (const Sparky of commands) {
                    if (Sparky.cmdName && isCommandDisabled(Sparky.cmdName)) continue;
                    try {
                        if (Sparky.on) {
                            if (Sparky.fromMe && !m.sudo) continue;
                            await Sparky.function({ m, args: m.body, client });
                        } else if (isCommandMessage && Sparky.name && Sparky.name.test(bodyText)) {
                            // 1. Strict Private Mode Access Control:
                            if (isPrivateMode && !m.sudo) {
                                break;
                            }

                            // 2. Owner-only command access control across all modes:
                            if ((Sparky.onlyOwner || Sparky.fromMe) && !m.sudo) {
                                break;
                            }

                            const match = bodyText.match(Sparky.name);
                            const args = match && match[1] ? match[1].trim() : "";
                            await Sparky.function({ m, args, client });
                            break; // Command executed; stop evaluating subsequent commands
                        }
                    } catch (error) {
                        console.error(`Command error (${Sparky.cmdName || 'unnamed'}):`, error?.message || error);
                    }
                }
            }
        });

        client.ev.on('creds.update', saveCreds);

        client.ev.on('group-participants.update', async (event) => {
            await groupAutomation(client, event);
        });

        client.ev.on('call', async (call) => {
            for (let i of call) {
                await callAutomation(client, i);
            }
        });

    } catch (e) {
        console.error('Fatal WhatsApp connection error:', e.message);
        await sleep(3000);
        connectWhatsApp();
    }
}

connectWhatsApp();
