const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const StickCmdSchema = new mongoose.Schema(
  {
    botId: { type: String, default: getBotId, index: true },
    file: { type: String, required: true, index: true }, // sha256 of sticker
    command: { type: String, required: true },
  },
  { timestamps: true }
);

StickCmdSchema.index({ botId: 1, file: 1 }, { unique: true });

const StickCmdModel = mongoose.models.StickCmd || mongoose.model("StickCmd", StickCmdSchema);

async function stickCmd(file, command) {
  return await StickCmdModel.findOneAndUpdate(
    { botId: { $in: getBotIds() }, file: String(file).trim() },
    { $set: { botId: getBotId(), file: String(file).trim(), command: String(command).trim() } },
    { upsert: true, new: true }
  );
}

async function unstickCmd(identifier) {
  const idStr = String(identifier).trim();
  const res = await StickCmdModel.deleteMany({
    botId: { $in: getBotIds() },
    $or: [{ file: idStr }, { command: idStr }],
  });
  return res.deletedCount > 0;
}

async function getSticks() {
  return await StickCmdModel.find({ botId: { $in: getBotIds() } });
}

async function getStickCmd(file) {
  if (!file) return null;
  const doc = await StickCmdModel.findOne({ botId: { $in: getBotIds() }, file: String(file).trim() });
  return doc ? doc.command : null;
}

module.exports = {
  StickCmdModel,
  stickCmd,
  unstickCmd,
  getSticks,
  getStickCmd,
};

