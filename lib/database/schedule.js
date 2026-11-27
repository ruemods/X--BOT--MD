const mongoose = require("mongoose");
const { getBotId, getBotIds } = require("./botId");

const ScheduleSchema = new mongoose.Schema({
  botId: { type: String, default: getBotId, index: true },
  jid: { type: String, required: true, index: true },
  date: { type: String, required: true, index: true },
  content: { type: mongoose.Schema.Types.Mixed, required: true },
  status: { type: String, default: "true" },
}, {
  timestamps: true
});

ScheduleSchema.index({ botId: 1, jid: 1, date: 1 }, { unique: true });

ScheduleSchema.statics.findAll = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) Object.assign(filter, query.where);
  const docs = await this.find(filter).sort(query && query.order ? { date: 1 } : {});
  return docs.map(doc => {
    doc.dataValues = {
      jid: doc.jid,
      date: doc.date,
      content: doc.content,
      status: doc.status
    };
    return doc;
  });
};

ScheduleSchema.statics.findOne = async function(query = {}) {
  const filter = { botId: { $in: getBotIds() } };
  if (query && query.where) Object.assign(filter, query.where);
  return await mongoose.Model.findOne.call(this, filter);
};

ScheduleSchema.methods.destroy = async function() {
  return await this.deleteOne();
};

const scheduleDB = mongoose.models.Schedule || mongoose.model("Schedule", ScheduleSchema);

const setSchedule = async (jid, date, status, content) => {
  try {
    if (!jid || !date || !status || !content) {
      throw new Error("All parameters (jid, date, status, content) are required.");
    }
    const filter = { botId: { $in: getBotIds() }, jid, date };
    const update = {
      botId: getBotId(),
      jid,
      date,
      content,
      status
    };
    const newSchedule = await scheduleDB.findOneAndUpdate(
      filter,
      update,
      { upsert: true, returnDocument: 'after' }
    );
    return newSchedule;
  } catch (error) {
    console.error("Error setting schedule:", error.message);
    throw error;
  }
};

const getSchedule = async () => {
  try {
    const schedules = await scheduleDB.find({ botId: { $in: getBotIds() }, status: "true" }).sort({ date: 1 });
    return schedules.map(s => ({
      jid: s.jid,
      date: s.date,
      content: s.content,
      status: s.status
    }));
  } catch (error) {
    console.error("Error getting schedules:", error.message);
    throw error;
  }
};

const delSchedule = async (jid, date) => {
  try {
    if (!jid || !date) {
      throw new Error("Both jid and date are required to delete a schedule.");
    }
    const result = await scheduleDB.deleteOne({ botId: { $in: getBotIds() }, jid, date });
    if (result.deletedCount === 0) {
      return false;
    }
    return true;
  } catch (error) {
    console.error("Error deleting schedule:", error.message);
    throw error;
  }
};

module.exports = {
  scheduleDB,
  setSchedule,
  getSchedule,
  delSchedule
};
