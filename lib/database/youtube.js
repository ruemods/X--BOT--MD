const mongoose = require('mongoose');
const { getBotId, getBotIds } = require('./botId');

const YoutubeAuthSchema = new mongoose.Schema({
  botId: { type: String, default: getBotId, index: true },
  key: { type: String, required: true },
  value: { type: String, required: true }
}, {
  timestamps: true
});

YoutubeAuthSchema.index({ botId: 1, key: 1 }, { unique: true });

const YoutubeAuthDB = mongoose.models.YoutubeAuth || mongoose.model('YoutubeAuth', YoutubeAuthSchema);

async function getYoutubeAuth(key) {
  if (!key || mongoose.connection.readyState !== 1) return null;
  const doc = await YoutubeAuthDB.findOne({
    botId: { $in: getBotIds() },
    key: String(key)
  }).lean();
  if (!doc || !doc.value) return null;
  try {
    return JSON.parse(doc.value);
  } catch {
    return null;
  }
}

async function setYoutubeAuth(key, value) {
  if (!key || mongoose.connection.readyState !== 1) return;
  const botId = getBotId();
  await YoutubeAuthDB.findOneAndUpdate(
    { botId: { $in: getBotIds() }, key: String(key) },
    { botId, key: String(key), value: JSON.stringify(value) },
    { upsert: true, returnDocument: 'after' }
  );
}

async function clearYoutubeAuth(key) {
  if (!key || mongoose.connection.readyState !== 1) return;
  await YoutubeAuthDB.deleteMany({
    botId: { $in: getBotIds() },
    key: String(key)
  });
}

module.exports = {
  YoutubeAuthDB,
  getYoutubeAuth,
  setYoutubeAuth,
  clearYoutubeAuth
};
