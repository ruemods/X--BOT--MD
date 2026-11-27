const cron = require('node-cron');
const { getSchedule, delSchedule } = require('./database');
const { getAutoMute, getAutounMute } = require('./database/group_automation');
const config = require('../config');

const executedMuteMinutes = new Set();
const executedUnmuteMinutes = new Set();

async function checkAutoMuteUnmute(client) {
  try {
    const timeZone = config.TIMEZONE || 'Asia/Kolkata';
    const now = new Date();
    const timeFormatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts = timeFormatter.formatToParts(now);
    const hour = parts.find(p => p.type === 'hour')?.value || '00';
    const minute = parts.find(p => p.type === 'minute')?.value || '00';
    const curTime = `${hour} ${minute}`;
    const dateKey = `${now.toISOString().slice(0, 10)}_${curTime}`;

    // 1. Check auto mute
    const mutes = await getAutoMute();
    for (const m of mutes) {
      if (m.time === curTime && !executedMuteMinutes.has(`${dateKey}_${m.chat}_mute`)) {
        executedMuteMinutes.add(`${dateKey}_${m.chat}_mute`);
        try {
          await client.groupSettingUpdate(m.chat, "announcement");
          await client.sendMessage(m.chat, {
            text: config.AUTOMUTE_MSG || "*_Group has been muted automatically by schedule!_*"
          });
        } catch (err) {
          console.error(`AutoMute error in ${m.chat}:`, err.message);
        }
      }
    }

    // 2. Check auto unmute
    const unmutes = await getAutounMute();
    for (const u of unmutes) {
      if (u.time === curTime && !executedUnmuteMinutes.has(`${dateKey}_${u.chat}_unmute`)) {
        executedUnmuteMinutes.add(`${dateKey}_${u.chat}_unmute`);
        try {
          await client.groupSettingUpdate(u.chat, "not_announcement");
          await client.sendMessage(u.chat, {
            text: config.AUTOUNMUTE_MSG || "*_Group has been unmuted automatically by schedule!_*"
          });
        } catch (err) {
          console.error(`AutoUnmute error in ${u.chat}:`, err.message);
        }
      }
    }

    if (executedMuteMinutes.size > 500) executedMuteMinutes.clear();
    if (executedUnmuteMinutes.size > 500) executedUnmuteMinutes.clear();
  } catch (err) {
    console.error("AutoMute/Unmute check error:", err);
  }
}

function parseScheduleDate(dateStr) {
  try {
    // Format is either "HH:MM AM/YYYY-MM-DD" or "HH:MM PM/YYYY-MM-DD"
    // or standard ISO / date string
    if (dateStr.includes('/')) {
      const [timePart, datePart] = dateStr.split('/');
      const [rawTime, modifier] = timePart.trim().split(/\s+/);
      const [rawHour, rawMinute] = rawTime.split(':').map(Number);
      let hour = rawHour;
      if (modifier && modifier.toUpperCase() === 'PM' && hour < 12) hour += 12;
      if (modifier && modifier.toUpperCase() === 'AM' && hour === 12) hour = 0;

      const [year, month, day] = datePart.trim().split('-').map(Number);
      return new Date(year, month - 1, day, hour, rawMinute || 0, 0);
    }
    return new Date(dateStr);
  } catch {
    return null;
  }
}

let scheduledCron = null;

async function checkAndExecuteSchedules(client) {
  try {
    const { data: schedules } = await getSchedule();
    if (!schedules || schedules.length === 0) return;

    const now = new Date();

    for (const entry of schedules) {
      const scheduledDate = parseScheduleDate(entry.date);
      if (!scheduledDate || isNaN(scheduledDate.getTime())) continue;

      if (scheduledDate.getTime() <= now.getTime()) {
        try {
          const targetJid = entry.jid;
          const content = entry.content;

          if (content) {
            // If content is an object with message structure
            if (content.conversation || content.extendedTextMessage || content.imageMessage || content.videoMessage || content.audioMessage) {
              await client.sendMessage(targetJid, { forward: { key: { remoteJid: targetJid }, message: content } });
            } else if (typeof content === 'string') {
              await client.sendMessage(targetJid, { text: content });
            } else {
              await client.sendMessage(targetJid, content);
            }
          }
        } catch (err) {
          console.error(`Failed to send scheduled message to ${entry.jid}:`, err);
        }

        // Remove the delivered schedule
        await delSchedule(entry.jid, entry.date);
      }
    }
  } catch (error) {
    console.error("Error in schedule checker:", error);
  }
}

function initScheduler(client) {
  if (scheduledCron) {
    scheduledCron.stop();
  }

  // Check every minute
  scheduledCron = cron.schedule('* * * * *', async () => {
    await checkAndExecuteSchedules(client);
    await checkAutoMuteUnmute(client);
  });

  // Run once immediately on start
  checkAndExecuteSchedules(client).catch(() => {});
  checkAutoMuteUnmute(client).catch(() => {});
}

module.exports = { initScheduler, parseScheduleDate, checkAndExecuteSchedules, checkAutoMuteUnmute };

