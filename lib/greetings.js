const os = require('os');
const config = require('../config');
const { extractMediaUrls } = require('./alive');

async function sendGreeting(event, client, templateText) {
  try {
    let groupMetadata;
    try {
      groupMetadata = await client.groupMetadata(event.id);
    } catch {
      groupMetadata = { id: event.id, subject: "Group", desc: "", participants: [] };
    }

    const { id, subject, desc, participants } = groupMetadata;
    const admins = participants.filter((v) => v.admin !== null).length;
    const size = participants.length;
    const participant = event.participants[0] || "";
    const participantNum = participant.replace(/[^0-9]/g, '');

    let text = templateText;
    let msg = { contextInfo: {} };

    // Extract hashtags like #title: ...# #thumb: ...#
    const extractions = text.match(/#(.*?)#/g);
    if (extractions) {
      text = text.replace(/#(.*?)#/g, '');
      msg.contextInfo.externalAdReply = {
        containsAutoReply: true,
        mediaType: 1,
        previewType: "PHOTO",
      };
      extractions.forEach((m) => {
        const item = m.slice(1, -1).trim();
        if (/adattribution/gi.test(item)) msg.contextInfo.externalAdReply.showAdAttribution = true;
        if (/adreply/gi.test(item)) msg.contextInfo.externalAdReply.showAdAttribution = true;
        if (/largerthumbnail/gi.test(item) || /largethumb/gi.test(item)) msg.contextInfo.externalAdReply.renderLargerThumbnail = true;
        if (/^title/gi.test(item)) msg.contextInfo.externalAdReply.title = item.replace(/^title\s*:?/gi, '').trim();
        if (/^body/gi.test(item)) msg.contextInfo.externalAdReply.body = item.replace(/^body\s*:?/gi, '').trim();
        if (/^thumb(nail)?/gi.test(item)) msg.contextInfo.externalAdReply.thumbnailUrl = item.replace(/^thumb(nail)?\s*:?/gi, '').trim();
        if (/^sourceurl/gi.test(item)) msg.contextInfo.externalAdReply.sourceUrl = item.replace(/^sourceurl\s*:?/gi, '').trim();
        if (/^mediaurl/gi.test(item)) msg.contextInfo.externalAdReply.mediaUrl = item.replace(/^mediaurl\s*:?/gi, '').trim();
      });
    }

    const mediaUrls = extractMediaUrls(text);
    const mediaUrl = mediaUrls[0];

    const date = new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    if (text.includes('&mention')) {
      msg.contextInfo.mentionedJid = event.participants;
    }

    text = text
      .replace(/&version/gi, config.VERSION || "1.0.0")
      .replace(/&jid/gi, id)
      .replace(/&gname/gi, subject || "")
      .replace(/&mode/gi, config.WORK_TYPE || "public")
      .replace(/&desc/gi, desc || "")
      .replace(/&size/gi, String(size))
      .replace(/&admins/gi, String(admins))
      .replace(/&platform/gi, os.platform())
      .replace(/&mention/gi, `@${participantNum}`)
      .replace(/&date/gi, date);

    if (text.includes('&gif')) {
      msg.gifPlayback = true;
      text = text.replace(/&gif/g, '');
    }

    if (mediaUrl && typeof mediaUrl === 'string' && mediaUrl.endsWith('.mp4')) {
      msg.video = { url: mediaUrl };
      msg.caption = text.replace(mediaUrl, '').trim();
    } else if (mediaUrl) {
      msg.image = { url: mediaUrl };
      msg.caption = text.replace(mediaUrl, '').trim();
    } else if (text.includes('&pp') && !text.includes('&gpp')) {
      text = text.replace(/&pp/g, '');
      try {
        const ppUrl = await client.profilePictureUrl(participant, 'image');
        msg.image = { url: ppUrl };
      } catch {
        msg.image = { url: "https://i.ibb.co/sFjZh7S/6883ac4d6a92.jpg" };
      }
      msg.caption = text.trim();
    } else if (text.includes('&gpp')) {
      text = text.replace(/&gpp/g, '');
      try {
        const gppUrl = await client.profilePictureUrl(event.id, 'image');
        msg.image = { url: gppUrl };
      } catch {
        msg.image = { url: "https://i.ibb.co/sFjZh7S/6883ac4d6a92.jpg" };
      }
      msg.caption = text.trim();
    } else {
      msg.text = text.trim();
    }

    return await client.sendMessage(event.id, msg);
  } catch (error) {
    console.error("Error sending greeting:", error);
  }
}

const Greetings = async (event, client, { welcome, exit }) => {
  if (!exit && !welcome) return;
  try {
    if (event.action === 'add') {
      if (!welcome || welcome.status === 'false') return;
      const data = welcome.message || config.WELCOME_MSG || "Welcome to @gname, &mention!";
      return await sendGreeting(event, client, data);
    } else if (event.action === 'remove') {
      if (!exit || exit.status === 'false') return;
      const data = exit.message || config.GOODBYE_MSG || "Goodbye &mention from @gname!";
      return await sendGreeting(event, client, data);
    }
  } catch (err) {
    console.error("Greetings error:", err);
  }
};

module.exports = { Greetings, sendGreeting };

