const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const FilterSchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    chat: { type: String, required: true, index: true }, // jid, 'global_group', or 'global_dm'
    pattern: { type: String, required: true },
    text: { type: String, required: true },
    regex: { type: Boolean, default: false },
  },
  {
    timestamps: true,
  }
);

FilterSchema.index({ botId: 1, chat: 1, pattern: 1 }, { unique: true });

const FilterModel = mongoose.models.Filter || mongoose.model("Filter", FilterSchema);

async function setFilter(jid, pattern, text, isRegex = false) {
  const normPattern = String(pattern).trim().toLowerCase();
  return await FilterModel.findOneAndUpdate(
    { botId: { $in: getBotIds() }, chat: jid, pattern: normPattern },
    { $set: { botId: getBotId(), chat: jid, pattern: normPattern, text, regex: Boolean(isRegex) } },
    { upsert: true, new: true }
  );
}

async function deleteFilter(jid, pattern) {
  const normPattern = String(pattern).trim().toLowerCase();
  const res = await FilterModel.deleteOne({
    botId: { $in: getBotIds() },
    chat: jid,
    pattern: normPattern,
  });
  return res.deletedCount > 0;
}

async function getFilter(jid, pattern = null) {
  const query = { botId: { $in: getBotIds() }, chat: jid };
  if (pattern !== null) {
    query.pattern = String(pattern).trim().toLowerCase();
  }
  const res = await FilterModel.find(query);
  return res.length > 0 ? res : false;
}

async function setGFilter(pattern, text, isRegex = false) {
  return await setFilter("global_group", pattern, text, isRegex);
}

async function deleteGFilter(pattern) {
  return await deleteFilter("global_group", pattern);
}

async function getGFilter(pattern = null) {
  return await getFilter("global_group", pattern);
}

async function setDFilter(pattern, text, isRegex = false) {
  return await setFilter("global_dm", pattern, text, isRegex);
}

async function deleteDFilter(pattern) {
  return await deleteFilter("global_dm", pattern);
}

async function getDFilter(pattern = null) {
  return await getFilter("global_dm", pattern);
}

module.exports = {
  FilterModel,
  setFilter,
  deleteFilter,
  getFilter,
  setGFilter,
  deleteGFilter,
  getGFilter,
  setDFilter,
  deleteDFilter,
  getDFilter,
};

