const mongoose = require("mongoose");
const { Sparky, setData } = require("../lib");
const config = require("../config.js");
const {
  parseGistUrl,
  fetchGistBgm,
  syncBgmFromGist,
  getActiveBgm,
  setCustomGist,
  resetToDefault,
  getBgmStatus,
} = require("./pluginsCore/bgm");

Sparky(
  {
    name: "bgmbot",
    alias: ["bgm"],
    fromMe: true,
    category: "misc",
    desc: "Enable, disable, configure Gist, or check status of BGM bot",
  },
  async ({ m, args }) => {
    const fullText = (args || "").trim();
    const parts = fullText.split(/\s+/).filter(Boolean);
    const subcmd = parts[0]?.toLowerCase() || "";

    if (subcmd === "on") {
      config.BGMBOT = true;
      if (mongoose.connection.readyState === 1) {
        await setData("bot", "true", "true", "BGMBOT");
      }
      return await m.reply("_BGM Bot activated._");
    }

    if (subcmd === "off") {
      config.BGMBOT = false;
      if (mongoose.connection.readyState === 1) {
        await setData("bot", "false", "false", "BGMBOT");
      }
      return await m.reply("_BGM Bot deactivated._");
    }

    if (subcmd === "list") {
      const currentBgm = await getActiveBgm();
      const keys = Object.keys(currentBgm);
      if (keys.length === 0) return await m.reply("_No BGM triggers found!_");
      const { isUsingCustomGist } = getBgmStatus();
      const sourceLabel = isUsingCustomGist ? "GitHub Gist" : "Default Predefined";
      return await m.reply(`_*BGM Triggers (${keys.length})* [${sourceLabel}]_\n\n${keys.join(", ")}`);
    }

    if (subcmd === "bgms") {
      const gistInput = parts.slice(1).join(" ").trim();
      const status = getBgmStatus();

      if (!gistInput) {
        const currentBgm = await getActiveBgm();
        const count = Object.keys(currentBgm).length;
        if (status.isUsingCustomGist) {
          const syncDate = status.lastFetched ? new Date(status.lastFetched).toLocaleString() : "Never";
          return await m.reply(
            `_*BGM GIST CONFIGURATION*_\n\n` +
              `• _*Current Source:* GitHub Gist_\n` +
              `• _*Gist URL:* ${status.activeGistUrl}_\n` +
              `• _*Total BGMs:* ${count}_\n` +
              `• _*Last Synced:* ${syncDate}_\n\n` +
              `_*Available Options:*_\n` +
              `• _\`${m.prefix}bgm bgms <URL>\` - Update Gist URL_\n` +
              `• _\`${m.prefix}bgm bgms sync\` - Force sync with Gist_\n` +
              `• _\`${m.prefix}bgm bgms reset\` - Reset to default predefined list_`
          );
        }
        return await m.reply(
          `_*BGM GIST CONFIGURATION*_\n\n` +
            `• _*Current Source:* Default Predefined (${count} BGMs)_\n\n` +
            `_*Usage:*_\n` +
            `• _\`${m.prefix}bgm bgms <GitHub Gist URL>\` - Import BGMs from GitHub Gist_\n\n` +
            `_*Example:*_\n` +
            `• _\`${m.prefix}bgm bgms https://gist.github.com/username/gist_id\`_\n\n` +
            `_*Expected Format in Gist (JSON):*_\n` +
            `\`\`\`json\n` +
            `{\n` +
            `  "trigger1": "https://example.com/audio1.mp4",\n` +
            `  "trigger2": "https://example.com/audio2.mp3"\n` +
            `}\n` +
            `\`\`\``
        );
      }

      const action = gistInput.toLowerCase();
      if (action === "reset" || action === "default") {
        await resetToDefault();
        const { defaultBgmCount } = getBgmStatus();
        return await m.reply(`_BGM collection reset to default predefined list (${defaultBgmCount} BGMs)._`);
      }

      if (action === "sync" || action === "refresh") {
        if (!status.isUsingCustomGist || !status.rawGistUrl) {
          return await m.reply(`_No GitHub Gist is currently configured. Use \`${m.prefix}bgm bgms <URL>\` to set one._`);
        }
        try {
          await m.reply("_Syncing latest BGMs from GitHub Gist..._");
          const synced = await syncBgmFromGist(true);
          return await m.reply(`_Successfully synchronized ${Object.keys(synced).length} BGMs from GitHub Gist!_`);
        } catch (err) {
          return await m.reply(`_Failed to sync from GitHub Gist:_\n\n_${err.message}_`);
        }
      }

      const parsed = parseGistUrl(gistInput);
      if (!parsed) {
        return await m.reply(
          `_Invalid GitHub Gist URL!_\n\n` +
            `_Please provide a valid GitHub Gist URL, such as:_\n` +
            `• _https://gist.github.com/<username>/<gist_id>_\n` +
            `• _https://gist.githubusercontent.com/<username>/<gist_id>/raw_`
        );
      }

      try {
        await m.reply("_Fetching and validating BGMs from GitHub Gist..._");
        const fetchedData = await fetchGistBgm(parsed.rawUrl);
        const cleanUrl = gistInput.replace(/^[<"']+|[>"']+$/g, "").trim();
        await setCustomGist(cleanUrl, parsed.rawUrl, fetchedData);
        const count = Object.keys(fetchedData).length;
        return await m.reply(
          `_Successfully imported ${count} BGMs from GitHub Gist!_\n\n` +
            `• _*Source:* GitHub Gist (${parsed.user})_\n` +
            `• _*Total BGMs:* ${count}_\n` +
            `• _*URL:* ${cleanUrl}_\n\n` +
            `_Changes to your Gist will be automatically synchronized._`
        );
      } catch (error) {
        return await m.reply(`_Failed to import BGMs from GitHub Gist!_\n\n• _*Error:* ${error.message}_`);
      }
    }

    const enabledText = config.BGMBOT ? "Enabled" : "Disabled";
    const currentBgm = await getActiveBgm();
    const { isUsingCustomGist } = getBgmStatus();
    const source = isUsingCustomGist ? "GitHub Gist" : "Default Predefined";

    return await m.reply(
      `_*BGM BOT STATUS*_\n\n` +
        `• _*Status:* ${enabledText}_\n` +
        `• _*Source:* ${source}_\n` +
        `• _*Total BGMs:* ${Object.keys(currentBgm).length}_\n\n` +
        `_*Usage:*_\n` +
        `• _\`${m.prefix}bgm on\` - Activate BGM Bot_\n` +
        `• _\`${m.prefix}bgm off\` - Deactivate BGM Bot_\n` +
        `• _\`${m.prefix}bgm list\` - List all BGM triggers_\n` +
        `• _\`${m.prefix}bgm bgms <URL>\` - Import BGMs from GitHub Gist_\n` +
        `• _\`${m.prefix}bgm bgms\` - View Gist configuration_\n` +
        `• _\`${m.prefix}bgm bgms reset\` - Reset to default predefined BGMs_`
    );
  }
);

Sparky(
  {
    on: "text",
    fromMe: false,
  },
  async ({ m, client }) => {
    if (!config.BGMBOT) return;
    if (m.key?.fromMe || m.isSelf) return;
    if (!m.body || typeof m.body !== "string") return;

    const currentBgm = await getActiveBgm();
    if (!currentBgm || Object.keys(currentBgm).length === 0) return;

    const words = m.body.toLowerCase().trim().split(/\s+/);
    const audios = [];
    for (const key in currentBgm) {
      const k = key.toLowerCase();
      if (words.includes(k) || (k.includes(" ") && m.body.toLowerCase().includes(k))) {
        audios.push(currentBgm[key]);
      }
    }

    if (audios.length === 0) return;
    const mp3 = audios[Math.floor(Math.random() * audios.length)];
    if (!mp3) return;

    try {
      return await client.sendMessage(
        m.jid,
        {
          audio: { url: mp3.trim() },
          mimetype: mp3.toLowerCase().includes(".mp3") ? "audio/mpeg" : "audio/mp4",
          ptt: true,
        },
        { quoted: m }
      );
    } catch (err) {
      console.error("BGM Bot send error:", err);
    }
  }
);
