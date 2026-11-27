const fs = require('fs');
const path = require('path');
const config = require('../../config');

let currentBotInfo = {
  jid: null,
  lid: null,
  number: null
};

/**
 * Normalizes a WhatsApp JID or LID
 * Strips multi-device companion suffix (e.g. ":22@s.whatsapp.net" -> "@s.whatsapp.net")
 */
function cleanId(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const stripped = raw.replace(/:.*@/, '@').trim();
  if (stripped.endsWith('@lid')) return stripped;
  if (stripped.endsWith('@s.whatsapp.net')) return stripped;
  const digits = stripped.replace(/[^0-9]/g, '');
  return digits ? `${digits}@s.whatsapp.net` : null;
}

/**
 * Update the active bot identity (called when session credentials or client connects)
 */
function setBotId(info) {
  if (!info) return;

  if (typeof info === 'string') {
    const cleaned = cleanId(info);
    if (!cleaned) return;
    if (cleaned.endsWith('@lid')) {
      currentBotInfo.lid = cleaned;
    } else {
      currentBotInfo.jid = cleaned;
      currentBotInfo.number = cleaned.split('@')[0].replace(/[^0-9]/g, '');
    }
  } else if (typeof info === 'object') {
    if (info.id || info.jid) {
      const cleaned = cleanId(info.id || info.jid);
      if (cleaned) {
        currentBotInfo.jid = cleaned;
        currentBotInfo.number = cleaned.split('@')[0].replace(/[^0-9]/g, '');
      }
    }
    if (info.lid) {
      const cleanedLid = cleanId(info.lid);
      if (cleanedLid) {
        currentBotInfo.lid = cleanedLid;
      }
    }
  }
}

/**
 * Returns the primary permanent bot identifier (JID: <phone_number>@s.whatsapp.net)
 * Never relies on SESSION_ID.
 */
function getBotId() {
  if (currentBotInfo.jid) return currentBotInfo.jid;

  // 1. Try reading directly from ./lib/session/creds.json
  try {
    const credsPath = path.join(__dirname, '../session/creds.json');
    if (fs.existsSync(credsPath)) {
      const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
      if (creds?.me) {
        setBotId({
          id: creds.me.id,
          lid: creds.me.lid
        });
        if (currentBotInfo.jid) return currentBotInfo.jid;
      }
    }
  } catch (e) {}

  // 2. Fallback to SUDO phone number from config
  if (config.SUDO && typeof config.SUDO === 'string') {
    const sudoNum = config.SUDO.split(',')[0].trim().replace(/[^0-9]/g, '');
    if (sudoNum) {
      currentBotInfo.jid = `${sudoNum}@s.whatsapp.net`;
      currentBotInfo.number = sudoNum;
      return currentBotInfo.jid;
    }
  }

  // 3. Fallback to global owner
  if (Array.isArray(global.owner) && global.owner[0]) {
    const num = String(global.owner[0]).replace(/[^0-9]/g, '');
    if (num) {
      currentBotInfo.jid = `${num}@s.whatsapp.net`;
      currentBotInfo.number = num;
      return currentBotInfo.jid;
    }
  }

  return 'master_bot@s.whatsapp.net';
}

/**
 * Returns the LID (Linked Identity) if available
 */
function getBotLid() {
  getBotId(); // Ensure credentials have been checked
  return currentBotInfo.lid || null;
}

/**
 * Returns an array of valid IDs for this bot (JID, phone number, and LID)
 * Used in queries so data saved by either JID or LID is seamlessly retrieved.
 */
function getBotIds() {
  getBotId();
  const ids = new Set();
  if (currentBotInfo.jid) ids.add(currentBotInfo.jid);
  if (currentBotInfo.number) ids.add(currentBotInfo.number);
  if (currentBotInfo.lid) ids.add(currentBotInfo.lid);
  return Array.from(ids);
}

/**
 * Automatically migrates any legacy records that were saved with old session IDs
 * to the permanent WhatsApp JID.
 */
async function migrateLegacyBotData(mongooseInstance) {
  try {
    const primaryId = getBotId();
    if (!primaryId || primaryId === 'master_bot@s.whatsapp.net') return;

    const db = mongooseInstance?.connection?.db;
    if (!db) return;

    const collections = ['plugins', 'personals', 'warns', 'schedules', 'contacts'];
    for (const colName of collections) {
      try {
        const col = db.collection(colName);
        // Find documents whose botId does not look like a JID or LID (i.e. old hex session IDs)
        const legacyDocs = await col.find({ botId: { $not: /@/ } }).toArray();
        for (const doc of legacyDocs) {
          try {
            await col.updateOne({ _id: doc._id }, { $set: { botId: primaryId } });
          } catch (dupErr) {
            // If updating creates a duplicate key against unique index, remove old stale copy
            await col.deleteOne({ _id: doc._id });
          }
        }
      } catch (err) {}
    }
  } catch (err) {
    console.error('Error in migrateLegacyBotData:', err.message);
  }
}

module.exports = {
  getBotId,
  getBotLid,
  getBotIds,
  setBotId,
  migrateLegacyBotData
};
