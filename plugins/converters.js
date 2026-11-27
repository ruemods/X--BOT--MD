const {
  Sparky,
  isPublic,
  handleMediaUpload,
  extractViewOnce,
  hasViewOnceContent,
  recoverViewOnceFromStore,
  downloadMedia,
} = require("../lib");
const {
  getString,
  AudioData,
  parseAudioData,
  convertToMp3,
  getBuffer,
  getJson,
  audioToBlackVideo,
  webpToMp4,
  rotateMedia,
  trimMedia,
  audioSlow,
  audioSpeed,
  audioBass,
  audioBlow,
  audioDeep,
  audioEarrape,
  audioFast,
  audioFat,
  audioNightcore,
  audioReverse,
  audioSquirrel,
  detectMediaKind,
  downloadTargetMedia,
  aiTTS,
  AI_TTS_VOICES,
} = require("./pluginsCore");
const googleTTS = require("google-tts-api");
const config = require("../config.js");

const lang = getString("converters");

Sparky(
  {
    name: "url",
    fromMe: true,
    desc: "",
    category: "converters",
  },
  async ({ m }) => {
    if (!m.quoted) return m.reply("Reply to an Image/Video/Audio");
    try {
      await m.react("⏫");
      const mediaBuffer = await m.quoted.download();
      const mediaUrl = await handleMediaUpload(mediaBuffer);
      await m.react("✅");
      m.reply(mediaUrl);
    } catch (error) {
      await m.react("❌");
      m.reply(error);
    }
  }
);

Sparky(
  {
    name: "trt",
    fromMe: true,
    desc: "Translate text to a given language",
    category: "tools",
  },
  async ({ m, args }) => {
    try {
      if (!args) return await m.reply("_Reply to any text with lang_\n_Eg : trt ml_");
      const trtxt = m.quoted?.text;
      const trt = await getJson(`${config.API}/api/search/translate?text=${trtxt}&lang=${args}`);
      return m.reply(`${trt.result}`);
    } catch (e) {
      console.error(e);
    }
  }
);

Sparky(
  {
    name: "vv",
    fromMe: true,
    category: "converters",
    desc: "Resends the view Once message",
  },
  async ({ m, client, args }) => {
    if (!m.quoted) return await m.reply("_Not a view once msg!_");

    const rawQuoted = m.quoted.rawMessage || m.quoted.message;
    let vv = extractViewOnce(rawQuoted);

    if (!vv && m.quoted.isViewOnce && m.quoted.message) {
      const innerKeys = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "extendedTextMessage", "conversation"];
      const foundType = innerKeys.find((k) => m.quoted.message[k] !== undefined);
      if (foundType) {
        const isText = foundType === "extendedTextMessage" || foundType === "conversation";
        const cleanedNode =
          typeof m.quoted.message[foundType] === "object"
            ? { ...m.quoted.message[foundType] }
            : m.quoted.message[foundType];
        if (cleanedNode && typeof cleanedNode === "object") delete cleanedNode.viewOnce;
        vv = {
          type: foundType,
          isText,
          text: isText ? (typeof cleanedNode === "string" ? cleanedNode : cleanedNode?.text || "") : undefined,
          message: { ...m.quoted.message, [foundType]: cleanedNode },
        };
      }
    }

    const quotedId = m.quoted.key?.id || m.quoted.stanzaId;
    if (!vv && quotedId) {
      const recovered = await recoverViewOnceFromStore(quotedId);
      if (recovered?.vv) vv = recovered.vv;
    }

    if (!vv) return await m.reply("_Not a view once msg!_");

    let targetJid = m.jid;
    const matchArg = (args || "").trim();
    if (matchArg && matchArg.includes("@")) {
      targetJid = matchArg.split(/\s+/)[0];
    }

    try {
      await m.react("⏫").catch(() => { });

      if (vv.isText) {
        let text = vv.text;
        if (!text && quotedId) {
          const recovered = await recoverViewOnceFromStore(quotedId);
          text = recovered?.vv?.text;
        }
        if (!text) {
          await m.react("❌").catch(() => { });
          return await m.reply("_WhatsApp quoted this view-once text without content and it was not found in message history._");
        }
        await client.sendMessage(targetJid, { text });
        await m.react("✅").catch(() => { });
        return;
      }

      let sourceMsg = { key: m.quoted.key, message: vv.message };
      let activeVV = vv;

      if (!hasViewOnceContent(vv)) {
        const recovered = await recoverViewOnceFromStore(quotedId);
        if (!recovered?.vv) {
          await m.react("❌").catch(() => { });
          return await m.reply("_WhatsApp quoted this view-once message without media details and it was not found in message history. Ensure antiviewonce/Android companion mode is active._");
        }
        activeVV = recovered.vv;
        sourceMsg = { key: recovered.stored?.key || m.quoted.key, message: recovered.vv.message };
      }

      try {
        if (typeof m.forwardMessage === "function") {
          await m.forwardMessage(targetJid, sourceMsg, {
            contextInfo: { isForwarded: false, forwardingScore: 0 },
          });
          await m.react("✅").catch(() => { });
          return;
        }
      } catch (fwdErr) {
        console.warn(".vv forwardMessage failed, falling back to download+send:", fwdErr?.message || fwdErr);
      }

      const buff = (await downloadMedia(activeVV.message)) || (await m.quoted.download().catch(() => null));
      if (!buff || !Buffer.isBuffer(buff) || buff.length === 0) {
        await m.react("❌").catch(() => { });
        return await m.reply("_Failed to download view-once media._");
      }

      const mediaNode = activeVV.message[activeVV.type] || {};
      if (activeVV.type === "imageMessage") {
        await client.sendMessage(targetJid, { image: buff, caption: mediaNode.caption || undefined });
      } else if (activeVV.type === "videoMessage") {
        await client.sendMessage(targetJid, {
          video: buff,
          caption: mediaNode.caption || undefined,
          gifPlayback: Boolean(mediaNode.gifPlayback),
        });
      } else if (activeVV.type === "audioMessage") {
        await client.sendMessage(targetJid, {
          audio: buff,
          mimetype: mediaNode.mimetype || "audio/ogg; codecs=opus",
          ptt: mediaNode.ptt !== undefined ? Boolean(mediaNode.ptt) : true,
        });
      } else {
        await client.sendMessage(targetJid, {
          document: buff,
          mimetype: mediaNode.mimetype || "application/octet-stream",
          fileName: mediaNode.fileName || "viewonce_file",
          caption: mediaNode.caption || undefined,
        });
      }
      await m.react("✅").catch(() => { });
    } catch (e) {
      console.error(".vv error:", e?.message || e);
      await m.react("❌").catch(() => { });
      return await m.reply(`_Failed to recover view-once message: ${e?.message || "Unknown error"}_`);
    }
  }
);

Sparky(
  {
    name: "sticker",
    fromMe: isPublic,
    category: "converters",
    desc: lang.STICKER_DESC || "Converts photo or video to sticker",
    alias: ["s"],
  },
  async ({ m, args }) => {
    const { target, isImage, isVideo, isSticker } = detectMediaKind(m);
    if (!isImage && !isVideo && !isSticker) {
      return await m.reply(lang.STICKER_ALERT || "_Reply to a photo or video to convert to sticker!_");
    }
    await m.react("⏳");
    try {
      const defaultPack = config.STICKER_DATA ? config.STICKER_DATA.split(";")[0] : "X-BOT-MD";
      const defaultAuthor = config.STICKER_DATA && config.STICKER_DATA.split(";")[1] ? config.STICKER_DATA.split(";")[1] : "ASWIN SPARKY";
      const parts = (args || "").trim() ? (args || "").split(/[;,]/) : [];
      const packName = (parts[0] && parts[0].trim()) || defaultPack;
      const authorName = (parts[1] && parts[1].trim()) || defaultAuthor;
      const mediaBuffer = await downloadTargetMedia(m, target);

      await m.sendMsg(m.jid, mediaBuffer, { packName, authorName, quoted: m }, "sticker");
      return await m.react("✅");
    } catch (err) {
      console.error("Sticker error:", err);
      await m.react("❌");
      return await m.reply("_Failed to create sticker: " + err.message + "_");
    }
  }
);

async function buildTaggedMp3(mediaBuffer, args) {
  const rawMp3 = await convertToMp3(mediaBuffer);
  const meta = parseAudioData(args);
  let coverBuf = null;
  if (meta.image) {
    try {
      coverBuf = await getBuffer(meta.image);
    } catch { }
  }
  return await AudioData(rawMp3, {
    title: meta.title,
    body: meta.body,
    image: coverBuf || meta.image,
  });
}

Sparky(
  {
    name: "mp3",
    fromMe: isPublic,
    category: "converters",
    desc: lang.MP3_DESC || "Converts video or audio note to MP3 audio",
    alias: ["tomp3"],
  },
  async ({ m, client, args }) => {
    const { target, isAudio, isVideo } = detectMediaKind(m);
    if (!isAudio && !isVideo) {
      return await m.reply(lang.MP3_ALERT || "_Reply to an audio or video message to convert to MP3!_");
    }
    await m.react("⏳");
    try {
      const mediaBuffer = await downloadTargetMedia(m, target);
      const taggedMp3 = await buildTaggedMp3(mediaBuffer, args);
      await client.sendMessage(m.jid, { audio: taggedMp3, mimetype: "audio/mpeg" });
      return await m.react("✅");
    } catch (e) {
      console.error("MP3 conversion error:", e);
      await m.react("❌");
      return await m.reply("_Failed to convert audio: " + e.message + "_");
    }
  }
);

Sparky(
  {
    name: "take",
    fromMe: isPublic,
    category: "converters",
    desc: lang.TAKE_DESC,
  },
  async ({ m, args, client }) => {
    const { target, isSticker, isAudio, isImage, isVideo } = detectMediaKind(m);
    const isImageOrVideo = isImage || isVideo;
    if (!m.quoted || (!isSticker && !isAudio && !isImageOrVideo)) {
      return m.reply("reply to a sticker/audio");
    }

    await m.react("⏫");
    if (isSticker || isImageOrVideo) {
      args = args || config.STICKER_DATA;
      const parts = args.includes(";") ? args.split(";") : args.split(",");
      const packName = (parts[0] || config.STICKER_DATA.split(";")[0] || "X BOT MD").trim();
      const authorName = (parts[1] || config.STICKER_DATA.split(";")[1] || "ASWIN SPARKY").trim();
      return await m.sendMsg(m.jid, await target.download(), { packName, authorName }, "sticker");
    }
    if (isAudio) {
      const taggedMp3 = await buildTaggedMp3(await target.download(), args);
      await client.sendMessage(m.jid, { audio: taggedMp3, mimetype: "audio/mpeg" });
    }
    await m.react("✅");
  }
);

Sparky(
  {
    name: "photo",
    fromMe: isPublic,
    category: "converters",
    desc: lang.PHOTO_DESC,
  },
  async ({ m }) => {
    if (!m.quoted || !m.quoted.message.stickerMessage || m.quoted.message.stickerMessage.isAnimated) {
      return await m.reply(lang.PHOTO_ALERT);
    }
    await m.react("⏫");
    await m.sendMsg(m.jid, await m.quoted.download(), { quoted: m }, "image");
    return await m.react("✅");
  }
);

async function sendSmartTts(m, client, args, defaultLang = "en") {
  const query = (args || m.quoted?.text || "").trim();
  if (!query) return m.reply("_Enter Query!_");

  let LANG = defaultLang;
  if (/[ഀ-ൿ]+/.test(query)) LANG = "ml";
  let ttsMessage = query;
  let SPEED = 1.0;
  let VOICE = "coral";

  const langMatch = ttsMessage.match(/\{([a-z]{2})\}/i);
  if (langMatch) {
    LANG = langMatch[1].toLowerCase();
    ttsMessage = ttsMessage.replace(langMatch[0], "");
  }

  const speedMatch = ttsMessage.match(/\{([0-9]+(?:\.[0-9]+)?)\}/);
  if (speedMatch) {
    SPEED = parseFloat(speedMatch[1]) || 1.0;
    ttsMessage = ttsMessage.replace(speedMatch[0], "");
  }

  const voicePattern = new RegExp(`\\{(${AI_TTS_VOICES.join("|")})\\}`, "i");
  const voiceMatch = ttsMessage.match(voicePattern);
  if (voiceMatch) {
    VOICE = voiceMatch[1].toLowerCase();
    ttsMessage = ttsMessage.replace(voiceMatch[0], "");
  }

  if (!langMatch && /^.+:[a-z]{2}$/i.test(ttsMessage.trim())) {
    const idx = ttsMessage.lastIndexOf(":");
    LANG = ttsMessage.slice(idx + 1).trim().toLowerCase();
    ttsMessage = ttsMessage.slice(0, idx);
  }

  const finalText = ttsMessage.trim();
  if (!finalText) return m.reply("_Enter Query!_");

  const getGoogleTtsAudio = () => {
    const audioUrl = googleTTS.getAudioUrl(finalText, {
      lang: LANG,
      slow: false,
      host: "https://translate.google.com",
    });
    return { url: audioUrl };
  };

  let audio;
  if (LANG === "ml") {
    audio = getGoogleTtsAudio();
  } else {
    try {
      const ttsResult = await aiTTS(finalText, VOICE, SPEED.toFixed(2));
      if (ttsResult && ttsResult.url) {
        audio = { url: ttsResult.url };
      } else {
        throw new Error(ttsResult?.error || "AI TTS failed");
      }
    } catch (err) {
      console.error("AI TTS failed, falling back to google-tts:", err.message);
      audio = getGoogleTtsAudio();
    }
  }

  return await client.sendMessage(
    m.jid,
    { audio, mimetype: "audio/mpeg", ptt: false, fileName: "tts.mp3" },
    { quoted: m }
  );
}

Sparky(
  {
    name: "tts",
    alias: ["aitts"],
    fromMe: isPublic,
    category: "converters",
    desc: "Text to speech (AI voices & multi-language)",
  },
  async ({ m, client, args }) => sendSmartTts(m, client, args, "en")
);

Sparky(
  {
    name: "say",
    fromMe: isPublic,
    category: "converters",
    desc: "text to speech",
  },
  async ({ m, client, args }) => sendSmartTts(m, client, args, "en")
);

Sparky(
  {
    name: "mp4",
    fromMe: isPublic,
    category: "converters",
    desc: "Converts sticker or media to MP4 video",
  },
  async ({ m }) => {
    if (!m.quoted || !(m.quoted.message.stickerMessage || m.quoted.message.videoMessage)) {
      return await m.reply("_Reply to a sticker or video message!_");
    }
    try {
      await m.react("⏳");
      const buffer = await m.quoted.download();
      const mp4Buffer = await webpToMp4(buffer);
      await m.sendMsg(m.jid, mp4Buffer, { quoted: m }, "video");
      return await m.react("✅");
    } catch (e) {
      console.error("MP4 conversion error:", e);
      await m.react("❌");
      return await m.reply("_Failed to convert to MP4 video._");
    }
  }
);

Sparky(
  {
    name: "gif",
    fromMe: isPublic,
    category: "converters",
    desc: "Converts sticker or video to animated GIF",
  },
  async ({ m }) => {
    if (!m.quoted || !(m.quoted.message.stickerMessage || m.quoted.message.videoMessage)) {
      return await m.reply("_Reply to a sticker or video message!_");
    }
    try {
      await m.react("⏳");
      const buffer = await m.quoted.download();
      const videoBuffer = m.quoted.message.stickerMessage ? await webpToMp4(buffer) : buffer;
      await m.sendMsg(m.jid, videoBuffer, { gifPlayback: true, quoted: m }, "video");
      return await m.react("✅");
    } catch (e) {
      console.error("GIF conversion error:", e);
      await m.react("❌");
      return await m.reply("_Failed to convert to GIF._");
    }
  }
);

async function sendAudioToBlackVideo({ m }) {
  const { target, isAudio } = detectMediaKind(m);
  if (!isAudio) return await m.reply("_Reply to an audio message!_");
  try {
    await m.react("⏳");
    const audioBuffer = await downloadTargetMedia(m, target);
    const videoBuffer = await audioToBlackVideo(audioBuffer);
    await m.sendMsg(m.jid, videoBuffer, { quoted: m }, "video");
    return await m.react("✅");
  } catch (e) {
    console.error("Black video conversion error:", e);
    await m.react("❌");
    return await m.reply("_Failed to convert audio to black video: " + e.message + "_");
  }
}

Sparky({ name: "black", fromMe: isPublic, category: "converters", desc: "Converts audio to video with black background" }, sendAudioToBlackVideo);
Sparky({ name: "mixify", fromMe: isPublic, category: "converters", desc: "Mixes audio into a video with black background" }, sendAudioToBlackVideo);

Sparky(
  {
    name: "rotate",
    fromMe: isPublic,
    category: "converters",
    desc: "Rotate image or video in any direction (left, right, vertical, horizontal, 90, 180, 270)",
  },
  async ({ m, args }) => {
    const { target, isImage, isSticker, isVideo } = detectMediaKind(m);
    if (!isImage && !isSticker && !isVideo) {
      return await m.reply("_Reply to an image or video!_\n_Example: .rotate left, right, vertical, horizontal, 90, 180_");
    }
    let option = (args || "").trim().toLowerCase() || "right";
    if (option === "90") option = "right";
    else if (option === "180") option = "vertical";
    else if (option === "270") option = "left";

    if (!["left", "right", "vertical", "horizontal"].includes(option)) {
      return await m.reply("_Please specify rotation direction: left, right, vertical, or horizontal_\n_Example: .rotate right_");
    }
    try {
      await m.react("⏳");
      const ext = isVideo ? "mp4" : "jpg";
      const mediaBuffer = await downloadTargetMedia(m, target);
      const rotated = await rotateMedia(mediaBuffer, option, ext);
      await m.sendMsg(m.jid, rotated, { quoted: m }, isVideo ? "video" : "image");
      return await m.react("✅");
    } catch (e) {
      console.error("Rotate error:", e);
      await m.react("❌");
      return await m.reply("_Failed to rotate media: " + e.message + "_");
    }
  }
);

Sparky(
  {
    name: "trim",
    fromMe: isPublic,
    category: "converters",
    desc: "Trim audio or video by duration",
  },
  async ({ m, args }) => {
    const { target, isAudio, isVideo } = detectMediaKind(m);
    if (!isAudio && !isVideo) {
      return await m.reply("_Reply to an audio or video!_\n_Example: .trim 1.0,3.0_");
    }
    if (!args || !args.includes(",")) {
      return await m.reply("_Provide start and end seconds separated by comma._\n_Example: .trim 1.0,5.0_");
    }
    const [start, end] = args.split(",").map((s) => s.trim());
    if (isNaN(parseFloat(start)) || isNaN(parseFloat(end))) {
      return await m.reply("_Start and end must be valid numbers._\n_Example: .trim 1.0,5.0_");
    }
    try {
      await m.react("⏳");
      const ext = isVideo ? "mp4" : "mp3";
      const mediaBuffer = await downloadTargetMedia(m, target);
      const trimmed = await trimMedia(mediaBuffer, start, end, ext);
      await m.sendMsg(m.jid, trimmed, { quoted: m, ...(isVideo ? {} : { mimetype: "audio/mpeg" }) }, isVideo ? "video" : "audio");
      return await m.react("✅");
    } catch (e) {
      console.error("Trim error:", e);
      await m.react("❌");
      return await m.reply("_Failed to trim media: " + e.message + "_");
    }
  }
);

const AUDIO_EFFECT_COMMANDS = [
  { name: "slow", alias: ["slowmo", "slow-mo"], desc: "Slows down music & decreases pitch (slowed audio)", fn: audioSlow },
  { name: "speed", desc: "Speeds up music & raises pitch", fn: audioSpeed },
  { name: "bass", desc: "Boosts bass frequencies of an audio", fn: (buf, args) => audioBass(buf, args ? parseInt(args, 10) || 20 : 20), errorMsg: "_Failed to boost bass: " },
  { name: "blow", alias: ["blown"], desc: "Applies blown / bit crusher effect to audio", fn: audioBlow },
  { name: "deep", desc: "Applies deep pitch effect to audio", fn: audioDeep },
  { name: "rep", alias: ["earrape"], desc: "Increases volume / earrape effect", fn: audioEarrape },
  { name: "fast", desc: "Speeds up audio tempo", fn: audioFast },
  { name: "fat", desc: "Applies fat audio filter", fn: audioFat },
  { name: "nightcore", desc: "Applies nightcore pitch and tempo effect", fn: audioNightcore },
  { name: "reverse", desc: "Reverses the audio clip", fn: audioReverse },
  { name: "squirrel", desc: "High pitched squirrel / chipmunk effect", fn: audioSquirrel },
];

for (const effect of AUDIO_EFFECT_COMMANDS) {
  Sparky(
    {
      name: effect.name,
      fromMe: isPublic,
      category: "converters",
      desc: effect.desc,
      ...(effect.alias ? { alias: effect.alias } : {}),
    },
    async ({ m, client, args }) => {
      const { target, isAudio, isVideo } = detectMediaKind(m);
      if (!isAudio && !isVideo) {
        return await m.reply("_Reply to an audio or video message!_");
      }
      try {
        await m.react("⏳");
        const mediaBuffer = await downloadTargetMedia(m, target);
        const processed = await effect.fn(mediaBuffer, args);
        await client.sendMessage(m.jid, { audio: processed, mimetype: "audio/mpeg" }, { quoted: m });
        return await m.react("✅");
      } catch (e) {
        console.error(`${effect.name} error:`, e);
        await m.react("❌");
        return await m.reply(`${effect.errorMsg || "_Failed to process audio: "}${e.message}_`);
      }
    }
  );
}
