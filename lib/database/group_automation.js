const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const AutoMuteSchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    chat: { type: String, required: true, index: true },
    time: { type: String, required: true }, // e.g. "22 00"
  },
  { timestamps: true }
);
AutoMuteSchema.index({ botId: 1, chat: 1 }, { unique: true });

const AutoUnmuteSchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    chat: { type: String, required: true, index: true },
    time: { type: String, required: true }, // e.g. "06 00"
  },
  { timestamps: true }
);
AutoUnmuteSchema.index({ botId: 1, chat: 1 }, { unique: true });

const AutoMuteModel = mongoose.models.AutoMute || mongoose.model("AutoMute", AutoMuteSchema);
const AutoUnmuteModel = mongoose.models.AutoUnmute || mongoose.model("AutoUnmute", AutoUnmuteSchema);

async function setAutoMute(chat, time) {
  return await AutoMuteModel.findOneAndUpdate(
    { botId: { $in: getBotIds() }, chat },
    { $set: { botId: getBotId(), chat, time: time.trim() } },
    { upsert: true, new: true }
  );
}

async function delAutoMute(chat) {
  const res = await AutoMuteModel.deleteOne({
    botId: { $in: getBotIds() },
    chat,
  });
  return res.deletedCount > 0;
}

async function getAutoMute(chat = null) {
  const query = { botId: { $in: getBotIds() } };
  if (chat) query.chat = chat;
  return await AutoMuteModel.find(query);
}

async function setAutounMute(chat, time) {
  return await AutoUnmuteModel.findOneAndUpdate(
    { botId: { $in: getBotIds() }, chat },
    { $set: { botId: getBotId(), chat, time: time.trim() } },
    { upsert: true, new: true }
  );
}

async function delAutounMute(chat) {
  const res = await AutoUnmuteModel.deleteOne({
    botId: { $in: getBotIds() },
    chat,
  });
  return res.deletedCount > 0;
}

async function getAutounMute(chat = null) {
  const query = { botId: { $in: getBotIds() } };
  if (chat) query.chat = chat;
  return await AutoUnmuteModel.find(query);
}

module.exports = {
  setAutoMute,
  delAutoMute,
  getAutoMute,
  setAutounMute,
  delAutounMute,
  getAutounMute,
};

