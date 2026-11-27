const mongoose = require("mongoose");
const { Sparky, commands, config, ytHelpers, getData, setData } = require("../lib");
const { helpPrefix } = require("./pluginsCore/utils");

const {
  getVideoInfo,
  sendYoutubeAudio,
  youtubeUrlFrom,
  videoIdOf,
  assertWithinLimits,
  qualityMenuText,
  qualityOptions,
  failureText,
  runInChatQueue,
  setReplySession,
  sendTextMessage,
  isBotSentMessage,
} = ytHelpers;

const DOWNLOAD_COMMANDS = new Set([
  "insta",
  "story",
  "tiktok",
  "pinterest",
  "pintrest",
  "fb",
  "play",
  "video",
  "ytv",
  "yta",
  "ytmp3",
  "ytmp4",
  "song",
  "yts",
  "spotify",
  "spotifydl",
  "autodl",
]);

function getAllUrls(text) {
  if (!text) return [];
  const urlMatches = String(text).match(/https?:\/\/\S+/gi);
  if (!urlMatches) return [];
  return urlMatches.map((url) => url.replace(/[)\]\.,!?>]*$/, ""));
}

function isAlreadyCommand(text) {
  const bodyText = String(text || "").trim();
  if (!bodyText) return false;
  const isNoPrefix = config.HANDLERS === "false" || !config.HANDLERS;
  const prefix = isNoPrefix ? "" : String(config.HANDLERS || ".");
  const hasPrefix = isNoPrefix
    ? true
    : (prefix && bodyText.startsWith(prefix)) || [".", "#", "!", "/"].some((p) => bodyText.startsWith(p));
  if (!hasPrefix) return false;

  return commands.some(
    (cmd) =>
      !cmd.on &&
      cmd.name &&
      DOWNLOAD_COMMANDS.has(String(cmd.cmdName || "").toLowerCase()) &&
      cmd.name.test(bodyText)
  );
}

let dbHydrated = false;
async function loadAutodlState() {
  if (dbHydrated) return;
  if (mongoose.connection.readyState !== 1) return;
  dbHydrated = true;
  try {
    const botData = await getData("bot");
    if (botData && typeof botData === "object") {
      if (botData.AUTODL?.message !== undefined) {
        config.AUTODL = botData.AUTODL.message;
      }
      if (botData.AUTODL_ALL_GROUPS?.message !== undefined) {
        config.AUTODL_ALL_GROUPS = botData.AUTODL_ALL_GROUPS.message === "true";
      }
      if (botData.AUTODL_ALL_DMS?.message !== undefined) {
        config.AUTODL_ALL_DMS = botData.AUTODL_ALL_DMS.message === "true";
      }
    }
  } catch (_) { }
}

async function persistAutodlVar(message, status, name) {
  if (mongoose.connection.readyState !== 1) return;
  await setData("bot", message, status, name);
}

function readChatList() {
  const raw = config.AUTODL;
  if (!raw || raw === true || raw === "false") return [];
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function downloadYoutubeLink(m, client, text, link) {
  const url = youtubeUrlFrom(link);
  if (!url) {
    if (typeof m.react === "function") await m.react("❌").catch(() => { });
    return;
  }
  try {
    if (/\baudio\b|\bmp3\b/i.test(text)) {
      await sendYoutubeAudio(m, url, { asDocument: true, client });
      return;
    }

    const info = await getVideoInfo(url);
    assertWithinLimits(info);
    const videoId = videoIdOf(url) || info.videoId || "";
    const menu = qualityMenuText(info, videoId);
    const options = qualityOptions(info);
    if (!menu || !options) {
      if (typeof m.react === "function") await m.react("❌").catch(() => { });
      return;
    }
    const sent = await sendTextMessage(m, menu, client);
    if (sent?.key?.id) {
      setReplySession(m.jid, sent.key.id, {
        type: "ytv",
        videoId,
        url,
        title: info.title,
        options,
      });
    }
  } catch (err) {
    if (config.DEBUG) console.error("[AutoDL YT]", err?.message || err);
    if (err.code === "YT_LIMIT" || err.code === "YT_LOGIN_REQUIRED") {
      await sendTextMessage(m, failureText(err), client);
    } else if (typeof m.react === "function") {
      await m.react("❌").catch(() => { });
    }
  }
}

Sparky(
  {
    on: "text",
  },
  async ({ m, client }) => {
    try {
      if (!m || isBotSentMessage(m.id)) return;
      const text = typeof m.body === "string" ? m.body : "";
      if (!text || !/https?:\/\//i.test(text)) return;

      const currentMode = (config.WORK_TYPE || "public").toLowerCase().trim();
      if (currentMode === "private" && !m.sudo) return;

      await loadAutodlState();

      const chatJid = m.jid || "";
      const isGroup = chatJid.includes("@g.us");
      const enabledChats = readChatList();
      const globalGroups = config.AUTODL_ALL_GROUPS === true || config.AUTODL_ALL_GROUPS === "true";
      const globalDMs = config.AUTODL_ALL_DMS === true || config.AUTODL_ALL_DMS === "true";

      const autodlEnabledForChat =
        enabledChats.includes(chatJid) ||
        (isGroup && globalGroups) ||
        (!isGroup && globalDMs);
      if (!autodlEnabledForChat) return;

      if (isAlreadyCommand(text)) return;
      if (text.includes("YouTube Search Results") || text.includes("*YouTube login*")) return;

      const ytUrls = [];
      for (const rawUrl of getAllUrls(text)) {
        const canonical = youtubeUrlFrom(rawUrl);
        if (canonical) ytUrls.push(canonical);
      }
      if (!ytUrls.length) return;

      if (typeof m.react === "function") await m.react("⬇️").catch(() => { });
      await runInChatQueue(chatJid, () => downloadYoutubeLink(m, client, text, ytUrls[0]));
    } catch (err) {
      if (config.DEBUG) console.error("[AutoDL]", err?.message || err);
    }
  }
);

Sparky(
  {
    name: "autodl",
    fromMe: true,
    desc: "Auto-download YouTube links in chats or globally",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    await loadAutodlState();

    const input = (args || "").trim();
    const chatJid = m.jid;
    const globalGroups = config.AUTODL_ALL_GROUPS === true || config.AUTODL_ALL_GROUPS === "true";
    const globalDMs = config.AUTODL_ALL_DMS === true || config.AUTODL_ALL_DMS === "true";

    if (!input) {
      const enabledList = readChatList();
      const enabled = enabledList.includes(chatJid);
      return await sendTextMessage(
        m,
        `*_AutoDownload Manager_*\n\n` +
        `- _Current chat:_ ${chatJid.includes("@g.us") ? "Group" : "DM"}\n` +
        `- _Status:_ ${enabled ? "Enabled" : "Disabled"}\n` +
        `- _Global Groups:_ ${globalGroups ? "Enabled" : "Disabled"}\n` +
        `- _Global DMs:_ ${globalDMs ? "Enabled" : "Disabled"}\n\n` +
        `_Commands:_\n` +
        `- ${helpPrefix()}autodl on/off - Toggle in current chat\n` +
        `- ${helpPrefix()}autodl on/off groups - Toggle in all groups\n` +
        `- ${helpPrefix()}autodl on/off dms - Toggle in all DMs\n` +
        `- ${helpPrefix()}autodl status - Show status`,
        client
      );
    }

    const parts = input.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const target = parts[1]?.toLowerCase();

    if (cmd === "on") {
      if (target === "groups") {
        config.AUTODL_ALL_GROUPS = true;
        await persistAutodlVar("true", "true", "AUTODL_ALL_GROUPS");
        return await sendTextMessage(m, `_AutoDL enabled for all groups._`, client);
      }
      if (target === "dms") {
        config.AUTODL_ALL_DMS = true;
        await persistAutodlVar("true", "true", "AUTODL_ALL_DMS");
        return await sendTextMessage(m, `_AutoDL enabled for all DMs._`, client);
      }
      const enabledList = readChatList();
      if (!enabledList.includes(chatJid)) enabledList.push(chatJid);
      const serialized = enabledList.join(",");
      config.AUTODL = serialized;
      await persistAutodlVar(serialized, "true", "AUTODL");
      return await sendTextMessage(m, "_AutoDL enabled in this chat._", client);
    }

    if (cmd === "off") {
      if (target === "groups") {
        config.AUTODL_ALL_GROUPS = false;
        await persistAutodlVar("false", "false", "AUTODL_ALL_GROUPS");
        return await sendTextMessage(m, `_AutoDL disabled for all groups._`, client);
      }
      if (target === "dms") {
        config.AUTODL_ALL_DMS = false;
        await persistAutodlVar("false", "false", "AUTODL_ALL_DMS");
        return await sendTextMessage(m, `_AutoDL disabled for all DMs._`, client);
      }
      const enabledList = readChatList().filter((x) => x !== chatJid);
      const serialized = enabledList.join(",");
      config.AUTODL = serialized;
      await persistAutodlVar(serialized, "false", "AUTODL");
      return await sendTextMessage(m, "_AutoDL disabled in this chat._", client);
    }

    if (cmd === "status") {
      const enabledList = readChatList();
      return await sendTextMessage(
        m,
        `*_AutoDL Status_*\n\n` +
        `- _Enabled chats:_ ${enabledList.length > 0 ? enabledList.join(", ") : "None"}\n` +
        `- _Global Groups:_ ${globalGroups ? "Enabled" : "Disabled"}\n` +
        `- _Global DMs:_ ${globalDMs ? "Enabled" : "Disabled"}`,
        client
      );
    }

    return await sendTextMessage(m, `_Unknown option: ${cmd}_`, client);
  }
);
