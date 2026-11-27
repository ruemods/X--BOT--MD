const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");
const { getBotId, getBotIds } = require("./botId");
const database = require("./personal");
const config = require("../../config");

const ChatMemorySchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    sessionId: { type: String, required: true, index: true },
    messages: [
      {
        role: { type: String, enum: ["user", "assistant", "system"], required: true },
        content: { type: String, required: true },
        timestamp: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
);

ChatMemorySchema.index({ botId: 1, sessionId: 1 }, { unique: true });
const ChatMemoryModel = mongoose.models.ChatMemory || mongoose.model("ChatMemory", ChatMemorySchema);

// In-memory caches for fast zero-latency lookups
const inMemoryCache = new Map();
const enabledChatStates = new Map();
const MEMORY_FILE = path.join(__dirname, "../../chatMemory.json");
const STATUS_FILE = path.join(__dirname, "../../media/chatbot_status.json");

function loadLocalJson(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf-8"));
    }
  } catch (e) {
    console.error(`Error loading local JSON (${filePath}):`, e.message);
  }
  return {};
}

function saveLocalJson(filePath, data) {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(filePath + ".tmp", JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(filePath + ".tmp", filePath);
  } catch (e) {
    console.error(`Error saving local JSON (${filePath}):`, e.message);
  }
}

// Restore cached states at startup
try {
  const savedStatuses = loadLocalJson(STATUS_FILE);
  for (const [jid, status] of Object.entries(savedStatuses)) {
    enabledChatStates.set(jid, Boolean(status));
  }
  const savedMemory = loadLocalJson(MEMORY_FILE);
  for (const [sid, msgs] of Object.entries(savedMemory)) {
    if (Array.isArray(msgs)) inMemoryCache.set(sid, msgs);
  }
} catch (e) {
  console.error("Error restoring chatbot cache at startup:", e.message);
}

/**
 * Initializes and syncs chatbot enabled states from MongoDB
 */
async function initChatbotStates() {
  if (mongoose.connection.readyState !== 1) return;
  try {
    const results = await database.find({
      botId: { $in: getBotIds() },
      name: "CHATBOT_STATUS"
    });
    if (results && results.length > 0) {
      const statusMap = loadLocalJson(STATUS_FILE);
      for (const item of results) {
        const isEnabled = item.status === "true";
        enabledChatStates.set(item.jid, isEnabled);
        statusMap[item.jid] = isEnabled;
      }
      saveLocalJson(STATUS_FILE, statusMap);
    }
  } catch (err) {
    console.error("Error initializing chatbot states from MongoDB:", err.message);
  }
}

/**
 * Checks whether chatbot is enabled for a given chat
 */
async function getChatbotStatus(chatJid, isGroup) {
  if (enabledChatStates.has(chatJid)) {
    return enabledChatStates.get(chatJid);
  }

  // Check MongoDB if connected
  if (mongoose.connection.readyState === 1) {
    try {
      const doc = await database.findOne({
        botId: { $in: getBotIds() },
        jid: chatJid,
        name: "CHATBOT_STATUS"
      });
      if (doc) {
        const isEnabled = doc.status === "true";
        enabledChatStates.set(chatJid, isEnabled);
        return isEnabled;
      }
    } catch (e) {}
  }

  // Fallback to global defaults from configuration
  const defaultStatus = isGroup
    ? Boolean(config.CHATBOT_GROUP_ENABLED)
    : Boolean(config.CHATBOT_PRIVATE_ENABLED);

  return defaultStatus;
}

/**
 * Enables or disables chatbot for a given chat and persists across restarts
 */
async function setChatbotStatus(chatJid, enabled) {
  const isEnabled = Boolean(enabled);
  enabledChatStates.set(chatJid, isEnabled);

  // Save to local file
  const statusMap = loadLocalJson(STATUS_FILE);
  statusMap[chatJid] = isEnabled;
  saveLocalJson(STATUS_FILE, statusMap);

  // Save to MongoDB if connected
  if (mongoose.connection.readyState === 1) {
    try {
      const filter = { botId: { $in: getBotIds() }, jid: chatJid, name: "CHATBOT_STATUS" };
      const update = {
        botId: getBotId(),
        jid: chatJid,
        name: "CHATBOT_STATUS",
        status: isEnabled ? "true" : "false",
        message: isEnabled ? "true" : "false"
      };
      await database.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after' });
    } catch (err) {
      console.error("Error saving chatbot status to MongoDB:", err.message);
    }
  }
}

/**
 * Retrieves conversation memory for a user session
 */
async function getMemory(sessionId) {
  if (inMemoryCache.has(sessionId)) {
    return inMemoryCache.get(sessionId);
  }

  if (mongoose.connection.readyState === 1) {
    try {
      const doc = await ChatMemoryModel.findOne({
        botId: { $in: getBotIds() },
        sessionId
      });
      if (doc && Array.isArray(doc.messages)) {
        const cleanMsgs = doc.messages.map(m => ({ role: m.role, content: m.content }));
        inMemoryCache.set(sessionId, cleanMsgs);
        return cleanMsgs;
      }
    } catch (e) {
      console.error("Error reading memory from MongoDB:", e.message);
    }
  }

  const localData = loadLocalJson(MEMORY_FILE);
  const msgs = localData[sessionId] || [];
  inMemoryCache.set(sessionId, msgs);
  return msgs;
}

/**
 * Saves a user message and assistant reply to the session memory, trimming to maxHistory
 */
async function saveMemoryTurn(sessionId, userMessage, assistantMessage, maxHistory = 10) {
  let messages = await getMemory(sessionId);
  messages = [...messages, { role: "user", content: userMessage }, { role: "assistant", content: assistantMessage }];

  // Retain only latest maxHistory messages
  if (messages.length > maxHistory) {
    messages = messages.slice(-maxHistory);
  }

  inMemoryCache.set(sessionId, messages);

  // Save to local JSON backup
  const localData = loadLocalJson(MEMORY_FILE);
  localData[sessionId] = messages;
  saveLocalJson(MEMORY_FILE, localData);

  // Save to MongoDB if connected
  if (mongoose.connection.readyState === 1) {
    try {
      await ChatMemoryModel.findOneAndUpdate(
        { botId: { $in: getBotIds() }, sessionId },
        {
          $set: {
            botId: getBotId(),
            sessionId,
            messages: messages.map(m => ({ role: m.role, content: m.content }))
          }
        },
        { upsert: true, returnDocument: 'after' }
      );
    } catch (err) {
      console.error("Error saving memory to MongoDB:", err.message);
    }
  }

  return messages;
}

/**
 * Resets/clears conversation memory for a session
 */
async function resetMemory(sessionId) {
  inMemoryCache.delete(sessionId);

  // Clear from local file
  const localData = loadLocalJson(MEMORY_FILE);
  if (localData[sessionId]) {
    delete localData[sessionId];
    saveLocalJson(MEMORY_FILE, localData);
  }

  // Clear from MongoDB if connected
  if (mongoose.connection.readyState === 1) {
    try {
      await ChatMemoryModel.deleteMany({
        botId: { $in: getBotIds() },
        sessionId
      });
    } catch (err) {
      console.error("Error deleting memory from MongoDB:", err.message);
    }
  }
}

module.exports = {
  getChatbotStatus,
  setChatbotStatus,
  initChatbotStates,
  getMemory,
  saveMemoryTurn,
  resetMemory
};

