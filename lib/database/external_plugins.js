const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const PluginSchema = new mongoose.Schema({
  botId: { type: String, default: getBotId, index: true },
  name: { type: String, required: true, index: true },
  url: { type: String, required: true }
}, {
  timestamps: true
});

PluginSchema.index({ botId: 1, name: 1 }, { unique: true });

PluginSchema.statics.findAll = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) {
    if (query.where.name) filter.name = query.where.name;
    if (query.where.url) filter.url = query.where.url;
  }
  const docs = await this.find(filter);
  return docs.map(doc => {
    doc.dataValues = {
      name: doc.name,
      url: doc.url
    };
    return doc;
  });
};

PluginSchema.statics.findOne = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) {
    if (query.where.name) filter.name = query.where.name;
    if (query.where.url) filter.url = query.where.url;
  }
  return await mongoose.Model.findOne.call(this, filter);
};

PluginSchema.methods.destroy = async function() {
  return await this.deleteOne();
};

const externalPlugins = mongoose.models.Plugin || mongoose.model("Plugin", PluginSchema);

async function installExternalPlugins(adres, file) {
  const existingPlugin = await externalPlugins.findOne({
    where: { name: file }
  });
  if (existingPlugin) {
    return false;
  } else {
    return await externalPlugins.create({
      botId: getBotId(),
      url: adres,
      name: file
    });
  }
}

module.exports = {
  externalPlugins,
  installExternalPlugins
};
