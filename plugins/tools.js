const { Sparky, isPublic, setData, getData, database, removeData, removeCmd, getSha256String, sendAlive, sendMention, getActiveMentionData, getBotId } = require('../lib');
const config = require('../config');

// 1. MENTION COMMAND
Sparky({
  name: "mention",
  fromMe: true,
  category: "tools",
  desc: "Configure auto-reply when you are mentioned in groups"
}, async ({ m, client, args }) => {
  const botUserId = client?.user?.id ? client.user.id.split(':')[0] + '@s.whatsapp.net' : getBotId();
  const primaryId = getBotId();
  const mention = await getActiveMentionData(client);
  const match = (args || "").trim();

  if (match.toLowerCase() === 'get') {
    if (!mention || !mention.message) return await m.reply('_*Mention not set yet*_');
    return await m.reply(`_*Current Mention Configuration:*_\n\n${mention.message}\n\n_*Status:*_ _${mention.status}_`);
  } else if (match.toLowerCase() === 'test') {
    if (!mention || !mention.message) return await m.reply('_*Mention not set yet*_');
    return await sendMention(m, client, mention.message);
  } else if (match.toLowerCase() === 'on') {
    const msg = mention && mention.message ? mention.message : 'Hey, I am currently away! Leave a message.';
    await setData(botUserId, msg, "true", "mention");
    if (primaryId && primaryId !== botUserId) {
      await setData(primaryId, msg, "true", "mention");
    }
    return await m.reply('_Mention auto-reply activated!_');
  } else if (match.toLowerCase() === 'off') {
    const msg = mention && mention.message ? mention.message : '';
    await setData(botUserId, msg, "false", "mention");
    if (primaryId && primaryId !== botUserId) {
      await setData(primaryId, msg, "false", "mention");
    }
    return await m.reply('_Mention auto-reply deactivated._');
  } else if (match) {
    const isUpdated1 = await setData(botUserId, match, "true", "mention");
    if (primaryId && primaryId !== botUserId) {
      await setData(primaryId, match, "true", "mention");
    }
    return await m.reply(isUpdated1 ? '_Mention auto-reply updated and activated!_\n_Send .mention test to preview it._' : '_Error updating mention_');
  }

  return await m.reply("_*mention on/off*_\n_*mention get*_\n_*mention test*_\n_*mention* <custom text/media format>_");
});

// 2. ALIVE COMMAND
Sparky({
  name: "alive",
  fromMe: isPublic,
  category: "tools",
  desc: "Check if the bot is active and online"
}, async ({ m, client, args }) => {
  const botUserId = client.user.id.split(':')[0] + '@s.whatsapp.net';
  const match = (args || "").trim();
  const { alive } = (await getData(botUserId)) || {};
  const data = alive ? alive.message : (config.ALIVE_DATA || config.ALIVE || "");

  if (m.sudo && match.toLowerCase() === 'get') {
    return await m.reply(data ? `*Current Alive Template:*\n\n${data}` : '_*Alive template not set yet*_');
  }

  if (m.sudo && match && match.toLowerCase() !== 'get') {
    const isUpdated = await setData(botUserId, match, "true", "alive");
    return await m.reply(isUpdated ? '_Alive Message Updated_\n_Send .alive to preview your new alive message._' : '_Error in updating_');
  }

  return await sendAlive(m, client, data);
});

// 3. TIME COMMAND
Sparky({
  name: "time",
  fromMe: isPublic,
  category: "tools",
  desc: "Get current date and time of any location/city"
}, async ({ m, args }) => {
  if (!args) {
    return await m.reply("*Please specify a city or country!*\n_Example: .time London, .time Tokyo, .time New York, .time India_");
  }

  const query = args.trim();
  try {
    await m.react('⏳');
    // Try fetching from WorldTimeAPI or geocoding
    const fetch = require('node-fetch');
    let response = await fetch(`https://api.api-ninjas.com/v1/worldtime?city=${encodeURIComponent(query)}`, {
      headers: { 'X-Api-Key': 'ANON' }
    }).catch(() => null);

    let timeData = null;
    if (response && response.ok) {
      timeData = await response.json();
    }

    // Fallback: search timezone name from query
    let timeZone = "UTC";
    const commonZones = {
      'india': 'Asia/Kolkata', 'delhi': 'Asia/Kolkata', 'mumbai': 'Asia/Kolkata',
      'london': 'Europe/London', 'uk': 'Europe/London',
      'new york': 'America/New_York', 'nyc': 'America/New_York',
      'tokyo': 'Asia/Tokyo', 'japan': 'Asia/Tokyo',
      'paris': 'Europe/Paris', 'france': 'Europe/Paris',
      'berlin': 'Europe/Berlin', 'germany': 'Europe/Berlin',
      'dubai': 'Asia/Dubai', 'uae': 'Asia/Dubai',
      'singapore': 'Asia/Singapore',
      'sydney': 'Australia/Sydney', 'australia': 'Australia/Sydney',
      'toronto': 'America/Toronto', 'canada': 'America/Toronto',
      'brazil': 'America/Sao_Paulo', 'sao paulo': 'America/Sao_Paulo',
      'los angeles': 'America/Los_Angeles', 'california': 'America/Los_Angeles'
    };

    const qLower = query.toLowerCase();
    for (const [key, zone] of Object.entries(commonZones)) {
      if (qLower.includes(key)) {
        timeZone = zone;
        break;
      }
    }

    const now = new Date();
    const time12 = now.toLocaleTimeString('en-US', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
    const time24 = now.toLocaleTimeString('en-US', { timeZone, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const dateFormatted = now.toLocaleDateString('en-US', { timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    const msg = `_*CURRENT TIME*_\n\n` +
      `• _*Location:* ${query.toUpperCase()}_\n` +
      `• _*12-Hour:* ${time12}_\n` +
      `• _*24-Hour:* ${time24}_\n` +
      `• _*Date:* ${dateFormatted}_\n` +
      `• _*Timezone:* ${timeZone}_`;

    await m.react('✅');
    return await m.reply(msg);
  } catch (err) {
    console.error("Time command error:", err);
    await m.react('❌');
    return await m.reply(`_Could not determine time for ${query}._`);
  }
});

// 4. QUOTED / QUARTERED COMMAND
async function forwardQuotedHandler({ m }) {
  if (!m.quoted) return await m.reply("_Reply to any message to extract its quoted content!_");
  try {
    await m.react('⏳');
    await m.forwardMessage(m.jid, m.quoted.message, { quoted: m });
    return await m.react('✅');
  } catch (err) {
    console.error("Quoted command error:", err);
    await m.react('❌');
    return await m.reply("_Failed to forward quoted message._");
  }
}

Sparky({
  name: "quoted",
  fromMe: true,
  category: "tools",
  desc: "Get and forward quoted message"
}, forwardQuotedHandler);

Sparky({
  name: "quartered",
  fromMe: true,
  category: "tools",
  desc: "Get and forward quoted message (alias for quoted)"
}, forwardQuotedHandler);

// 5. SETCMD COMMAND
Sparky({
  name: "setcmd",
  fromMe: true,
  category: "tools",
  desc: "Set a sticker or media as a command trigger"
}, async ({ m, args }) => {
  const mediaObj = m.quoted?.message?.stickerMessage || m.quoted?.message?.imageMessage || m.quoted?.message?.audioMessage || m.quoted?.message?.videoMessage;
  if (!m.quoted || !mediaObj || !mediaObj.fileSha256) {
    return await m.reply("_Reply to a sticker, image, video, or audio message!_\n_Example: .setcmd ping_");
  }

  const cmdName = (args || "").trim().toLowerCase();
  if (!cmdName) {
    return await m.reply("_Provide the command name to trigger!_\n_Example: .setcmd ping_");
  }

  const hash = getSha256String(mediaObj.fileSha256);
  if (!hash) return await m.reply("_Failed to get media hash._");
  const res = await setData(hash, cmdName, "true", "setCmd");
  if (!res) return await m.reply("_Failed to set command._");
  return await m.reply(`_Command *${cmdName}* successfully bound to this media!_`);
});

// 6. DELCMD COMMAND
Sparky({
  name: "delcmd",
  fromMe: true,
  category: "tools",
  desc: "Delete a custom media command trigger"
}, async ({ m, args }) => {
  const cmdName = (args || "").trim().toLowerCase();
  if (cmdName) {
    const success = await removeCmd(cmdName);
    if (!success) return await m.reply("_Failed to delete command._");
    return await m.reply(`_Command *${cmdName}* removed successfully!_`);
  }

  const mediaObj = m.quoted?.message?.stickerMessage || m.quoted?.message?.imageMessage || m.quoted?.message?.audioMessage;
  if (m.quoted && mediaObj?.fileSha256) {
    const hash = getSha256String(mediaObj.fileSha256);
    if (!hash) return await m.reply("_Failed to get media hash._");
    const success = await removeData(hash, "setCmd");
    if (!success) return await m.reply("_Command trigger not found for this media._");
    return await m.reply("_Media command trigger deleted successfully!_");
  }

  return await m.reply("_Provide command name or reply to media to delete!_\n_Example: .delcmd ping_");
});

// 7. LISTCMD COMMAND
Sparky({
  name: "listcmd",
  fromMe: true,
  category: "tools",
  desc: "List all custom media commands"
}, async ({ m }) => {
  const results = await database.findAll({ where: { name: "setCmd" } });
  if (!results || results.length === 0) {
    return await m.reply("_No custom media commands configured._");
  }

  const list = results.map((entry, index) => `• _*${index + 1}.* ${entry.dataValues.message}_`).join('\n');
  return await m.reply(`_*CUSTOM MEDIA COMMANDS*_\n\n${list}`);
});

// 8. AUTOREACTION COMMAND
Sparky({
  name: "autoreaction",
  fromMe: true,
  category: "tools",
  desc: "Toggle auto emoji reactions for incoming messages"
}, async ({ m, client, args }) => {
  const botUserId = client.user.id.split(':')[0] + '@s.whatsapp.net';
  const match = (args || "").trim().toLowerCase();

  if (match === 'on') {
    await setData(botUserId, "active", "true", "autoreaction");
    return await m.reply("_*Auto-reaction enabled!*_");
  } else if (match === 'off') {
    await setData(botUserId, "inactive", "false", "autoreaction");
    return await m.reply("_*Auto-reaction disabled!*_");
  }

  return await m.reply("_*autoreaction on/off*_");
});

