const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const PersonalSchema = new mongoose.Schema({
  botId: { type: String, default: getBotId, index: true },
  jid: { type: String, required: true, index: true },
  name: { type: String, required: true, index: true },
  message: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, required: true }
}, {
  timestamps: true,
  strict: false
});

PersonalSchema.index({ botId: 1, jid: 1, name: 1 }, { unique: true });

PersonalSchema.statics.findAll = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) {
    if (query.where.jid) filter.jid = query.where.jid;
    if (query.where.name) filter.name = query.where.name;
    if (query.where.status) filter.status = query.where.status;
  } else if (typeof query === "object" && !query.where) {
    Object.assign(filter, query);
    filter.botId = { $in: getBotIds() };
  }

  const docs = await this.find(filter);
  return docs.map((doc) => {
    doc.dataValues = {
      jid: doc.jid,
      name: doc.name,
      message: doc.message,
      status: doc.status,
    };
    return doc;
  });
};

PersonalSchema.statics.destroy = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) {
    if (query.where.jid) filter.jid = query.where.jid;
    if (query.where.name) filter.name = query.where.name;
  }
  return await this.deleteMany(filter);
};

const database = mongoose.models.Personal || mongoose.model("Personal", PersonalSchema);

module.exports = database;
