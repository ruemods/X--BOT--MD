const os = require('os');
const axios = require('axios');
const config = require('../config');
const { formatBytes } = require('../plugins/pluginsCore/utils');

function runtime() {
  const duration = process.uptime();
  const seconds = Math.floor(duration % 60);
  const minutes = Math.floor((duration / 60) % 60);
  const hours = Math.floor((duration / (60 * 60)) % 24);
  const days = Math.floor(duration / (60 * 60 * 24));
  const timeStr = `${hours.toString().padStart(2, "0")}:${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  return days > 0 ? `${days}d ${timeStr}` : timeStr;
}

function extractMediaUrls(text) {
  if (!text) return [];
  const regexp = /https?:\/\/[^\s"'<>]+/gi;
  const matches = text.match(regexp) || [];
  return matches.filter(url => {
    const ext = url.split(/[?#]/)[0].split('.').pop().toLowerCase();
    return ['jpg', 'jpeg', 'png', 'gif', 'mp4', 'webp'].includes(ext);
  });
}

async function sendAlive(m, client, ALIVE_DATA) {
  const sstart = Date.now();
  let quotedMessage = undefined;
  let rawData = (ALIVE_DATA && typeof ALIVE_DATA === 'string' && ALIVE_DATA.trim())
    ? ALIVE_DATA.trim()
    : (config.ALIVE_DATA || config.ALIVE || "");

  if (!rawData || !rawData.trim()) {
    rawData = `*Hey &user!* ⚡\n\n` +
      `*🤖 Status:* Active & Online\n` +
      `*⏳ Uptime:* &runtime\n` +
      `*💾 RAM:* &ram\n` +
      `*⚡ Speed:* &speed ms\n` +
      `*🌐 Platform:* &platform\n` +
      `*🔧 Mode:* &mode\n` +
      `*📅 Date:* &date\n\n` +
      `_Powered by X-BOT-MD_`;
  }

  let msg = {
    contextInfo: {}
  };

  const extractions = rawData.match(/#([\s\S]*?)#/g);
  let cleanData = rawData;

  if (extractions) {
    cleanData = cleanData.replace(/#([\s\S]*?)#/g, '');
    msg.contextInfo.externalAdReply = {
      containsAutoReply: true,
      mediaType: 2
    };

    extractions.forEach(item => {
      let ext = item.slice(1, -1).trim().replace(/^[\\\/]/, '');
      if (/adattribution|adreply/i.test(ext)) msg.contextInfo.externalAdReply.showAdAttribution = true;
      if (/largerthumbnail|largethumb/i.test(ext)) msg.contextInfo.externalAdReply.renderLargerThumbnail = true;
      if (/^title[\\\/:]?/i.test(ext)) msg.contextInfo.externalAdReply.title = ext.replace(/^title[\\\/:]?/i, '').trim();
      if (/^body[\\\/:]?/i.test(ext)) msg.contextInfo.externalAdReply.body = ext.replace(/^body[\\\/:]?/i, '').trim();
      if (/^(thumbnail|thumb)[\\\/:]?/i.test(ext) && !/largerthumbnail|largethumb/i.test(ext)) {
        msg.contextInfo.externalAdReply.thumbnailUrl = ext.replace(/^(thumbnail|thumb)[\\\/:]?/i, '').trim().replace(/\s+/g, '');
      }
      if (/^sourceurl[\\\/:]?/i.test(ext)) {
        msg.contextInfo.externalAdReply.sourceUrl = ext.replace(/^sourceurl[\\\/:]?/i, '').trim().replace(/\s+/g, '');
      }
      if (/^mediaurl[\\\/:]?/i.test(ext)) {
        msg.contextInfo.externalAdReply.mediaUrl = ext.replace(/^mediaurl[\\\/:]?/i, '').trim().replace(/\s+/g, '');
      }
    });

    if (msg.contextInfo.externalAdReply.thumbnailUrl) {
      try {
        const thumbRes = await axios.get(msg.contextInfo.externalAdReply.thumbnailUrl, {
          responseType: 'arraybuffer',
          timeout: 6000,
          headers: { 'User-Agent': 'Mozilla/5.0' }
        });
        msg.contextInfo.externalAdReply.thumbnail = Buffer.from(thumbRes.data);
      } catch (e) {
        // Fallback to URL only
      }
    }
  } else {
    // Default externalAdReply preview
    msg.contextInfo.externalAdReply = {
      title: "X-BOT-MD IS ALIVE",
      body: `Uptime: ${runtime()}`,
      mediaType: 1,
      thumbnailUrl: "https://files.catbox.moe/ttdne9.jpg",
      sourceUrl: "https://github.com/Aswin-Sparky/XBOTMD",
      renderLargerThumbnail: true
    };
  }

  let quote = { author: "X-BOT-MD", body: "A powerful WhatsApp multi-device bot." };
  try {
    const qRes = await axios.get("https://favqs.com/api/qotd", { timeout: 2500 });
    if (qRes.data?.quote) {
      quote = qRes.data.quote;
    }
  } catch { }

  const date = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const platform = process.env.RENDER ? "Render" : process.env.KOYEB_APP_ID ? "Koyeb" : os.platform();
  const sender = m.sender || "";
  const senderNumber = sender.replace(/[^0-9]/g, '');
  const user = m.pushName || "User";
  const eend = Date.now();
  const speed = eend - sstart;

  const isGif = /&gif/i.test(cleanData);
  const shouldReply = /&reply/i.test(cleanData);
  if (shouldReply) quotedMessage = m;

  let text = cleanData
    .replace(/&ram/gi, formatBytes(os.totalmem() - os.freemem()))
    .replace(/&sender/gi, `@${senderNumber}`)
    .replace(/&user/gi, user)
    .replace(/&quote/gi, quote.body || "")
    .replace(/&reply/gi, "")
    .replace(/&author/gi, quote.author || "")
    .replace(/&version/gi, config.VERSION || "4.0.0")
    .replace(/&prefix/gi, config.HANDLERS === "false" ? "" : (config.HANDLERS || "."))
    .replace(/&mode/gi, config.WORK_TYPE || "public")
    .replace(/&platform/gi, platform)
    .replace(/&date/gi, date)
    .replace(/&speed/gi, String(speed))
    .replace(/&gif/gi, "")
    .replace(/&runtime/gi, runtime());

  if (rawData.includes('&sender') && sender) {
    msg.contextInfo.mentionedJid = [sender];
  }

  const mediaUrls = extractMediaUrls(text);
  const selectedUrl = mediaUrls.length > 0 ? mediaUrls[Math.floor(Math.random() * mediaUrls.length)] : null;

  if (selectedUrl) {
    mediaUrls.forEach(url => {
      text = text.replace(url, '');
    });
  }
  text = text.trim();

  if (selectedUrl) {
    const cleanUrl = selectedUrl.split(/[?#]/)[0].toLowerCase();
    const isVideo = cleanUrl.endsWith('.mp4') || isGif;
    const isImage = cleanUrl.endsWith('.jpg') || cleanUrl.endsWith('.jpeg') || cleanUrl.endsWith('.png') || cleanUrl.endsWith('.webp');

    let mediaBuffer = null;
    try {
      const mediaRes = await axios.get(selectedUrl, {
        responseType: 'arraybuffer',
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
        timeout: 12000
      });
      mediaBuffer = Buffer.from(mediaRes.data);
    } catch (e) {
      // Direct stream fallback
    }

    if (isVideo) {
      msg.video = mediaBuffer || { url: selectedUrl };
      if (isGif || cleanUrl.endsWith('.gif')) {
        msg.gifPlayback = true;
      }
      msg.caption = text;
    } else if (isImage) {
      msg.image = mediaBuffer || { url: selectedUrl };
      msg.caption = text;
    } else {
      msg.text = text;
    }
  } else {
    msg.text = text;
  }

  return await client.sendMessage(m.jid, msg, quotedMessage ? { quoted: quotedMessage } : {});
}

module.exports = {
  sendAlive,
  runtime,
  formatBytes,
  extractMediaUrls
};

