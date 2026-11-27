const database = require("./personal");
const { scheduleDB, setSchedule, getSchedule, delSchedule } = require("./schedule");
const { getBotId, getBotIds } = require("./botId");

// In-memory data cache for high-frequency WhatsApp message lookups
const dataCache = new Map();
const CACHE_TTL_MS = 30000; // 30-second TTL
const MAX_CACHE_ENTRIES = 500;

function getCachedData(jid) {
  if (!jid) return null;
  const item = dataCache.get(jid);
  if (!item) return null;
  if (Date.now() - item.timestamp > CACHE_TTL_MS) {
    dataCache.delete(jid);
    return null;
  }
  return JSON.parse(JSON.stringify(item.data));
}

function setCachedData(jid, data) {
  if (!jid) return;
  if (dataCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = dataCache.keys().next().value;
    dataCache.delete(oldestKey);
  }
  dataCache.set(jid, { data, timestamp: Date.now() });
}

function invalidateCache(jid) {
  if (jid) {
    dataCache.delete(jid);
  } else {
    dataCache.clear();
  }
}

async function setData(jid, message, status, name) {
  try {
    invalidateCache(jid);
    const filter = { botId: { $in: getBotIds() }, jid, name };
    const update = {
      botId: getBotId(),
      jid,
      name,
      message,
      status: String(status)
    };
    const result = await database.findOneAndUpdate(filter, update, {
      upsert: true,
      returnDocument: 'after'
    });
    return [result];
  } catch (error) {
    console.error("Error occurred while setting data:", error);
    return false;
  }
}

async function getData(jid) {
  if (!jid) return {};
  const cached = getCachedData(jid);
  if (cached) return cached;

  try {
    const results = await database.find({
      botId: { $in: getBotIds() },
      jid: jid,
    });
    if (!results || results.length === 0) {
      setCachedData(jid, {});
      return {};
    }
    const statusObject = {};
    results.forEach((item) => {
      statusObject[item.name] = {
        message: item.message,
        jid: item.jid,
        status: item.status
      };
    });

    setCachedData(jid, statusObject);
    return statusObject;
  } catch (error) {
    console.error("Error occurred while getting data by jid:", error);
    return false;
  }
}

async function removeData(jid, name) {
  try {
    invalidateCache(jid);
    const result = await database.deleteMany({
      botId: { $in: getBotIds() },
      jid: jid,
      name: name
    });
    return result.deletedCount > 0;
  } catch (error) {
    console.error("Error occurred while removing data:", error);
    return false;
  }
}

async function removeCmd(name) {
  try {
    invalidateCache();
    const result = await database.deleteMany({
      botId: { $in: getBotIds() },
      name: "setCmd",
      message: name
    });
    return result.deletedCount > 0;
  } catch (error) {
    console.error("Error in removeCmd:", error);
    return false;
  }
}

async function transformData(id, type) {
  try {
    const data = await getData(id);
    if (!data) return false;

    if (type === "antidelete") {
      const { antidelete } = data;
      if (!antidelete) return false;
      let parsedMessage = {};
      try {
        parsedMessage = typeof antidelete.message === "string" ? JSON.parse(antidelete.message) : antidelete.message;
      } catch {
        parsedMessage = { action: antidelete.message, value: antidelete.message };
      }
      return {
        action: parsedMessage?.action || antidelete.message,
        value: parsedMessage?.value || antidelete.message,
        status: antidelete.status,
        jid: antidelete.jid,
      };
    } else if (type === "antiword") {
      const { antiword } = data;
      if (!antiword) return false;
      let parsedMessage = {};
      try {
        parsedMessage = typeof antiword.message === "string" ? JSON.parse(antiword.message) : antiword.message;
      } catch {
        parsedMessage = { action: antiword.message, value: antiword.message };
      }
      return {
        action: parsedMessage?.action || antiword.message,
        value: parsedMessage?.value || antiword.message,
        status: antiword.status,
        jid: antiword.jid,
      };
    } else if (type === "antilink") {
      const { antilink } = data;
      if (!antilink) return false;
      let parsedMessage = {};
      try {
        parsedMessage = typeof antilink.message === "string" ? JSON.parse(antilink.message) : antilink.message;
      } catch {
        parsedMessage = { action: antilink.message, value: antilink.message };
      }
      return {
        action: parsedMessage?.action || antilink.message,
        value: parsedMessage?.value || antilink.message,
        status: antilink.status,
        jid: antilink.jid,
      };
    }
    return false;
  } catch (error) {
    console.error("Error transforming data:", error);
    return false;
  }
}

async function makeInDb(type, action, status) {
  const result = {
    action: action,
    value: action,
    status: status
  };
  return JSON.stringify(result);
}

module.exports = {
  database,
  setData,
  getData,
  removeData,
  removeCmd,
  transformData,
  makeInDb,
  scheduleDB,
  setSchedule,
  getSchedule,
  delSchedule
};
