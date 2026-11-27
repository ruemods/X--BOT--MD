const { Sparky, isPublic } = require('../lib');
const {
  setAutoMute,
  delAutoMute,
  getAutoMute,
  setAutounMute,
  delAutounMute,
  getAutounMute,
} = require('../lib/database/group_automation');
const {
  stickCmd,
  unstickCmd,
  getSticks,
} = require('../lib/database/stickcmd');

function tConvert(time) {
  const parts = String(time || "").trim().split(/\s+/);
  if (parts.length >= 2) {
    let hour = parseInt(parts[0], 10);
    const minute = parts[1].padStart(2, '0');
    const ampm = hour < 12 ? 'AM' : 'PM';
    hour = hour % 12 || 12;
    return `${hour}:${minute} ${ampm}`;
  }
  return time;
}

function getStickerSha(msgObj) {
  if (!msgObj) return null;
  const sticker = msgObj.stickerMessage;
  if (!sticker || !sticker.fileSha256) return null;
  return Buffer.from(sticker.fileSha256).toString('base64');
}

// 1. AUTOMUTE
Sparky(
  {
    name: "automute",
    fromMe: isPublic,
    desc: "Sets auto-mute schedule for the group (24hr format: HH MM)",
    category: "group",
  },
  async ({ m, client, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) {
      return await m.reply("_You must be an admin to use this command!_");
    }

    const match = (args || "").trim().toLowerCase();
    if (!match) {
      return await m.reply(
        `_*Wrong format!*_\n_\`${m.prefix}automute 22 00\` (For 10 PM)_\n_\`${m.prefix}automute 06 00\` (For 6 AM)_\n_\`${m.prefix}automute off\`_`
      );
    }

    if (match === "off") {
      await delAutoMute(m.jid);
      return await m.reply("_*Automute has been disabled in this group.*_");
    }

    if (match.includes("am") || match.includes("pm")) {
      return await m.reply("_Time must be in 24-hour HH MM format! (e.g. 22 00)_");
    }

    const mregex = /^([01]?[0-9]|2[0-3])\s+([0-5]?[0-9])$/;
    const timeMatch = match.match(mregex);
    if (!timeMatch) {
      return await m.reply(
        `_*Wrong format!*_\n_\`${m.prefix}automute 22 00\` (For 10 PM)_\n_\`${m.prefix}automute 06 00\` (For 6 AM)_`
      );
    }

    if (!m.botIsAdmin) return await m.reply("_I'm not an admin in this group!_");

    const formattedTime = `${timeMatch[1].padStart(2, '0')} ${timeMatch[2].padStart(2, '0')}`;
    await setAutoMute(m.jid, formattedTime);
    return await m.reply(`_*Group will auto mute daily at ${tConvert(formattedTime)}*_`);
  }
);

// 2. AUTOUNMUTE
Sparky(
  {
    name: "autounmute",
    fromMe: isPublic,
    desc: "Sets auto-unmute schedule for the group (24hr format: HH MM)",
    category: "group",
  },
  async ({ m, client, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) {
      return await m.reply("_You must be an admin to use this command!_");
    }

    const match = (args || "").trim().toLowerCase();
    if (!match) {
      return await m.reply(
        `_*Wrong format!*_\n_\`${m.prefix}autounmute 06 00\` (For 6 AM)_\n_\`${m.prefix}autounmute 22 00\` (For 10 PM)_\n_\`${m.prefix}autounmute off\`_`
      );
    }

    if (match === "off") {
      await delAutounMute(m.jid);
      return await m.reply("_*Auto unmute has been disabled in this group.*_");
    }

    if (match.includes("am") || match.includes("pm")) {
      return await m.reply("_Time must be in 24-hour HH MM format! (e.g. 06 00)_");
    }

    const mregex = /^([01]?[0-9]|2[0-3])\s+([0-5]?[0-9])$/;
    const timeMatch = match.match(mregex);
    if (!timeMatch) {
      return await m.reply(
        `_*Wrong format!*_\n_\`${m.prefix}autounmute 06 00\` (For 6 AM)_\n_\`${m.prefix}autounmute 22 00\` (For 10 PM)_`
      );
    }

    if (!m.botIsAdmin) return await m.reply("_I'm not an admin in this group!_");

    const formattedTime = `${timeMatch[1].padStart(2, '0')} ${timeMatch[2].padStart(2, '0')}`;
    await setAutounMute(m.jid, formattedTime);
    return await m.reply(`_*Group will auto open daily at ${tConvert(formattedTime)}*_`);
  }
);

// 3. GETMUTE
Sparky(
  {
    name: "getmute",
    fromMe: isPublic,
    desc: "Shows scheduled mutes and unmutes for the group",
    category: "group",
  },
  async ({ m, client }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) {
      return await m.reply("_You must be an admin to use this command!_");
    }

    const mutes = await getAutoMute(m.jid);
    const unmutes = await getAutounMute(m.jid);

    if ((!mutes || mutes.length === 0) && (!unmutes || unmutes.length === 0)) {
      return await m.reply("_No scheduled mutes or unmutes found for this group!_");
    }

    const groupMeta = await client.groupMetadata(m.jid).catch(() => ({ subject: "Current Group" }));
    let msg = `*Scheduled Mutes / Unmutes*\n\n*Group:* ${groupMeta.subject}\n`;
    if (mutes && mutes.length > 0) {
      msg += `*➥ Mute:* ${tConvert(mutes[0].time)}\n`;
    } else {
      msg += `*➥ Mute:* _Not set_\n`;
    }

    if (unmutes && unmutes.length > 0) {
      msg += `*➥ Unmute:* ${tConvert(unmutes[0].time)}\n`;
    } else {
      msg += `*➥ Unmute:* _Not set_\n`;
    }

    return await m.reply(msg.trim());
  }
);

// 4. STICKCMD
Sparky(
  {
    name: "stickcmd",
    fromMe: true,
    desc: "Binds a command to a sticker so sending the sticker runs the command",
    category: "utility",
  },
  async ({ m, args }) => {
    const cmdText = (args || "").trim();
    const quotedMsg = m.quoted?.message;
    const sha = getStickerSha(quotedMsg);

    if (!cmdText || !sha) {
      return await m.reply(`_Reply to a sticker with command_\n_Example: *${m.prefix}stickcmd kick*_`);
    }

    try {
      await stickCmd(sha, cmdText);
      return await m.reply(`_Sticked command "${cmdText}" to this sticker!_`);
    } catch (err) {
      console.error("stickCmd error:", err);
      return await m.reply("_Failed to bind command to sticker._");
    }
  }
);

// 5. UNSTICK
Sparky(
  {
    name: "unstick",
    fromMe: true,
    desc: "Deletes sticked command from sticker",
    category: "utility",
  },
  async ({ m, args }) => {
    const quotedMsg = m.quoted?.message;
    const sha = getStickerSha(quotedMsg);
    const match = (args || "").trim();

    if (sha) {
      const deleted = await unstickCmd(sha);
      if (deleted) return await m.reply("_Successfully removed sticker from commands!_");
      if (match) {
        const deleted2 = await unstickCmd(match);
        if (deleted2) return await m.reply(`_Removed "${match}" from sticked commands!_`);
      }
      return await m.reply("_No sticked command found for this sticker!_");
    } else if (match) {
      const deleted = await unstickCmd(match);
      if (deleted) return await m.reply(`_Successfully removed "${match}" from sticked commands!_`);
      return await m.reply("_No such sticked command found!_");
    }

    return await m.reply(`_Need command name or reply to a sticker!_\n_Example: *${m.prefix}unstick kick*_`);
  }
);

// 6. GETSTICK
Sparky(
  {
    name: "getstick",
    fromMe: true,
    desc: "Shows all sticked commands on stickers",
    category: "utility",
  },
  async ({ m }) => {
    const sticks = await getSticks();
    if (!sticks || sticks.length === 0) {
      return await m.reply("_No sticked commands found!_");
    }

    const list = sticks.map((s, i) => `${i + 1}. *${s.command}*`).join("\n");
    return await m.reply(`_*Stickified Commands:*_\n\n${list}`);
  }
);

