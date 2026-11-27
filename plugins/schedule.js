const { Sparky, setSchedule, getSchedule, delSchedule } = require('../lib');

function formatDateTime(dateTime) {
  const regex = /^(\d{1,2}:\d{2}\s?(?:AM|PM))\s+(\d{1,2})-(\d{1,2})-(\d{4})$/i;
  if (regex.test(dateTime)) {
    const match = dateTime.match(regex);
    const time = match[1].trim().toUpperCase();
    const day = match[2].padStart(2, '0');
    const month = match[3].padStart(2, '0');
    const year = match[4];
    return `${time}/${year}-${month}-${day}`;
  }
  return false;
}

function reformatDateTime(formattedStr) {
  if (formattedStr && formattedStr.includes('/')) {
    const [timePart, datePart] = formattedStr.split('/');
    const [year, month, day] = datePart.split('-');
    return `${timePart} ${day}-${month}-${year}`;
  }
  return formattedStr || "Invalid Date";
}

function parseJidFromText(text) {
  const matches = (text || "").match(/[0-9]+(-[0-9]+|)@(g.us|s.whatsapp.net)/g);
  return matches && matches.length ? matches[0] : null;
}

Sparky({
  name: "setschedule",
  fromMe: true,
  category: "schedule",
  desc: "Set a scheduled message to be sent at a specific time"
}, async ({ m, args }) => {
  if (!m.quoted) {
    return await m.reply("_Reply to the message you want to schedule!_\n\n*Format:*\n_.setschedule <jid>, <HH:MM AM/PM DD-MM-YYYY>_\n*Example:*\n_.setschedule 917012984396@s.whatsapp.net, 10:30 PM 19-11-2026_");
  }

  if (!args || !args.includes(',')) {
    return await m.reply("-> *Example:*\n_.setschedule <jid>, 10:30 PM 19-11-2026_\n_Or in current chat:_\n_.setschedule chat, 10:30 PM 19-11-2026_");
  }

  const [idPart, ...timeParts] = args.split(',');
  const timeStr = timeParts.join(',').trim();

  let targetJid;
  if (idPart.trim().toLowerCase() === 'chat') {
    targetJid = m.jid;
  } else {
    targetJid = parseJidFromText(idPart.trim()) || (idPart.trim().replace(/[^0-9]/g, '') + '@s.whatsapp.net');
  }

  const formattedDate = formatDateTime(timeStr);
  if (!formattedDate) {
    return await m.reply("_Invalid Date/Time format!_\n\n_*Correct Format:*_ \`_HH:MM AM/PM DD-MM-YYYY_\`\n_*Example:*_ \`_10:30 PM 19-11-2026_\`");
  }

  const content = m.quoted.message;
  const res = await setSchedule(targetJid, formattedDate, "true", content);

  if (res.success) {
    return await m.reply(`_Successfully scheduled message to be sent to ${targetJid} at ${timeStr}!_`);
  } else {
    return await m.reply(`_Failed to schedule: ${res.message}_`);
  }
});

Sparky({
  name: "schedule",
  fromMe: true,
  category: "schedule",
  desc: "Set a scheduled message (alias for setschedule)"
}, async ({ m, args }) => {
  if (!m.quoted) {
    return await m.reply("_Reply to the message you want to schedule!_\n\n_*Format:*_\n_.schedule <jid>, <HH:MM AM/PM DD-MM-YYYY>_\n_*Example:*_\n_.schedule 917012984396@s.whatsapp.net, 10:30 PM 19-11-2026_");
  }

  if (!args || !args.includes(',')) {
    return await m.reply("_*Example:*_\n_.schedule <jid>, 10:30 PM 19-11-2026_\n_Or in current chat:_\n_.schedule chat, 10:30 PM 19-11-2026_");
  }

  const [idPart, ...timeParts] = args.split(',');
  const timeStr = timeParts.join(',').trim();

  let targetJid;
  if (idPart.trim().toLowerCase() === 'chat') {
    targetJid = m.jid;
  } else {
    targetJid = parseJidFromText(idPart.trim()) || (idPart.trim().replace(/[^0-9]/g, '') + '@s.whatsapp.net');
  }

  const formattedDate = formatDateTime(timeStr);
  if (!formattedDate) {
    return await m.reply("_Invalid Date/Time format!_\n\n_*Correct Format:*_ \`_HH:MM AM/PM DD-MM-YYYY_\`\n_*Example:*_ \`_10:30 PM 19-11-2026_\`");
  }

  const content = m.quoted.message;
  const res = await setSchedule(targetJid, formattedDate, "true", content);

  if (res.success) {
    return await m.reply(`_Successfully scheduled message to be sent to ${targetJid} at ${timeStr}!_`);
  } else {
    return await m.reply(`_Failed to schedule: ${res.message}_`);
  }
});

Sparky({
  name: "getschedule",
  fromMe: true,
  category: "schedule",
  desc: "List all scheduled messages"
}, async ({ m }) => {
  const { data } = await getSchedule();
  if (!data || data.length === 0) {
    return await m.reply("_No active scheduled messages found._");
  }

  const list = data.map((item, index) => {
    const dateFormatted = reformatDateTime(item.date);
    const contentType = item.content ? Object.keys(item.content)[0] || 'text' : 'unknown';
    return `• _*${index + 1}.*_\n• _*JID:* ${item.jid}_\n• _*Time:* ${dateFormatted}_\n• _*Type:* ${contentType}_`;
  }).join("\n\n");

  return await m.reply(`_*SCHEDULED MESSAGES*_\n\n${list}`);
});

Sparky({
  name: "deleteschedule",
  fromMe: true,
  category: "schedule",
  desc: "Delete a scheduled message"
}, async ({ m, args }) => {
  if (!args || !args.includes(',')) {
    return await m.reply("-> *Example:*\n_.deleteschedule <jid>, 10:30 PM 19-11-2026_\n_Or:_\n_.deleteschedule chat, 10:30 PM 19-11-2026_");
  }

  const [idPart, ...timeParts] = args.split(',');
  const timeStr = timeParts.join(',').trim();

  let targetJid;
  if (idPart.trim().toLowerCase() === 'chat') {
    targetJid = m.jid;
  } else {
    targetJid = parseJidFromText(idPart.trim()) || (idPart.trim().replace(/[^0-9]/g, '') + '@s.whatsapp.net');
  }

  const formattedDate = formatDateTime(timeStr);
  if (!formattedDate) {
    return await m.reply("_Invalid Date/Time format!_\n\n_*Format:*_ \`_HH:MM AM/PM DD-MM-YYYY_\`\n_*Example:*_ \`_10:30 PM 19-11-2026_\`");
  }

  const result = await delSchedule(targetJid, formattedDate);
  if (!result.status) {
    return await m.reply("_Schedule not found._");
  }
  return await m.reply("_Schedule successfully deleted._");
});

Sparky({
  name: "delschedule",
  fromMe: true,
  category: "schedule",
  desc: "Delete a scheduled message (alias for deleteschedule)"
}, async ({ m, args }) => {
  if (!args || !args.includes(',')) {
    return await m.reply("_*Example:*_\n_.delschedule <jid>, 10:30 PM 19-11-2026_\n_Or:_\n_.delschedule chat, 10:30 PM 19-11-2026_");
  }

  const [idPart, ...timeParts] = args.split(',');
  const timeStr = timeParts.join(',').trim();

  let targetJid;
  if (idPart.trim().toLowerCase() === 'chat') {
    targetJid = m.jid;
  } else {
    targetJid = parseJidFromText(idPart.trim()) || (idPart.trim().replace(/[^0-9]/g, '') + '@s.whatsapp.net');
  }

  const formattedDate = formatDateTime(timeStr);
  if (!formattedDate) {
    return await m.reply("_Invalid Date/Time format!_\n\n_*Format:*_ \`_HH:MM AM/PM DD-MM-YYYY_\`\n_*Example:*_ \`_10:30 PM 19-11-2026_\`");
  }

  const result = await delSchedule(targetJid, formattedDate);
  if (!result.status) {
    return await m.reply("_Schedule not found._");
  }
  return await m.reply("_Schedule successfully deleted._");
});

