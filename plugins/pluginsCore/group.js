const { warnDB } = require("../../lib/database/warn");

async function getGroupTarget(m, args, client) {
  let target = null;
  if (m.quoted?.sender) {
    target = m.quoted.sender;
  } else if (Array.isArray(m.mentions) && m.mentions.length > 0) {
    target = m.mentions[0];
  } else if (typeof args === "string" && args.trim()) {
    const match = args.match(/[0-9]{5,16}|[0-9]+/);
    if (match) target = `${match[0]}@s.whatsapp.net`;
  }
  if (!target) return null;

  const cleanTarget = String(target).replace(/:.*@/, "@").trim();
  const targetNum = cleanTarget.split("@")[0].replace(/[^0-9]/g, "");

  try {
    const metadata = await client.groupMetadata(m.jid);
    const participants = metadata?.participants || [];
    const participant = participants.find((p) => {
      const pId = p.id?.replace(/:.*@/, "@");
      const pPn = p.phoneNumber?.replace(/:.*@/, "@");
      const pLid = p.lid?.replace(/:.*@/, "@");
      const pNum = pId?.split("@")[0].replace(/[^0-9]/g, "");
      return (
        pId === cleanTarget ||
        pPn === cleanTarget ||
        pLid === cleanTarget ||
        (targetNum && pNum === targetNum)
      );
    });
    return {
      targetJid: participant?.id || cleanTarget,
      displayJid: cleanTarget,
      displayNum: targetNum || cleanTarget.split("@")[0],
      participant: participant || null,
      isAdmin: participant?.admin === "admin" || participant?.admin === "superadmin",
      isSuperAdmin: participant?.admin === "superadmin",
    };
  } catch {
    return {
      targetJid: cleanTarget,
      displayJid: cleanTarget,
      displayNum: targetNum || cleanTarget.split("@")[0],
      participant: null,
      isAdmin: false,
      isSuperAdmin: false,
    };
  }
}

async function getWarnRecord(chatJid, userJid) {
  const key = userJid + chatJid;
  const [record] = await warnDB.findOrCreate({
    where: { jid: key },
    defaults: { jid: key, warnCount: 0 },
  });
  return record;
}

async function addWarn(chatJid, userJid) {
  const record = await getWarnRecord(chatJid, userJid);
  const newCount = (record.warnCount || 0) + 1;
  await record.update({ warnCount: newCount });
  return newCount;
}

async function resetWarn(chatJid, userJid) {
  const key = userJid + chatJid;
  const record = await warnDB.findOne({ where: { jid: key } });
  if (record) {
    await record.destroy();
    return true;
  }
  return false;
}

async function getWarnCount(chatJid, userJid) {
  const key = userJid + chatJid;
  const record = await warnDB.findOne({ where: { jid: key } });
  return record?.warnCount || 0;
}

module.exports = {
  getGroupTarget,
  getWarnRecord,
  addWarn,
  resetWarn,
  getWarnCount,
};
