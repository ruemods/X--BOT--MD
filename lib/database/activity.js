const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const ActivitySchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    chat: { type: String, required: true, index: true },
    sender: { type: String, required: true, index: true },
    name: { type: String, default: "" },
    total: { type: Number, default: 0 },
    lastSeen: { type: Number, default: () => Date.now() },
  },
  { timestamps: true }
);

ActivitySchema.index({ botId: 1, chat: 1, sender: 1 }, { unique: true });

const ActivityModel = mongoose.models.Activity || mongoose.model("Activity", ActivitySchema);

// In-memory buffer to aggregate high-frequency chat message activity before writing to DB
const activityBuffer = new Map();
let flushTimer = null;

async function flushActivityBuffer() {
  if (activityBuffer.size === 0) return;
  const entries = Array.from(activityBuffer.entries());
  activityBuffer.clear();

  const operations = entries.map(([_, data]) => {
    return ActivityModel.updateOne(
      { botId: { $in: getBotIds() }, chat: data.chat, sender: data.sender },
      {
        $set: { botId: getBotId(), chat: data.chat, sender: data.sender, name: data.name, lastSeen: data.lastSeen },
        $inc: { total: data.count },
      },
      { upsert: true }
    ).catch(() => {});
  });

  await Promise.allSettled(operations);
}

function scheduleFlush() {
  if (!flushTimer) {
    flushTimer = setTimeout(async () => {
      flushTimer = null;
      await flushActivityBuffer();
    }, 10000);
    if (flushTimer.unref) flushTimer.unref();
  }
}

async function recordActivity(chat, sender, name = "") {
  if (!chat || !sender) return;
  const key = `${chat}_${sender}`;
  const existing = activityBuffer.get(key) || { chat, sender, name: "", count: 0, lastSeen: 0 };
  existing.count += 1;
  if (name) existing.name = name;
  existing.lastSeen = Date.now();
  activityBuffer.set(key, existing);
  scheduleFlush();
}

async function getChatActivity(chat) {
  await flushActivityBuffer();
  return await ActivityModel.find({ botId: { $in: getBotIds() }, chat });
}

module.exports = {
  ActivityModel,
  recordActivity,
  getChatActivity,
  flushActivityBuffer
};

