const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const axios = require('axios');
const { getData } = require('./database');
const { getBotId } = require('./database/botId');

// In-memory cache for converted audio buffers to avoid redundant downloads & conversions
const audioCache = new Map();
const thumbCache = new Map();
const MAX_CACHE_SIZE = 50;

function setCachedAudio(key, buffer) {
  if (audioCache.size >= MAX_CACHE_SIZE) {
    const firstKey = audioCache.keys().next().value;
    audioCache.delete(firstKey);
  }
  audioCache.set(key, buffer);
}

/**
 * Converts any audio/video input buffer to genuine WhatsApp PTT voice note format:
 * OGG container with Opus audio codec (libopus), 48000Hz, 1 channel (mono).
 */
async function convertToOpus(buffer) {
  const tmpId = crypto.randomBytes(6).toString('hex');
  const inPath = path.join(os.tmpdir(), `temp_in_${tmpId}`);
  const outPath = path.join(os.tmpdir(), `temp_out_${tmpId}.opus`);
  await fs.promises.writeFile(inPath, buffer);

  try {
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', [
        '-y',
        '-i', inPath,
        '-vn',
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-vbr', 'on',
        '-ar', '48000',
        '-ac', '1',
        '-avoid_negative_ts', 'make_zero',
        '-map_metadata', '-1',
        '-f', 'ogg',
        outPath
      ], { timeout: 30000 }, (error, stdout, stderr) => {
        if (error) {
          return reject(new Error(`FFmpeg Opus conversion failed: ${error.message} - ${stderr}`));
        }
        resolve(true);
      });
    });
    return await fs.promises.readFile(outPath);
  } finally {
    try { if (fs.existsSync(inPath)) fs.unlinkSync(inPath); } catch {}
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
  }
}

/**
 * Converts audio/video input buffer to MP3 format
 */
async function convertToMp3(buffer) {
  const tmpId = crypto.randomBytes(6).toString('hex');
  const inPath = path.join(os.tmpdir(), `temp_in_${tmpId}`);
  const outPath = path.join(os.tmpdir(), `temp_out_${tmpId}.mp3`);
  await fs.promises.writeFile(inPath, buffer);

  try {
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', [
        '-y',
        '-i', inPath,
        '-vn',
        '-c:a', 'libmp3lame',
        '-b:a', '128k',
        '-ar', '44100',
        '-ac', '2',
        '-avoid_negative_ts', 'make_zero',
        '-map_metadata', '-1',
        '-f', 'mp3',
        outPath
      ], { timeout: 30000 }, (error, stdout, stderr) => {
        if (error) {
          return reject(new Error(`FFmpeg MP3 conversion failed: ${error.message} - ${stderr}`));
        }
        resolve(true);
      });
    });
    return await fs.promises.readFile(outPath);
  } finally {
    try { if (fs.existsSync(inPath)) fs.unlinkSync(inPath); } catch {}
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
  }
}

async function getActiveMentionData(client) {
  const botUserId = client?.user?.id ? client.user.id.split(':')[0] + '@s.whatsapp.net' : '';
  const candidates = [botUserId, getBotId(), 'bot'].filter(Boolean);

  for (const key of candidates) {
    try {
      const data = await getData(key);
      if (data?.mention && data.mention.message) {
        return {
          ...data.mention,
          sourceKey: key
        };
      }
    } catch {}
  }
  return null;
}

async function sendMention(m, client, text) {
  if (!text || typeof text !== 'string' || !text.trim()) return;

  let quotedMessage = m;
  const types = ['type/image', 'type/video', 'type/audio', 'type/sticker', 'type/gif', 'type/reaction'];
  let cleanText = text;
  let jsonConfig = {};

  const jsonMatch = cleanText.match(/({[\s\S]*})/);
  if (jsonMatch) {
    try {
      jsonConfig = JSON.parse(jsonMatch[0]);
      cleanText = cleanText.replace(jsonMatch[0], '').trim();
      if (jsonConfig.quoted) {
        quotedMessage = jsonConfig.quoted;
      }
    } catch (e) {
      console.error('Failed to parse embedded mention JSON:', e.message);
    }
  }

  let detectedType = 'text';
  for (const t of types) {
    if (cleanText.includes(t)) {
      detectedType = t.replace('type/', '');
      cleanText = cleanText.replace(t, '').trim();
      break;
    }
  }

  let contextInfo = jsonConfig.contextInfo || {};
  if (jsonConfig.linkPreview) {
    contextInfo.externalAdReply = jsonConfig.linkPreview;
  }

  if (contextInfo.externalAdReply) {
    const adReply = contextInfo.externalAdReply;
    if (adReply.thumbnail && typeof adReply.thumbnail === 'string') {
      const thumbUrl = adReply.thumbnail;
      adReply.thumbnailUrl = thumbUrl;
      if (thumbCache.has(thumbUrl)) {
        adReply.thumbnail = thumbCache.get(thumbUrl);
      } else {
        try {
          const thumbRes = await axios.get(thumbUrl, {
            responseType: 'arraybuffer',
            timeout: 6000,
            headers: { 'User-Agent': 'Mozilla/5.0' }
          });
          const thumbBuf = Buffer.from(thumbRes.data);
          thumbCache.set(thumbUrl, thumbBuf);
          adReply.thumbnail = thumbBuf;
        } catch (e) {
          delete adReply.thumbnail;
        }
      }
    }
  }

  if (detectedType === 'reaction') {
    const reactionText = cleanText.match(/^(.*?)\s+type\/reaction/i);
    const rawEmojis = reactionText ? reactionText[1].trim() : cleanText;
    const emojiList = rawEmojis.split(/,\s*/).map(e => e.trim()).filter(Boolean);
    if (emojiList.length > 0) {
      const randomEmoji = emojiList[Math.floor(Math.random() * emojiList.length)];
      return await client.sendMessage(m.jid, {
        react: { text: randomEmoji, key: m.key }
      });
    }
    return;
  }

  const urlRegex = /https?:\/\/[^\s"'<>]+/gi;
  const urls = cleanText.match(urlRegex) || [];

  if (detectedType !== 'text' && urls.length > 0) {
    urls.forEach(url => {
      cleanText = cleanText.replace(url, '');
    });
    cleanText = cleanText
      .replace(/&sender/gi, `@${(m.sender || '').split('@')[0]}`)
      .replace(/&user/gi, m.pushName || 'User')
      .trim();

    const shuffledUrls = [...urls].sort(() => 0.5 - Math.random());
    let selectedUrl = shuffledUrls[0];
    let mediaBuffer = null;

    if (detectedType === 'audio') {
      const isPtt = jsonConfig.ptt !== undefined ? Boolean(jsonConfig.ptt) : true;
      let audioBuffer = null;

      // Try candidate URLs until one succeeds or is retrieved from cache
      for (const candidateUrl of shuffledUrls) {
        selectedUrl = candidateUrl;
        const cacheKey = `${candidateUrl}_${isPtt ? 'opus' : 'mp3'}`;
        if (audioCache.has(cacheKey)) {
          audioBuffer = audioCache.get(cacheKey);
          break;
        }

        try {
          const res = await axios.get(candidateUrl, {
            responseType: 'arraybuffer',
            headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
            timeout: 15000
          });
          if (res.data && res.data.length > 0) {
            mediaBuffer = Buffer.from(res.data);
            if (isPtt) {
              try {
                audioBuffer = await convertToOpus(mediaBuffer);
                setCachedAudio(cacheKey, audioBuffer);
                break;
              } catch (opusErr) {
                console.warn('Opus conversion failed, falling back to mp3:', opusErr.message);
                try {
                  audioBuffer = await convertToMp3(mediaBuffer);
                  setCachedAudio(`${candidateUrl}_mp3`, audioBuffer);
                  break;
                } catch (mp3Err) {
                  console.error('MP3 conversion fallback failed:', mp3Err.message);
                }
              }
            } else {
              try {
                audioBuffer = await convertToMp3(mediaBuffer);
                setCachedAudio(cacheKey, audioBuffer);
                break;
              } catch (mp3Err) {
                console.warn('MP3 conversion failed:', mp3Err.message);
              }
            }
          }
        } catch (e) {
          console.warn(`Failed to fetch mention audio candidate ${candidateUrl}: ${e.message}`);
        }
      }

      const finalIsPtt = isPtt && audioBuffer ? (audioBuffer.subarray(0, 4).toString('ascii') === 'OggS') : false;
      const finalMimetype = finalIsPtt ? 'audio/ogg; codecs=opus' : 'audio/mpeg';

      const audioMsg = {
        audio: audioBuffer || { url: selectedUrl },
        mimetype: finalMimetype,
        ptt: finalIsPtt,
        contextInfo: {
          ...contextInfo,
          mentionedJid: [m.sender]
        }
      };

      if (finalIsPtt && jsonConfig.waveform && Array.isArray(jsonConfig.waveform) && jsonConfig.waveform.length > 0) {
        audioMsg.waveform = Uint8Array.from(jsonConfig.waveform.map(v => Math.max(0, Math.min(100, Math.round(Number(v) || 0)))));
      }

      return await client.sendMessage(m.jid, audioMsg, { quoted: quotedMessage });
    } else {
      try {
        const res = await axios.get(selectedUrl, {
          responseType: 'arraybuffer',
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          timeout: 20000
        });
        mediaBuffer = Buffer.from(res.data);
      } catch (e) {
        console.error('Failed to download media for mention:', selectedUrl, e.message);
      }

      if (detectedType === 'video') {
        const videoMsg = {
          video: mediaBuffer || { url: selectedUrl },
          mimetype: 'video/mp4',
          caption: cleanText || undefined,
          contextInfo: {
            ...contextInfo,
            mentionedJid: [m.sender]
          }
        };
        return await client.sendMessage(m.jid, videoMsg, { quoted: quotedMessage });
      } else if (detectedType === 'gif') {
        const gifMsg = {
          video: mediaBuffer || { url: selectedUrl },
          mimetype: 'video/mp4',
          gifPlayback: true,
          caption: cleanText || undefined,
          contextInfo: {
            ...contextInfo,
            mentionedJid: [m.sender]
          }
        };
        return await client.sendMessage(m.jid, gifMsg, { quoted: quotedMessage });
      } else if (detectedType === 'image') {
        const imageMsg = {
          image: mediaBuffer || { url: selectedUrl },
          mimetype: 'image/jpeg',
          caption: cleanText || undefined,
          contextInfo: {
            ...contextInfo,
            mentionedJid: [m.sender]
          }
        };
        return await client.sendMessage(m.jid, imageMsg, { quoted: quotedMessage });
      } else if (detectedType === 'sticker') {
        const stickerMsg = {
          sticker: mediaBuffer || { url: selectedUrl },
          contextInfo: {
            ...contextInfo,
            mentionedJid: [m.sender]
          }
        };
        return await client.sendMessage(m.jid, stickerMsg, { quoted: quotedMessage });
      }
    }
  }

  // Plain text fallback
  let plainText = cleanText
    .replace(/&sender/gi, `@${(m.sender || '').split('@')[0]}`)
    .replace(/&user/gi, m.pushName || 'User')
    .trim();

  if (!plainText) {
    plainText = `_Hey @${(m.sender || '').split('@')[0]}, I am currently away! Leave a message._`;
  }

  return await client.sendMessage(m.jid, {
    text: plainText,
    contextInfo: {
      ...contextInfo,
      mentionedJid: [m.sender]
    }
  }, { quoted: quotedMessage });
}

module.exports = {
  sendMention,
  convertToOpus,
  convertToMp3,
  getActiveMentionData
};
