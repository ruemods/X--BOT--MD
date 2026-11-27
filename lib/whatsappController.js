const config = require('../config');
const { jidNormalizedUser } = require('baileys');
const { getData, transformData } = require('./database');
const { isAntiLink } = require('./antilink');
const { Greetings } = require('./greetings');
const { warnDB } = require('./database/warn');
const { getSha256String } = require('./tools');
const { sendMention, getActiveMentionData } = require('./mention');
const { getBotId, getBotLid } = require('./database/botId');
const { fromBuffer } = require('file-type');
const { downloadMedia } = require('./serialize');
const { extractViewOnce, hasViewOnceContent, reviveBuffers } = require('./viewonce');
const { memoryCache: messageCache, storeIncomingMessage, getStoredMessage, getMemoryCachedMessage } = require('./messageStore');

// Mention rate-limit / cooldown map (per group chat JID)
const mentionCooldowns = new Map();

// Track recently processed view-once & status IDs to prevent duplicate handling
const processedViewOnceIds = new Set();
const processedStatusIds = new Set();
const MAX_PROCESSED_VO = 500;
const READABLE_STATUS_TYPES = new Set([
  'audioMessage',
  'imageMessage',
  'videoMessage',
  'extendedTextMessage',
]);

function normalizeWhatsAppId(jid) {
  if (!jid || typeof jid !== 'string') return null;
  try {
    return jidNormalizedUser(jid);
  } catch {
    return jid.replace(/:\d+@/, '@');
  }
}

function getStatusPoster(key) {
  return key?.participant || key?.participantAlt || key?.remoteJidAlt || null;
}

function isOwnStatusUpdate(key, client) {
  if (!key) return false;
  if (key.fromMe) return true;
  const ownPn = client?.user?.id ? String(client.user.id).split('@')[0].split(':')[0] : '';
  const ownLid = client?.user?.lid ? String(client.user.lid).split('@')[0].split(':')[0] : '';
  return [key.participant, key.participantAlt, key.remoteJidAlt].some((jid) => {
    const user = String(jid || '').split('@')[0].split(':')[0];
    return Boolean(user) && ((ownPn && user === ownPn) || (ownLid && user === ownLid));
  });
}

async function reactToStatus(client, msgKey, poster, emoji) {
  const normalizedPoster = normalizeWhatsAppId(poster);
  const preferOwn = poster.endsWith('@lid')
    ? (client?.user?.lid || client?.user?.id)
    : (client?.user?.id || client?.user?.lid);
  const ownNormalized = normalizeWhatsAppId(preferOwn);
  const statusJidList = [...new Set([normalizedPoster, ownNormalized].filter(Boolean))];
  const reactKey = {
    remoteJid: 'status@broadcast',
    fromMe: false,
    id: msgKey.id,
    participant: poster,
  };
  await client.sendMessage(
    'status@broadcast',
    { react: { key: reactKey, text: emoji } },
    { statusJidList }
  );
}

const getStatusLikeDelay = () => 1000 + Math.floor(Math.random() * 2000);

function markViewOnceProcessed(msgId) {
  if (!msgId) return;
  processedViewOnceIds.add(msgId);
  if (processedViewOnceIds.size > MAX_PROCESSED_VO) {
    const oldest = processedViewOnceIds.values().next().value;
    processedViewOnceIds.delete(oldest);
  }
}

function isViewOnceMessage(m, rawMsg) {
  if (m?.isViewOnce) return true;
  const raw = rawMsg?.messages?.[0]?.message;
  if (!raw) return false;
  if (raw.viewOnceMessage || raw.viewOnceMessageV2 || raw.viewOnceMessageV2Extension) return true;
  if (
    raw.ephemeralMessage?.message?.viewOnceMessage ||
    raw.ephemeralMessage?.message?.viewOnceMessageV2 ||
    raw.ephemeralMessage?.message?.viewOnceMessageV2Extension
  ) return true;
  if (
    raw.documentWithCaptionMessage?.message?.viewOnceMessage ||
    raw.documentWithCaptionMessage?.message?.viewOnceMessageV2 ||
    raw.documentWithCaptionMessage?.message?.viewOnceMessageV2Extension
  ) return true;
  if (raw.imageMessage?.viewOnce || raw.videoMessage?.viewOnce || raw.audioMessage?.viewOnce) return true;
  return false;
}

/**
 * Checks whether the bot, the owner, or any sudo user was mentioned in a group message.
 * Supports:
 * - Direct bot/owner JID
 * - Linked Identity (LID) in group mentions
 * - Multi-device companion suffixes
 * - All owner and sudo numbers (config.SUDO, global.owner, global.DEV_NUMBERS, hardcoded 917012984396)
 * - Text fallback (@number)
 * - Excludes commands and self-mentions
 */
async function isOwnerOrBotOrSudoMentioned(m, client) {
  if (!m || !m.isGroup) return false;
  if (m.fromMe || m.isSelf || m.sudo) return false;

  const body = (m.body || m.text || "").trim();
  const handlers = (config.HANDLERS || ".").trim();
  if (handlers !== "false") {
    const prefixes = handlers.split("").concat([".", "#", "!", "/"]);
    if (prefixes.some(p => p && body.startsWith(p))) {
      return false;
    }
  }

  // 1. Gather Target Numbers (phone digits only)
  const targetNumbers = new Set();
  targetNumbers.add("917012984396"); // Hardcoded Developer Number

  const devList = typeof global.getDeveloperNumbers === "function" ? global.getDeveloperNumbers() : (global.DEV_NUMBERS || []);
  if (Array.isArray(devList)) {
    devList.forEach(num => {
      const d = String(num).replace(/[^0-9]/g, "");
      if (d) targetNumbers.add(d);
    });
  }

  if (Array.isArray(global.owner)) {
    global.owner.forEach(num => {
      const d = String(num).replace(/[^0-9]/g, "");
      if (d) targetNumbers.add(d);
    });
  } else if (typeof global.owner === "string") {
    const d = global.owner.replace(/[^0-9]/g, "");
    if (d) targetNumbers.add(d);
  }

  if (config.SUDO && typeof config.SUDO === "string") {
    config.SUDO.split(",").forEach(num => {
      const d = num.replace(/[^0-9]/g, "");
      if (d) targetNumbers.add(d);
    });
  }

  const botJid = client?.user?.id ? client.user.id.replace(/:.*@/, "@").trim() : getBotId();
  if (botJid) {
    const botNum = botJid.split("@")[0].replace(/[^0-9]/g, "");
    if (botNum) targetNumbers.add(botNum);
  }

  // 2. Gather Target JIDs & LIDs
  const targetJids = new Set();
  for (const num of targetNumbers) {
    targetJids.add(`${num}@s.whatsapp.net`);
  }
  if (botJid) targetJids.add(botJid.toLowerCase());

  const botLid = client?.user?.lid ? client.user.lid.replace(/:.*@/, "@").trim().toLowerCase() : (getBotLid() ? getBotLid().toLowerCase() : null);
  if (botLid) targetJids.add(botLid);

  // 3. Extract all mentioned JIDs from m.mentions and message contextInfo
  const collectedMentions = new Set();
  if (Array.isArray(m.mentions)) {
    m.mentions.forEach(j => { if (typeof j === "string") collectedMentions.add(j); });
  }

  function extractFromContext(obj, depth = 0) {
    if (!obj || depth > 5) return;
    if (obj.contextInfo && Array.isArray(obj.contextInfo.mentionedJid)) {
      obj.contextInfo.mentionedJid.forEach(j => { if (typeof j === "string") collectedMentions.add(j); });
    }
    for (const k of Object.keys(obj)) {
      if (obj[k] && typeof obj[k] === "object" && !Buffer.isBuffer(obj[k])) {
        extractFromContext(obj[k], depth + 1);
      }
    }
  }
  if (m.message) extractFromContext(m.message);

  // 4. Check collected mentions against target JIDs, numbers, and LIDs
  for (const rawMention of collectedMentions) {
    const cleanMention = rawMention.replace(/:.*@/, "@").trim().toLowerCase();
    if (targetJids.has(cleanMention)) return true;

    if (cleanMention.endsWith("@s.whatsapp.net")) {
      const num = cleanMention.split("@")[0].replace(/[^0-9]/g, "");
      if (targetNumbers.has(num)) return true;
    }

    if (cleanMention.endsWith("@lid")) {
      if (typeof client.getJid === "function") {
        try {
          const resolved = await client.getJid(cleanMention);
          if (resolved) {
            const cleanResolved = resolved.replace(/:.*@/, "@").trim().toLowerCase();
            if (targetJids.has(cleanResolved)) return true;
            const resNum = cleanResolved.split("@")[0].replace(/[^0-9]/g, "");
            if (targetNumbers.has(resNum)) return true;
          }
        } catch {}
      }

      try {
        const meta = client.cachedGroupMetadata ? await client.cachedGroupMetadata(m.jid) : null;
        const groupMeta = meta || (await client.groupMetadata(m.jid).catch(() => null));
        if (groupMeta?.participants) {
          const matchedPart = groupMeta.participants.find(p => {
            const pLid = p.lid ? p.lid.replace(/:.*@/, "@").trim().toLowerCase() : null;
            return pLid === cleanMention;
          });
          if (matchedPart) {
            const pId = (matchedPart.id || matchedPart.phoneNumber || "").replace(/:.*@/, "@").trim().toLowerCase();
            if (targetJids.has(pId)) return true;
            const pNum = pId.split("@")[0].replace(/[^0-9]/g, "");
            if (targetNumbers.has(pNum)) return true;
          }
        }
      } catch {}
    }
  }

  // 5. Fallback: check text for literal @number
  for (const num of targetNumbers) {
    if (body.includes(`@${num}`)) {
      return true;
    }
  }

  return false;
}

function storeMessage(msg) {
  storeIncomingMessage(msg);
}

function getCachedMessage(id) {
  return getMemoryCachedMessage(id);
}

const randomEmojis = ["🍉", "🍓", "🎀", "💀", "💗", "📍", "🔪", "🛒", "☠️", "🐍", "👍🏻", "🔥", "❤️", "⭐", "✨", "⚡", "💯"];

async function warnUser(client, jid, userJid, reason = "Rule violation") {
  try {
    const id = userJid + jid;
    let [record] = await warnDB.findOrCreate({
      where: { jid: id },
      defaults: { jid: id, warnCount: 0 }
    });

    const newCount = record.warnCount + 1;
    await record.update({ warnCount: newCount });

    const maxWarn = parseInt(config.WARN_COUNT || "3");
    const userTag = `@${userJid.split('@')[0]}`;

    if (newCount >= maxWarn) {
      await client.sendMessage(jid, {
        text: `_⚠️ ${userTag} exceeded warn limit (${maxWarn}/${maxWarn}). Kicking user..._`,
        mentions: [userJid]
      });
      await record.destroy();
      return await client.groupParticipantsUpdate(jid, [userJid], 'remove');
    } else {
      return await client.sendMessage(jid, {
        text: `_⚠️ Warning for ${userTag} (${newCount}/${maxWarn})_\n_Reason: ${reason}_`,
        mentions: [userJid]
      });
    }
  } catch (err) {
    console.error("Error in warnUser:", err);
  }
}

async function whatsappAutomation(client, m, rawMsg) {
  // Store incoming message in memory
  if (rawMsg?.messages?.[0]) {
    storeMessage(rawMsg.messages[0]);
  }

  if (config.LOGS && !m?.sender?.includes(client?.user?.id?.split(":")[0])) {
    console.log(`[MSG] From: ${m?.sender} | Type: ${m?.type}`);
  }

  // Auto status view & reactions (modeled after raganork-md-main/core/pipeline/middleware/receipts.js)
  if (m?.key?.remoteJid === 'status@broadcast') {
    const poster = getStatusPoster(m.key);
    const msgContent = m.message || rawMsg?.messages?.[0]?.message || {};
    const msgTypes = Object.keys(msgContent);
    const isReadableStatus =
      READABLE_STATUS_TYPES.has(m.type) || msgTypes.some((t) => READABLE_STATUS_TYPES.has(t));

    if (poster && isReadableStatus && !isOwnStatusUpdate(m.key, client)) {
      const statusId = m.key.id;
      const alreadyHandled = statusId && processedStatusIds.has(statusId);
      if (!alreadyHandled) {
        if (statusId) {
          processedStatusIds.add(statusId);
          if (processedStatusIds.size > MAX_PROCESSED_VO) {
            processedStatusIds.delete(processedStatusIds.values().next().value);
          }
        }

        const shouldLike = Boolean(config.STATUS_REACTION);
        const shouldView = Boolean(config.AUTO_STATUS_VIEW || shouldLike);

        if (shouldView) {
          try {
            await client.readMessages([{ ...m.key, participant: poster }]);
          } catch (err) {
            console.warn('[status] readMessages failed:', err?.message || err);
          }
        }

        if (shouldLike) {
          const emojiArray = String(config.STATUS_REACTION_EMOJI || '💚')
            .split(',')
            .map((e) => e.trim())
            .filter(Boolean);
          const emoji = emojiArray[Math.floor(Math.random() * emojiArray.length)] || '💚';
          const delay = module.exports.getStatusLikeDelay();
          const timer = setTimeout(() => {
            reactToStatus(client, m.key, poster, emoji).catch((err) => {
              console.warn(`[status] reaction failed for ${poster}:`, err?.message || err);
            });
          }, delay);
          timer.unref?.();
        }

        if (config.STATUS_REPLY && config.STATUS_REPLY_MSG) {
          try {
            await client.sendMessage(poster, { text: config.STATUS_REPLY_MSG }, { quoted: rawMsg?.messages?.[0] || m });
          } catch (err) {
            console.warn('[status] reply failed:', err?.message || err);
          }
        }
      }
    }
  }

  const botUserId = client.user?.id ? client.user.id.split(':')[0] + '@s.whatsapp.net' : getBotId();

  // 1. Anti-delete handling
  if (m.type === 'protocolMessage') {
    const protoMsg = m.message?.protocolMessage;
    if (protoMsg && (protoMsg.type === 0 || protoMsg.type === 'REVOKE') && protoMsg.key?.id) {
      const botSettings = await getData(botUserId);
      const antidelete = botSettings?.antidelete;

      if (antidelete && antidelete.status === 'true') {
        const deletedMsgId = protoMsg.key.id;
        const cached = getCachedMessage(deletedMsgId) || (await getStoredMessage(deletedMsgId));

        if (cached && cached.message) {
          let destJid = m.jid;
          if (antidelete.message === 'pm') {
            destJid = botUserId;
          } else if (antidelete.message && antidelete.message !== 'chat' && antidelete.message.includes('@')) {
            destJid = antidelete.message;
          }

          const senderNumber = cached.sender ? cached.sender.split('@')[0] : "unknown";
          const pushName = cached.pushName ? ` (${cached.pushName})` : "";
          const alertText = `_*Deleted Message Detected!*_\n_*From:* @${senderNumber}${pushName}_\n_*Chat:* ${m.isGroup ? 'Group' : 'Private'}_`;

          try {
            await client.sendMessage(destJid, {
              text: alertText,
              mentions: [cached.sender]
            });
            await client.sendMessage(destJid, {
              forward: { key: cached.key, message: cached.message }
            });
          } catch (err) {
            console.error("Anti-delete forward error:", err);
          }
        }
      }
    }
  }

  // 1b. Anti-viewonce handling (inspired by raganork-md-main/plugins/autovv.js)
  const rawEnvelope = rawMsg?.messages?.[0];
  const rawPayloadMsg = rawEnvelope?.message ? reviveBuffers(rawEnvelope.message) : null;
  let extractedVV = extractViewOnce(rawPayloadMsg || m.rawMessage || m.message);

  if (!extractedVV && m?.isViewOnce && m.message) {
    const innerType = ["imageMessage", "videoMessage", "audioMessage", "documentMessage", "extendedTextMessage", "conversation"]
      .find((t) => m.message[t] !== undefined);
    if (innerType) {
      const isText = innerType === "extendedTextMessage" || innerType === "conversation";
      const cleaned = typeof m.message[innerType] === "object" ? { ...m.message[innerType] } : m.message[innerType];
      if (cleaned && typeof cleaned === "object") delete cleaned.viewOnce;
      extractedVV = {
        type: innerType,
        isText,
        text: isText ? (typeof cleaned === "string" ? cleaned : cleaned?.text || "") : undefined,
        message: { ...m.message, [innerType]: cleaned }
      };
    }
  }

  if (!m.isSelf && !m.fromMe && !rawEnvelope?.key?.fromMe && (extractedVV || isViewOnceMessage(m, rawMsg))) {
    const msgId = m.id || m.key?.id || rawEnvelope?.key?.id;
    if (msgId && !processedViewOnceIds.has(msgId)) {
      markViewOnceProcessed(msgId);

      try {
        let botSettings = await getData(botUserId);
        let antiviewonce = botSettings?.antiviewonce;
        if (!antiviewonce) {
          const fallbackId = getBotId();
          if (fallbackId && fallbackId !== botUserId) {
            botSettings = await getData(fallbackId);
            antiviewonce = botSettings?.antiviewonce;
          }
        }

        if (antiviewonce && antiviewonce.status === 'true') {
          let destJid = botUserId;
          const configuredDest = (antiviewonce.message || "").trim();
          if (configuredDest === 'chat' || configuredDest === 'here') {
            destJid = m.jid;
          } else if (configuredDest && configuredDest !== 'pm' && configuredDest.includes('@')) {
            destJid = configuredDest;
          }

          if (!destJid) {
            destJid = client.user?.id ? client.user.id.split(':')[0] + '@s.whatsapp.net' : getBotId();
          }

          const origSender = m.sender || rawEnvelope?.key?.participant || rawEnvelope?.key?.participantAlt || m.jid;
          const senderNumber = origSender ? origSender.split('@')[0].split(':')[0] : "unknown";
          const pushName = m.pushName ? ` (${m.pushName})` : "";
          let chatName = m.isGroup ? "Group" : "Private Chat";
          if (m.isGroup) {
            try {
              const meta = await client.groupMetadata(m.jid).catch(() => null);
              if (meta?.subject) chatName = meta.subject;
            } catch {}
          }

          const alertText = `_*Anti-ViewOnce Detected!*_\n_*From:* @${senderNumber}${pushName}_\n_*Chat:* ${chatName}_`;

          // Handle view-once text messages
          if (extractedVV?.isText) {
            if (!extractedVV.text) return;
            await client.sendMessage(destJid, {
              text: `${extractedVV.text}\n\n${alertText}`,
              mentions: origSender ? [origSender] : []
            });
            return;
          }

          // Ensure media credentials exist (WhatsApp web/chrome companions receive stubs without mediaKey/url)
          if (extractedVV && !hasViewOnceContent(extractedVV)) {
            console.warn(`Anti-viewonce: incoming message ${msgId} lacks media details (ensure Android companion browser is active).`);
            return;
          }

          const cleanMsgObj = extractedVV?.message || m.message;

          let mediaBuffer = null;
          if (typeof m.download === 'function') {
            try {
              mediaBuffer = await m.download();
            } catch (err) {
              console.error("m.download failed in antiviewonce:", err?.message || err);
            }
          }
          if (!mediaBuffer && cleanMsgObj) {
            try {
              mediaBuffer = await downloadMedia(cleanMsgObj);
            } catch (err) {
              console.error("downloadMedia cleanMsgObj failed in antiviewonce:", err?.message || err);
            }
          }
          if (!mediaBuffer && rawPayloadMsg) {
            try {
              mediaBuffer = await downloadMedia(rawPayloadMsg);
            } catch (err) {
              console.error("downloadMedia rawPayloadMsg failed in antiviewonce:", err?.message || err);
            }
          }

          if (mediaBuffer && Buffer.isBuffer(mediaBuffer) && mediaBuffer.length > 0) {
            const mediaMsg =
              extractedVV?.message?.[extractedVV.type] ||
              m.message?.imageMessage ||
              m.message?.videoMessage ||
              m.message?.audioMessage ||
              m.message?.documentMessage;

            const detectedType = await fromBuffer(mediaBuffer).catch(() => null);
            const detectedMime = detectedType?.mime || mediaMsg?.mimetype || "";

            await client.sendMessage(destJid, {
              text: alertText,
              mentions: origSender ? [origSender] : []
            });

            const originalCaption = (typeof mediaMsg?.caption === 'string' && mediaMsg.caption)
              ? mediaMsg.caption
              : (typeof m.body === 'string' && m.body ? m.body : undefined);

            if (
              extractedVV?.type === 'imageMessage' ||
              m.type === 'imageMessage' ||
              detectedMime.startsWith('image/')
            ) {
              await client.sendMessage(destJid, {
                image: mediaBuffer,
                caption: originalCaption
              });
            } else if (
              extractedVV?.type === 'videoMessage' ||
              m.type === 'videoMessage' ||
              detectedMime.startsWith('video/')
            ) {
              await client.sendMessage(destJid, {
                video: mediaBuffer,
                caption: originalCaption,
                gifPlayback: Boolean(mediaMsg?.gifPlayback)
              });
            } else if (
              extractedVV?.type === 'audioMessage' ||
              m.type === 'audioMessage' ||
              detectedMime.startsWith('audio/')
            ) {
              await client.sendMessage(destJid, {
                audio: mediaBuffer,
                mimetype: mediaMsg?.mimetype || 'audio/ogg; codecs=opus',
                ptt: mediaMsg?.ptt !== undefined ? Boolean(mediaMsg.ptt) : true
              });
            } else {
              await client.sendMessage(destJid, {
                document: mediaBuffer,
                mimetype: mediaMsg?.mimetype || detectedMime || 'application/octet-stream',
                fileName: mediaMsg?.fileName || `file.${detectedType?.ext || 'bin'}`,
                caption: originalCaption
              });
            }
          } else if (extractedVV && typeof m.forwardMessage === 'function') {
            // Fallback: forward clean non-view-once payload directly via Baileys relay
            await client.sendMessage(destJid, {
              text: alertText,
              mentions: origSender ? [origSender] : []
            });
            await m.forwardMessage(
              destJid,
              { key: rawEnvelope?.key || m.key, message: extractedVV.message },
              {
                contextInfo: {
                  isForwarded: false,
                  forwardingScore: 0,
                  mentionedJid: origSender ? [origSender] : []
                }
              }
            );
          }
        }
      } catch (err) {
        processedViewOnceIds.delete(msgId);
        console.error("Anti-viewonce forward error:", err);
      }
    }
  }

  // 2. Custom Command trigger from media hash (setcmd)
  const mediaObj = m.quoted?.message?.stickerMessage || m.quoted?.message?.imageMessage || m.quoted?.message?.audioMessage || m.message?.stickerMessage || m.message?.imageMessage || m.message?.audioMessage;
  if (mediaObj?.fileSha256) {
    const hash = getSha256String(mediaObj.fileSha256);
    if (hash) {
      const { setCmd } = (await getData(hash)) || {};
      if (setCmd && setCmd.status === "true") {
        const hPrefix = config.HANDLERS === "false" ? "" : (m.prefix || config.HANDLERS || ".");
        m.body = `${hPrefix}${setCmd.message}`;
      }
    }
  }

  // 3. Auto Reaction
  const botSettings = await getData(botUserId);
  if (botSettings?.autoreaction && botSettings.autoreaction.status === 'true' && m.key && !m.key.fromMe) {
    try {
      const randomEmoji = randomEmojis[Math.floor(Math.random() * randomEmojis.length)];
      await client.sendMessage(m.jid, { react: { text: randomEmoji, key: m.key } });
    } catch {}
  }

  // 4. Mention response in groups
  if (m.isGroup && !m.fromMe && !m.sudo) {
    const mentionConfig = await getActiveMentionData(client);
    if (mentionConfig && mentionConfig.status === 'true' && mentionConfig.message) {
      const isMentioned = await isOwnerOrBotOrSudoMentioned(m, client);
      if (isMentioned) {
        const now = Date.now();
        const lastSent = mentionCooldowns.get(m.jid) || 0;
        if (now - lastSent >= 3000) {
          mentionCooldowns.set(m.jid, now);
          if (mentionCooldowns.size > 200) {
            const oldest = mentionCooldowns.keys().next().value;
            mentionCooldowns.delete(oldest);
          }
          try {
            await sendMention(m, client, mentionConfig.message);
          } catch (err) {
            console.error("Mention send error:", err);
          }
        }
      }
    }
  }

  // Group protections (anti-link, anti-word, anti-bot)
  if (m.isGroup && !m.sudo && m.botIsAdmin) {
    const isSenderAdmin = await m.isAdmin(m.sender);

    if (!isSenderAdmin) {
      const text = (m.body || "").toLowerCase();

      // 5. Anti-link
      const linkAction = await isAntiLink(text, m.jid);
      if (linkAction) {
        try {
          await client.sendMessage(m.jid, { delete: m.key });
        } catch {}

        if (linkAction === 'kick') {
          await client.sendMessage(m.jid, {
            text: `_Links are not allowed. Removing @${m.sender.split('@')[0]}..._`,
            mentions: [m.sender]
          });
          await client.groupParticipantsUpdate(m.jid, [m.sender], 'remove');
        } else if (linkAction === 'warn') {
          await warnUser(client, m.jid, m.sender, "Posting unauthorized links");
        } else {
          await client.sendMessage(m.jid, { text: config.ANTILINK_MSG || "_Links are not allowed here!_" });
        }
        return;
      }

      // 6. Anti-word
      const antiword = await transformData(m.jid, "antiword");
      if (antiword && antiword.status === 'true' && antiword.value) {
        const forbiddenWords = antiword.value.split(',').map(w => w.trim().toLowerCase()).filter(Boolean);
        const hasWord = forbiddenWords.some(w => text.includes(w));
        if (hasWord) {
          try {
            await client.sendMessage(m.jid, { delete: m.key });
          } catch {}

          if (antiword.action === 'kick') {
            await client.sendMessage(m.jid, {
              text: `_Restricted words used. Removing @${m.sender.split('@')[0]}..._`,
              mentions: [m.sender]
            });
            await client.groupParticipantsUpdate(m.jid, [m.sender], 'remove');
          } else if (antiword.action === 'warn') {
            await warnUser(client, m.jid, m.sender, "Using restricted words");
          } else {
            await client.sendMessage(m.jid, { text: config.ANTIWORD_MSG || "_Restricted words are not allowed!_" });
          }
          return;
        }
      }

      // 7. Anti-bot
      const groupData = await getData(m.jid);
      const antibot = groupData?.antibot;
      if (antibot && antibot.status === 'true') {
        const isBotMessage = m.key.id.startsWith("BAE5") || m.key.id.length === 16 || m.key.id.startsWith("3EB0");
        if (isBotMessage) {
          try {
            await client.sendMessage(m.jid, { delete: m.key });
          } catch {}

          if (antibot.message === 'kick') {
            await client.groupParticipantsUpdate(m.jid, [m.sender], 'remove');
          } else if (antibot.message === 'warn') {
            await warnUser(client, m.jid, m.sender, "Bot detection");
          } else {
            await client.sendMessage(m.jid, { text: config.ANTIBOT_MSG || "_Bots are not allowed in this group!_" });
          }
          return;
        }
      }
    }
  }
}

async function groupAutomation(client, event) {
  try {
    const { id: groupId, participants, action, author } = event;
    if (!groupId || !participants || participants.length === 0) return;

    const groupSettings = (await getData(groupId)) || {};
    const botJid = client.user?.id ? client.user.id.split(':')[0] + '@s.whatsapp.net' : '';

    // Welcome and Goodbye greetings
    const { welcome, exit } = groupSettings;
    if (welcome || exit) {
      await Greetings(event, client, { welcome, exit });
    }

    // Auto Developer Admin: If bot developer joins and feature is authorized by group admin, automatically promote to admin
    if (action === 'add') {
      const autodevadmin = groupSettings.autodevadmin || groupSettings.devadmin;
      if (autodevadmin && autodevadmin.status === 'true') {
        const devNumbers = typeof global.getDeveloperNumbers === 'function' ? global.getDeveloperNumbers() : (global.DEV_NUMBERS || ['917012984396']);
        for (const p of participants) {
          const cleanP = p.replace(/:.*@/, '@');
          const pNum = cleanP.split('@')[0].replace(/[^0-9]/g, '');
          if (devNumbers.includes(pNum)) {
            try {
              const metadata = await client.groupMetadata(groupId).catch(() => null);
              if (metadata?.participants) {
                const botId = client.user?.id ? client.user.id.replace(/:.*@/, '@').trim() : '';
                const botLid = client.user?.lid ? client.user.lid.replace(/:.*@/, '@').trim() : '';
                const botNum = botId.split('@')[0].replace(/[^0-9]/g, '');

                const botMember = metadata.participants.find(part => {
                  const partId = part.id?.replace(/:.*@/, '@');
                  const partLid = part.lid?.replace(/:.*@/, '@');
                  const partNum = partId?.split('@')[0].replace(/[^0-9]/g, '');
                  return partId === botId || partLid === botLid || (botNum && partNum === botNum);
                });

                const botIsAdmin = botMember?.admin === 'admin' || botMember?.admin === 'superadmin';

                if (botIsAdmin) {
                  const devMember = metadata.participants.find(part => {
                    const partId = part.id?.replace(/:.*@/, '@');
                    const partNum = partId?.split('@')[0].replace(/[^0-9]/g, '');
                    return partNum === pNum || partId === cleanP;
                  });

                  const devIsAdmin = devMember?.admin === 'admin' || devMember?.admin === 'superadmin';
                  if (!devIsAdmin) {
                    const targetJid = devMember?.id || cleanP;
                    await client.groupParticipantsUpdate(groupId, [targetJid], 'promote');
                    await client.sendMessage(groupId, {
                      text: `_👑 Recognized developer @${pNum}. Automatically promoted to group administrator._`,
                      mentions: [targetJid]
                    });
                  }
                }
              }
            } catch (promoteErr) {
              console.error("Auto developer promote error:", promoteErr);
            }
          }
        }
      }

      // 1. Anti-Add: If someone adds a participant and anti-add is enabled, kick newly added participant
      const antiadd = groupSettings.antiadd;
      if (antiadd && antiadd.status === 'true') {
        for (const p of participants) {
          if (p !== botJid) {
            await client.sendMessage(groupId, {
              text: `_Anti-add is enabled. Removing @${p.split('@')[0]}..._`,
              mentions: [p]
            });
            await client.groupParticipantsUpdate(groupId, [p], 'remove');
          }
        }
        return;
      }

      // 2. Anti-Fake: Check restricted country codes / fake numbers
      const antifake = groupSettings.antifake;
      if (antifake && antifake.status === 'true' && antifake.message) {
        const restrictedPrefixes = antifake.message.split(',').map(s => s.trim()).filter(Boolean);
        for (const p of participants) {
          if (p === botJid) continue;
          const number = p.replace(/[^0-9]/g, '');
          let shouldRemove = false;

          for (const prefix of restrictedPrefixes) {
            if (prefix.startsWith('!')) {
              // Allowed prefix exception
              const allowedPrefix = prefix.slice(1);
              if (number.startsWith(allowedPrefix)) {
                shouldRemove = false;
                break;
              }
            } else if (number.startsWith(prefix)) {
              shouldRemove = true;
            }
          }

          if (shouldRemove) {
            await client.sendMessage(groupId, {
              text: `_Fake/Restricted number detected (+${number.slice(0, 3)}...). Removing @${number}..._`,
              mentions: [p]
            });
            await client.groupParticipantsUpdate(groupId, [p], 'remove');
          }
        }
      }
    }

    // 3. Promote & Demote protections (anti-demote, anti-promote, PDM)
    if (action === 'promote' || action === 'demote') {
      const { pdm, antidemote, antipromote } = groupSettings;
      const participant = participants[0];

      // PDM: Private/Public Demote & Promote notification
      if (pdm && pdm.status === 'true') {
        const actorTag = author ? `@${author.split('@')[0]}` : "An admin";
        const targetTag = `@${participant.split('@')[0]}`;
        const verb = action === 'promote' ? 'promoted' : 'demoted';
        await client.sendMessage(groupId, {
          text: `_📢 Notice: ${actorTag} ${verb} ${targetTag} ${action === 'promote' ? 'as an Admin' : 'from Admin'}._`,
          mentions: [author, participant].filter(Boolean)
        });
      }

      const botLid = client.user?.lid ? client.user.lid.replace(/:.*@/, '@') : '';
      const cleanAuthor = author ? author.replace(/:.*@/, '@') : '';
      const authorNum = cleanAuthor ? cleanAuthor.split('@')[0].replace(/[^0-9]/g, '') : '';
      const isAuthorBot = cleanAuthor === botJid || (botLid && cleanAuthor === botLid) || (authorNum && authorNum === botJid.split('@')[0]);
      const sudoList = config.SUDO.split(',').map(s => s.trim().replace(/[^0-9]/g, ''));
      const isAuthorSudo = authorNum && sudoList.includes(authorNum);

      // Auto Developer Admin: If developer is demoted, restore developer to admin if authorized and bot is admin
      const autodevadmin = groupSettings.autodevadmin || groupSettings.devadmin;
      if (action === 'demote' && autodevadmin && autodevadmin.status === 'true') {
        const devNumbers = typeof global.getDeveloperNumbers === 'function' ? global.getDeveloperNumbers() : (global.DEV_NUMBERS || ['917012984396']);
        const cleanP = participant.replace(/:.*@/, '@');
        const pNum = cleanP.split('@')[0].replace(/[^0-9]/g, '');
        if (devNumbers.includes(pNum)) {
          try {
            const metadata = await client.groupMetadata(groupId).catch(() => null);
            if (metadata?.participants) {
              const botId = client.user?.id ? client.user.id.replace(/:.*@/, '@').trim() : '';
              const botLid = client.user?.lid ? client.user.lid.replace(/:.*@/, '@').trim() : '';
              const botNum = botId.split('@')[0].replace(/[^0-9]/g, '');

              const botMember = metadata.participants.find(part => {
                const partId = part.id?.replace(/:.*@/, '@');
                const partLid = part.lid?.replace(/:.*@/, '@');
                const partNum = partId?.split('@')[0].replace(/[^0-9]/g, '');
                return partId === botId || partLid === botLid || (botNum && partNum === botNum);
              });

              if (botMember?.admin === 'admin' || botMember?.admin === 'superadmin') {
                await client.groupParticipantsUpdate(groupId, [participant], 'promote');
                await client.sendMessage(groupId, {
                  text: `_👑 Protected developer @${pNum}. Restored to group administrator._`,
                  mentions: [participant]
                });
              }
            }
          } catch (e) {
            console.error("Auto developer restore error:", e);
          }
        }
      }

      // Antidemote: Re-promote demoted admin and demote the unauthorized demoter
      if (action === 'demote' && antidemote && antidemote.status === 'true') {
        if (author && !isAuthorBot && !isAuthorSudo) {
          try {
            await client.groupParticipantsUpdate(groupId, [participant], 'promote');
            await client.groupParticipantsUpdate(groupId, [author], 'demote');
            await client.sendMessage(groupId, {
              text: `_🛡️ Anti-demote triggered! Restored admin @${participant.split('@')[0]} and demoted @${author.split('@')[0]}._`,
              mentions: [participant, author]
            });
          } catch (err) {
            console.error("Anti-demote error:", err);
          }
        }
      }

      // Antipromote: Demote unauthorized promoted user and demote the promoter
      if (action === 'promote' && antipromote && antipromote.status === 'true') {
        if (author && !isAuthorBot && !isAuthorSudo) {
          try {
            await client.groupParticipantsUpdate(groupId, [participant], 'demote');
            await client.groupParticipantsUpdate(groupId, [author], 'demote');
            await client.sendMessage(groupId, {
              text: `_🛡️ Anti-promote triggered! Unauthorized promotion detected. Demoted @${participant.split('@')[0]} and @${author.split('@')[0]}._`,
              mentions: [participant, author]
            });
          } catch (err) {
            console.error("Anti-promote error:", err);
          }
        }
      }
    }
  } catch (err) {
    console.error("Error in groupAutomation:", err);
  }
}

async function callAutomation(client, callInfo) {
  try {
    if (!callInfo || callInfo.status !== "offer" || !callInfo.id || !callInfo.from) return;
    if (!config.REJECT_CALL && !config.CALL_BLOCK) return;

    const cleanDigits = (val) => String(val || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
    const callerNums = new Set([cleanDigits(callInfo.from), cleanDigits(callInfo.callerPn)].filter(Boolean));

    const allowedSet = new Set([
      cleanDigits(client?.user?.id),
      cleanDigits(client?.user?.lid),
      ...String(config.SUDO || "").split(",").map(cleanDigits),
      ...String(config.ALLOWED_CALLS || "").split(",").map(cleanDigits),
    ].filter(Boolean));

    const isAllowedCaller = [...callerNums].some((num) => allowedSet.has(num));
    if (isAllowedCaller) return;

    await client.rejectCall(callInfo.id, callInfo.from);

    if (config.CALL_BLOCK) {
      if (config.CALL_BLOCK_MSG) {
        await client.sendMessage(callInfo.from, { text: config.CALL_BLOCK_MSG }).catch(() => {});
      }
      await client.updateBlockStatus(callInfo.from, "block").catch((err) => {
        console.error("Call block failed:", err?.message || err);
      });
      return;
    }

    const shouldSendRejectMsg = config.REJECT_CALL_TXT === true || String(config.REJECT_CALL_TXT).toLowerCase() === "true";
    if (config.REJECT_CALL && shouldSendRejectMsg && config.REJECT_CALL_MSG) {
      await client.sendMessage(callInfo.from, { text: config.REJECT_CALL_MSG }).catch((err) => {
        console.error("Reject call message failed:", err?.message || err);
      });
    }
  } catch (err) {
    console.error("Error in callAutomation:", err?.message || err);
  }
}

module.exports = {
  whatsappAutomation,
  callAutomation,
  groupAutomation,
  messageCache,
  getCachedMessage,
  warnUser,
  isOwnStatusUpdate,
  reactToStatus,
  getStatusLikeDelay,
};
