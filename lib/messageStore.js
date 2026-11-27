const mongoose = require("mongoose");
const { getBotId } = require("./database/botId");
const { reviveBuffers, extractViewOnce, hasViewOnceContent } = require("./viewonce");

// Fast in-memory LRU cache for immediate anti-delete, .vv, and getMessage lookups
const memoryCache = new Map();
const MAX_MEMORY_CACHE = 3000;

const MessageStoreSchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    msgId: { type: String, required: true, index: true },
    chatJid: { type: String, required: true, index: true },
    senderJid: { type: String, default: "" },
    pushName: { type: String, default: "" },
    fullContent: { type: mongoose.Schema.Types.Mixed, required: true },
    createdAt: { type: Date, default: Date.now, expires: 48 * 3600 }, // Auto-expire after 48h
  },
  {
    timestamps: false,
    strict: false,
  }
);

MessageStoreSchema.index({ botId: 1, msgId: 1 }, { unique: true });

const MessageStoreModel =
  mongoose.models.MessageStore || mongoose.model("MessageStore", MessageStoreSchema);

function bufferReplacer(_, value) {
  if (
    Buffer.isBuffer(value) ||
    value instanceof Uint8Array ||
    (value && value.type === "Buffer" && value.data !== undefined)
  ) {
    return {
      type: "Buffer",
      data: Buffer.from(value?.data ?? value).toString("base64"),
    };
  }
  return value;
}

function stripThumb(key, value) {
  if (key === "jpegThumbnail") return undefined;
  return bufferReplacer(key, value);
}

/**
 * Stores an incoming WhatsApp message in RAM cache and persists asynchronously to MongoDB (if connected).
 */
function storeIncomingMessage(msg) {
  if (!msg || !msg.key || !msg.key.id || !msg.message) return;
  if (msg.key.remoteJid === "status@broadcast") return;

  const id = msg.key.id;
  const sender = msg.sender || msg.key.participant || msg.key.participantAlt || msg.key.remoteJid || "";
  const entry = {
    key: msg.key,
    message: reviveBuffers(msg.message),
    sender,
    pushName: msg.pushName || "",
    jid: msg.key.remoteJid,
    messageTimestamp: msg.messageTimestamp,
    timestamp: Date.now(),
  };

  memoryCache.set(id, entry);
  if (memoryCache.size > MAX_MEMORY_CACHE) {
    const oldestKey = memoryCache.keys().next().value;
    memoryCache.delete(oldestKey);
  }

  // Persist asynchronously without blocking message processing
  if (mongoose.connection?.readyState === 1) {
    try {
      const serialized = JSON.parse(
        JSON.stringify(
          {
            key: msg.key,
            message: msg.message,
            pushName: msg.pushName || "",
            messageTimestamp: msg.messageTimestamp,
          },
          stripThumb
        )
      );

      MessageStoreModel.findOneAndUpdate(
        { botId: getBotId(), msgId: id },
        {
          $set: {
            botId: getBotId(),
            msgId: id,
            chatJid: msg.key.remoteJid,
            senderJid: sender,
            pushName: msg.pushName || "",
            fullContent: serialized,
            createdAt: new Date(),
          },
        },
        { upsert: true }
      ).catch(() => {});
    } catch (_) {}
  }
}

/**
 * Retrieves a stored message by WhatsApp message ID from RAM or MongoDB, reviving any Buffer fields.
 */
async function getStoredMessage(id) {
  if (!id) return null;

  const mem = memoryCache.get(id);
  if (mem) return mem;

  if (mongoose.connection?.readyState === 1) {
    try {
      const doc = await MessageStoreModel.findOne({ msgId: id }).lean();
      if (doc?.fullContent) {
        const revived = reviveBuffers(doc.fullContent);
        const recovered = {
          key: revived.key,
          message: revived.message,
          sender: doc.senderJid || revived.key?.participant || revived.key?.remoteJid || "",
          pushName: doc.pushName || revived.pushName || "",
          jid: doc.chatJid || revived.key?.remoteJid || "",
          messageTimestamp: revived.messageTimestamp,
          timestamp: doc.createdAt ? new Date(doc.createdAt).getTime() : Date.now(),
        };
        memoryCache.set(id, recovered);
        return recovered;
      }
    } catch (_) {}
  }

  return null;
}

/**
 * Synchronous lookup in RAM cache (used by anti-delete sync path if needed).
 */
function getMemoryCachedMessage(id) {
  return id ? memoryCache.get(id) || null : null;
}

/**
 * Recovers a view-once message from the in-memory or persistent store when WhatsApp quotes it as a stub.
 */
async function recoverViewOnceFromStore(id) {
  if (!id) return null;
  const stored = await getStoredMessage(id);
  if (!stored?.message) return null;

  const vv = extractViewOnce(stored.message);
  return hasViewOnceContent(vv) ? { vv, stored } : null;
}

module.exports = {
  memoryCache,
  storeIncomingMessage,
  getStoredMessage,
  getMemoryCachedMessage,
  recoverViewOnceFromStore,
};
