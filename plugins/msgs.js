const { Sparky } = require('../lib');
const { getChatActivity } = require('../lib/database/activity');

Sparky(
  {
    name: "inactive",
    fromMe: true,
    desc: "Shows or kicks inactive members in the group",
    category: "group",
  },
  async ({ m, client, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");

    const query = (args || "").trim().toLowerCase();
    const shouldKick = query.includes("kick");
    if (shouldKick && !m.botIsAdmin) {
      return await m.reply("_I must be an admin to kick members!_");
    }

    const groupMeta = await client.groupMetadata(m.jid);
    const participants = groupMeta.participants.map((p) => p.id);
    const botJid = (client.user?.id ? client.user.id.split(':')[0] : "") + "@s.whatsapp.net";
    const myLid = client.user?.lid || "";

    const candidates = participants.filter((p) => p !== botJid && p !== myLid);

    const activityRecords = await getChatActivity(m.jid);
    const activityMap = new Map();
    for (const rec of activityRecords) {
      activityMap.set(rec.sender, rec);
    }

    let inactive = [];
    let title = "";

    if (query.includes("day")) {
      const days = parseInt(query.replace(/^\D+/g, "")) || 30;
      title = `_*Members with no messages for ${days}+ days:*_\n\n`;
      const thresholdTime = Date.now() - days * 24 * 60 * 60 * 1000;

      for (const user of candidates) {
        const act = activityMap.get(user);
        if (!act || act.lastSeen <= thresholdTime) {
          inactive.push(user);
        }
      }
    } else if (query.includes("msg")) {
      const minMsgs = parseInt(query.replace(/^\D+/g, "")) || 1;
      title = `_*Members with fewer than ${minMsgs} messages:*_\n\n`;

      for (const user of candidates) {
        const act = activityMap.get(user);
        if (!act || act.total < minMsgs) {
          inactive.push(user);
        }
      }
    } else {
      title = `_*Members with 0 recorded messages:*_\n\n`;
      for (const user of candidates) {
        const act = activityMap.get(user);
        if (!act || act.total === 0) {
          inactive.push(user);
        }
      }
    }

    if (inactive.length === 0) {
      return await m.reply("_No inactive members found matching the criteria!_");
    }

    if (shouldKick) {
      const adminJids = new Set(
        groupMeta.participants.filter((p) => p.admin).map((p) => p.id)
      );
      const toKick = inactive.filter((u) => !adminJids.has(u));

      if (toKick.length === 0) {
        return await m.reply("_All inactive members found are group admins and cannot be kicked!_");
      }

      await client.sendMessage(m.jid, {
        text: `_*Kicking ${toKick.length} inactive members...*_`,
        mentions: toKick,
      }, { quoted: m });

      for (const user of toKick) {
        try {
          await client.groupParticipantsUpdate(m.jid, [user], "remove");
          await new Promise((r) => setTimeout(r, 1500));
        } catch (err) {
          console.error(`Failed to kick ${user}:`, err.message);
        }
      }
      return;
    }

    let result = title;
    const displayList = inactive.slice(0, 100);
    displayList.forEach((user, i) => {
      result += `${i + 1}. @${user.split("@")[0]}\n`;
    });
    if (inactive.length > 100) {
      result += `\n_...and ${inactive.length - 100} more members._`;
    }
    result += `\n\n*Total:* ${inactive.length} members\n_Tip: Add "kick" to remove them (e.g. ${m.prefix}inactive 30 days kick)_`;

    return await client.sendMessage(m.jid, {
      text: result.trim(),
      mentions: displayList,
    }, { quoted: m });
  }
);

