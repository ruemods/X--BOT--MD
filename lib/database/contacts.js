const mongoose = require('mongoose');
const { getBotId, getBotIds } = require('./botId');

const ContactSchema = new mongoose.Schema({
  botId: { type: String, default: getBotId, index: true },
  jid: { type: String, required: true, index: true },
  lid: { type: String, default: '' },
  senderName: { type: String, default: 'Unknown' }
}, {
  timestamps: true
});

ContactSchema.index({ botId: 1, jid: 1 }, { unique: true });

ContactSchema.statics.findOne = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) {
    if (query.where.jid) filter.jid = query.where.jid;
    if (query.where.lid) filter.lid = query.where.lid;
  } else if (typeof query === "object") {
    Object.assign(filter, query);
    filter.botId = { $in: getBotIds() };
  }
  return await mongoose.Model.findOne.call(this, filter);
};

ContactSchema.statics.upsert = async function(data = {}) {
  const filter = { botId: { $in: getBotIds() }, jid: data.jid };
  const update = {
    botId: getBotId(),
    jid: data.jid,
    lid: data.lid || '',
    senderName: data.senderName || 'Unknown'
  };
  return await this.findOneAndUpdate(filter, update, { upsert: true, returnDocument: 'after' });
};

const Contacts = mongoose.models.Contact || mongoose.model('Contact', ContactSchema);

// In-memory deduplication cache to prevent writing the same contact to MongoDB on every single message
const seenContacts = new Map();
const CONTACT_CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const MAX_SEEN_CONTACTS = 2000;

async function saveContact(jid, lid, senderName) {
  if (!jid) return;
  const key = `${jid}_${lid || ''}`;
  const now = Date.now();
  const cached = seenContacts.get(key);
  const name = senderName || 'Unknown';

  if (cached && cached.name === name && (now - cached.time < CONTACT_CACHE_TTL)) {
    return; // Already up-to-date in database, skip redundant write
  }

  try {
    await Contacts.upsert({
      jid,
      lid,
      senderName: name
    });
    if (seenContacts.size >= MAX_SEEN_CONTACTS) {
      const oldest = seenContacts.keys().next().value;
      seenContacts.delete(oldest);
    }
    seenContacts.set(key, { name, time: now });
  } catch (error) {
    // Suppress minor duplicate errors during rapid upsert
  }
}

module.exports = {
  Contacts,
  saveContact
};
