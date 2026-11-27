const mongoose = require('mongoose');
const { getBotId, getBotIds } = require('./botId');

const WarnSchema = new mongoose.Schema({
  botId: { type: String, default: getBotId, index: true },
  jid: { type: String, required: true, index: true },
  warnCount: { type: Number, default: 0 }
}, {
  timestamps: true
});

WarnSchema.index({ botId: 1, jid: 1 }, { unique: true });

WarnSchema.methods.update = async function(data = {}) {
  if (data.warnCount !== undefined) this.warnCount = data.warnCount;
  return await this.save();
};

WarnSchema.methods.destroy = async function() {
  return await this.deleteOne();
};

WarnSchema.statics.findOrCreate = async function(options = {}) {
  const where = options.where || {};
  const defaults = options.defaults || {};
  const filter = { botId: { $in: getBotIds() }, jid: where.jid };

  let doc = await this.findOne(filter);
  let created = false;
  if (!doc) {
    doc = await this.create({
      botId: getBotId(),
      jid: where.jid,
      warnCount: defaults.warnCount || 0
    });
    created = true;
  }
  return [doc, created];
};

const warnDB = mongoose.models.Warn || mongoose.model('Warn', WarnSchema);

module.exports = { warnDB };
