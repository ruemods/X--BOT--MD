const { Sparky } = require("../lib");
const config = require("../config");
const { removeEmojis, formatItalics } = require("./pluginsCore/utils");
const { isBotCommand } = require("./pluginsCore/validation");
const {
  getChatbotStatus,
  setChatbotStatus,
  resetMemory
} = require("../lib/database/chatbot");
const { generateChatReply } = require("../lib/groq");

// Deduplication cache to prevent re-processing identical message IDs
const processedMsgIds = new Set();
const MAX_PROCESSED_IDS = 1000;

// Per-user cooldown tracker to throttle rapid spam
const userCooldowns = new Map();

Sparky(
  {
    name: "chatbot",
    alias: ["ai", "groq", "chatgpt"],
    fromMe: false,
    category: "ai",
    desc: "Manage AI Chatbot automatic replies and memory",
  },
  async ({ m, client, args }) => {
    const match = (args || "").trim().toLowerCase();
    const parts = match.split(/\s+/).filter(Boolean);
    const subcmd = parts[0] || "";

    // Authorization check: Only group admins or bot sudo can toggle chatbot settings
    const isAuthorized = Boolean(
      m.sudo || (m.isGroup && (await m.isAdmin(m.sender)))
    );

    if (subcmd === "on") {
      if (!isAuthorized) {
        return await m.reply(
          m.isGroup
            ? "_Only group administrators or the bot owner can enable the chatbot!_"
            : "_Only the bot owner can configure chatbot settings!_"
        );
      }
      await setChatbotStatus(m.jid, true);
      return await m.reply(
        `_*AI Chatbot Activated!*_\n\n` +
        `_Automatic AI replies are now enabled in this chat._\n` +
        `• _*Model:* ${config.GROQ_MODEL || "openai/gpt-oss-20b"}_\n` +
        `• _*Languages:* Malayalam, Manglish, English_\n\n` +
        `_Just send a normal message and the bot will reply naturally._`
      );
    }

    if (subcmd === "off") {
      if (!isAuthorized) {
        return await m.reply(
          m.isGroup
            ? "_Only group administrators or the bot owner can disable the chatbot!_"
            : "_Only the bot owner can configure chatbot settings!_"
        );
      }
      await setChatbotStatus(m.jid, false);
      return await m.reply(`_AI Chatbot has been *deactivated* for this chat._`);
    }

    if (subcmd === "reset") {
      const sessionId = m.isGroup ? `${m.jid}_${m.sender}` : m.jid;
      await resetMemory(sessionId);
      return await m.reply(`_Conversation memory for this chat has been successfully cleared._`);
    }

    if (subcmd === "model") {
      return await m.reply(
        `_*Groq AI Model Configuration*_\n\n` +
        `• _*Provider:* Groq Official Cloud API_\n` +
        `• _*Model:* ${config.GROQ_MODEL || "openai/gpt-oss-20b"}_\n` +
        `• _*Max Output Tokens:* ${config.CHATBOT_MAX_TOKENS || 500}_\n` +
        `• _*Max History:* ${config.CHATBOT_MAX_HISTORY || 10} messages_\n` +
        `• _*Supported Languages:* Malayalam (മലയാളം), Manglish, English_\n` +
        `• _*Response Speed:* ~350ms (ultra-fast inference)_`
      );
    }

    // Default status view (subcmd === "status" or empty / unrecognized)
    const p = m.prefix || (config.HANDLERS && config.HANDLERS !== "false" ? config.HANDLERS[0] : ".");
    const isEnabled = await getChatbotStatus(m.jid, m.isGroup);
    const statusText = isEnabled ? "Enabled (Auto-replies active)" : "Disabled";

    return await m.reply(
      `_*AI CHATBOT CONTROLLER*_\n\n` +
      `• _*Chat Status:* ${statusText}_\n` +
      `• _*Chat Type:* ${m.isGroup ? "Group Chat" : "Private DM"}_\n` +
      `• _*AI Model:* ${config.GROQ_MODEL || "openai/gpt-oss-20b"}_\n` +
      `• _*Max History:* ${config.CHATBOT_MAX_HISTORY || 10} turns_\n` +
      `• _*Cooldown:* ${(config.CHATBOT_COOLDOWN || 2000) / 1000}s_\n\n` +
      `_*Commands:*_\n` +
      `• _\`${p}chatbot on\` - Enable auto-replies in this chat_\n` +
      `• _\`${p}chatbot off\` - Disable auto-replies in this chat_\n` +
      `• _\`${p}chatbot status\` - Check current chat status_\n` +
      `• _\`${p}chatbot reset\` - Clear conversation memory_\n` +
      `• _\`${p}chatbot model\` - View configured AI model_`
    );
  }
);

Sparky(
  {
    on: "text",
    fromMe: false,
  },
  async ({ m, client }) => {
    // 1. Ignore self messages and status broadcast
    if (m.key?.fromMe || m.isSelf) return;
    if (m.jid === "status@broadcast") return;

    // 2. Validate normal text message
    if (!m.body || typeof m.body !== "string") return;
    const text = m.body.trim();
    if (!text) return;

    // 3. Ignore media captions or unsupported types (strictly text messages)
    if (m.mtype && !["conversation", "extendedTextMessage"].includes(m.mtype)) {
      return;
    }

    // 4. Do NOT intercept or respond to bot commands
    if (isBotCommand(text)) return;

    // 5. Check if chatbot is enabled for this chat
    const isEnabled = await getChatbotStatus(m.jid, m.isGroup);
    if (!isEnabled) return;

    // 6. Deduplication check
    if (m.id) {
      if (processedMsgIds.has(m.id)) return;
      processedMsgIds.add(m.id);
      if (processedMsgIds.size > MAX_PROCESSED_IDS) {
        const oldest = processedMsgIds.values().next().value;
        processedMsgIds.delete(oldest);
      }
    }

    // 7. Per-user cooldown check to protect API quotas
    const sender = m.sender || m.jid;
    const now = Date.now();
    const lastActive = userCooldowns.get(sender) || 0;
    const cooldownMs = config.CHATBOT_COOLDOWN || 2000;
    if (now - lastActive < cooldownMs) {
      return;
    }
    userCooldowns.set(sender, now);

    // 8. Composite session identifier (in groups: groupJid_senderJid, in DM: jid)
    const sessionId = m.isGroup ? `${m.jid}_${m.sender}` : m.jid;

    try {
      // Send typing indicator while generating response
      await client.sendPresenceUpdate("composing", m.jid).catch(() => {});

      // Call Groq API via request queue with retry mechanism
      let aiReply = await generateChatReply({
        sessionId,
        userMessage: text
      });

      if (!aiReply) return;

      // Remove any emojis if present and format inside underscores (_)
      aiReply = removeEmojis(aiReply);
      if (!aiReply) return;
      aiReply = formatItalics(aiReply);

      // Reply directly to the original WhatsApp message
      return await client.sendMessage(
        m.jid,
        { text: aiReply },
        { quoted: m }
      );
    } catch (err) {
      console.error("[Chatbot Error]:", err.message);
    }
  }
);
