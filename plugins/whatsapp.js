const {
    Sparky
} = require("../lib");

// ==================== CHAT ACTIONS ====================

Sparky({
    name: "clear",
    fromMe: true,
    category: "whatsapp",
    desc: "Clears all messages in the current chat"
}, async ({ m, client }) => {
    try {
        await client.chatModify({
            delete: true,
            lastMessages: [{ key: m.key, messageTimestamp: m.messageTimestamp }]
        }, m.jid);
        return await m.reply("_Chat Cleared.._");
    } catch (e) {
        console.error("Clear error:", e);
        return await m.reply("_Failed to clear chat: " + e.message + "_");
    }
});

Sparky({
    name: "archive",
    fromMe: true,
    category: "whatsapp",
    desc: "Archive the current chat"
}, async ({ m, client }) => {
    try {
        const lastMsg = {
            message: m.message,
            key: m.key,
            messageTimestamp: m.messageTimestamp
        };
        await client.chatModify({
            archive: true,
            lastMessages: [lastMsg]
        }, m.jid);
        return await m.reply("_Chat Archived.._");
    } catch (e) {
        console.error("Archive error:", e);
        return await m.reply("_Failed to archive chat: " + e.message + "_");
    }
});

Sparky({
    name: "unarchive",
    fromMe: true,
    category: "whatsapp",
    desc: "Unarchive the current chat"
}, async ({ m, client }) => {
    try {
        const lastMsg = {
            message: m.message,
            key: m.key,
            messageTimestamp: m.messageTimestamp
        };
        await client.chatModify({
            archive: false,
            lastMessages: [lastMsg]
        }, m.jid);
        return await m.reply("_Chat Unarchived.._");
    } catch (e) {
        console.error("Unarchive error:", e);
        return await m.reply("_Failed to unarchive chat: " + e.message + "_");
    }
});

Sparky({
    name: "chatpin",
    fromMe: true,
    category: "whatsapp",
    alias: ["pinchat"],
    desc: "Pin current chat to top of chat list"
}, async ({ m, client }) => {
    try {
        await client.chatModify({
            pin: true
        }, m.jid);
        return await m.reply("_Chat Pinned.._");
    } catch (e) {
        console.error("Chatpin error:", e);
        return await m.reply("_Failed to pin chat: " + e.message + "_");
    }
});

Sparky({
    name: "unpin",
    fromMe: true,
    category: "whatsapp",
    alias: ["chatunpin", "unpinchat"],
    desc: "Unpin current chat from top of chat list"
}, async ({ m, client }) => {
    try {
        await client.chatModify({
            pin: false
        }, m.jid);
        return await m.reply("_Chat Unpinned.._");
    } catch (e) {
        console.error("Unpin error:", e);
        return await m.reply("_Failed to unpin chat: " + e.message + "_");
    }
});

Sparky({
    name: "msgpin",
    fromMe: true,
    category: "whatsapp",
    alias: ["pinmsg"],
    desc: "Pin or unpin a specific message in the chat (options: 24, 7, 30, or 0 to unpin)"
}, async ({ m, client, args }) => {
    try {
        if (!m.quoted) {
            return await m.reply(
                "_Reply to a message to pin it!_\n\n" +
                "*Duration options:*\n" +
                "• `.msgpin 24` (pin for 24 hours)\n" +
                "• `.msgpin 7` (pin for 7 days)\n" +
                "• `.msgpin 30` (pin for 30 days)\n" +
                "• `.msgpin 0` (unpin message)"
            );
        }

        const choice = (args || "24").trim();
        const durationMap = {
            "24": 86400,
            "1": 86400,
            "7": 604800,
            "30": 2592000
        };

        const isUnpin = choice === "0" || choice.toLowerCase() === "unpin";
        const time = durationMap[choice] || 86400;

        await client.sendMessage(m.jid, {
            pin: m.quoted.key,
            type: isUnpin ? 2 : 1,
            time: isUnpin ? 0 : time
        });

        if (isUnpin) {
            return await m.reply("_Message unpinned successfully!_");
        } else {
            const label = choice === "7" ? "7 days" : choice === "30" ? "30 days" : "24 hours";
            return await m.reply(`_Message pinned for ${label}!_`);
        }
    } catch (e) {
        console.error("Msgpin error:", e);
        return await m.reply("_Failed to pin/unpin message: " + e.message + "_");
    }
});

// ==================== MESSAGE SHARING ====================

Sparky({
    name: "forward",
    fromMe: true,
    category: "whatsapp",
    desc: "Forward quoted message to current chat or specified JID/number"
}, async ({ m, client, args }) => {
    try {
        if (!m.quoted) return await m.reply("_Reply to a message to forward it!_");

        let targetJid = m.jid;
        if (args && args.trim()) {
            const query = args.trim();
            if (query.includes("@")) {
                targetJid = query;
            } else {
                const clean = query.replace(/[^0-9]/g, "");
                if (clean) targetJid = clean + "@s.whatsapp.net";
            }
        }

        await m.forwardMessage(targetJid, m.quoted.message);
        return await m.reply(`_Message forwarded ${targetJid === m.jid ? 'successfully' : 'to ' + targetJid}!_`);
    } catch (e) {
        console.error("Forward error:", e);
        return await m.reply("_Failed to forward message: " + e.message + "_");
    }
});

Sparky({
    name: "caption",
    fromMe: true,
    category: "whatsapp",
    desc: "Change caption of quoted media and re-send it"
}, async ({ m, client, args }) => {
    try {
        if (!m.quoted || (!m.quoted.message?.imageMessage && !m.quoted.message?.videoMessage && !m.quoted.message?.documentMessage)) {
            return await m.reply("_Reply to an image, video, or document to change its caption!_");
        }
        if (!args || !args.trim()) {
            return await m.reply("_Need a new caption! Example: .caption My new title_");
        }
        await m.forwardMessage(m.jid, m.quoted.message, { caption: args.trim() });
    } catch (e) {
        console.error("Caption error:", e);
        return await m.reply("_Failed to send media with new caption: " + e.message + "_");
    }
});

// ==================== PROFILE MANAGEMENT ====================

Sparky({
    name: "setpp",
    fromMe: true,
    category: "whatsapp",
    alias: ["pp"],
    desc: "Set or remove your WhatsApp profile picture"
}, async ({ m, client, args }) => {
    try {
        const myJid = (client.user?.id || m.sender).split(':')[0] + '@s.whatsapp.net';
        if (args && args.trim().toLowerCase() === "remove") {
            await client.removeProfilePicture(myJid);
            return await m.reply("_Profile Picture Removed!_");
        }
        if (!m.quoted || (!m.quoted.message?.imageMessage)) {
            return await m.reply("_Reply to an image to set your profile picture!_\n_Or type `.setpp remove` to remove it._");
        }
        const media = await m.quoted.download();
        await client.updateProfilePicture(myJid, media);
        return await m.reply("_Profile Picture Updated Successfully!_");
    } catch (e) {
        console.error("setpp error:", e);
        return await m.reply("_Failed to update profile picture: " + e.message + "_");
    }
});

Sparky({
    name: "setstatus",
    fromMe: true,
    category: "whatsapp",
    alias: ["statusbio"],
    desc: "Update your WhatsApp profile about/bio status"
}, async ({ m, client, args }) => {
    try {
        args = args || m.quoted?.text;
        if (!args || !args.trim()) {
            return await m.reply("_Need status text!*\n*Example: .setstatus Hey there! I am using WhatsApp._");
        }
        await client.updateProfileStatus(args.trim());
        return await m.reply("_Profile bio status updated!_");
    } catch (e) {
        console.error("setstatus error:", e);
        return await m.reply("_Failed to update profile status: " + e.message + "_");
    }
});

// ==================== PRIVACY SETTINGS ====================

Sparky({
    name: "getprivacy",
    fromMe: true,
    category: "whatsapp",
    desc: "Fetches and displays current privacy settings"
}, async ({ m, client }) => {
    try {
        const { readreceipts, profile, status, online, last, groupadd, calladd } = await client.fetchPrivacySettings(true);
        const myName = client.user?.name || "X-BOT-MD";
        const msg = `_*Privacy Information:*_\n` +
            `━━━━━━━━━━━━━━━━━━━━━\n` +
            `• _*Name:* ${myName}_\n` +
            `• _*Online Status:* ${online || "N/A"}_\n` +
            `• _*Profile Picture:* ${profile || "N/A"}_\n` +
            `• _*Last Seen:* ${last || "N/A"}_\n` +
            `• _*Read Receipts:* ${readreceipts || "N/A"}_\n` +
            `• _*Status Privacy:* ${status || "N/A"}_\n` +
            `• _*Group Addition:* ${groupadd || "N/A"}_\n` +
            `• _*Call Addition:* ${calladd || "N/A"}_\n` +
            `━━━━━━━━━━━━━━━━━━━━━`;

        let imgUrl = "https://i.ibb.co/sFjZh7S/6883ac4d6a92.jpg";
        try {
            const pfp = await client.profilePictureUrl(m.jid, 'image');
            if (pfp) imgUrl = pfp;
        } catch (e) {}

        await client.sendMessage(m.jid, {
            image: { url: imgUrl },
            caption: msg
        }, { quoted: m });
    } catch (err) {
        console.error("getprivacy error:", err);
        return await m.reply("_Failed to fetch privacy settings: " + err.message + "_");
    }
});

Sparky({
    name: "mypp",
    fromMe: true,
    category: "whatsapp",
    alias: ["profile", "profileprivacy"],
    desc: "Changes profile picture privacy settings (*all*, *contacts*, *contact_blacklist*, *none*)"
}, async ({ m, args, client }) => {
    if (!args) return await m.reply(`_*Example:-* mypp all_\n_to change *profile picture* privacy settings_`);
    const available_privacy = ['all', 'contacts', 'contact_blacklist', 'none'];
    const val = args.trim().toLowerCase();
    if (!available_privacy.includes(val)) return await m.reply(`_Action must be one of: *${available_privacy.join('/')}*_`);
    await client.updateProfilePicturePrivacy(val);
    await m.reply(`_Profile Picture Privacy Updated to *${val}*_`);
});

Sparky({
    name: "mystatus",
    fromMe: true,
    category: "whatsapp",
    alias: ["status", "statusprivacy"],
    desc: "Changes status privacy settings (*all*, *contacts*, *contact_blacklist*, *none*)"
}, async ({ m, args, client }) => {
    if (!args) return await m.reply(`_*Example:-* mystatus all_\n_to change *status* privacy settings_`);
    const available_privacy = ['all', 'contacts', 'contact_blacklist', 'none'];
    const val = args.trim().toLowerCase();
    if (!available_privacy.includes(val)) return await m.reply(`_Action must be one of: *${available_privacy.join('/')}*_`);
    await client.updateStatusPrivacy(val);
    await m.reply(`_Status Privacy Updated to *${val}*_`);
});

Sparky({
    name: "online",
    fromMe: true,
    category: "whatsapp",
    desc: "Changes online privacy settings (*all*, *match_last_seen*)"
}, async ({ m, args, client }) => {
    if (!args) return await m.reply(`_*Example:-* online all_\n_to change *online* privacy settings_`);
    const available_privacy = ['all', 'match_last_seen'];
    const val = args.trim().toLowerCase();
    if (!available_privacy.includes(val)) return await m.reply(`_Action must be one of: *${available_privacy.join('/')}*_`);
    await client.updateOnlinePrivacy(val);
    await m.reply(`_Online Privacy Updated to *${val}*_`);
});

Sparky({
    name: "lastseen",
    fromMe: true,
    category: "whatsapp",
    desc: "Changes last seen privacy settings (*all*, *contacts*, *contact_blacklist*, *none*)"
}, async ({ m, args, client }) => {
    if (!args) return await m.reply(`_*Example:-* lastseen all_\n_to change last seen privacy settings_`);
    const available_privacy = ['all', 'contacts', 'contact_blacklist', 'none'];
    const val = args.trim().toLowerCase();
    if (!available_privacy.includes(val)) return await m.reply(`_Action must be one of: *${available_privacy.join('/')}*_`);
    await client.updateLastSeenPrivacy(val);
    await m.reply(`_Last Seen Privacy Updated to *${val}*_`);
});

Sparky({
    name: "readreceipt",
    fromMe: true,
    category: "whatsapp",
    desc: "Changes read receipts privacy settings (*all*, *none*)"
}, async ({ m, args, client }) => {
    if (!args) return await m.reply(`_*Example:-* readreceipt all_\n_to change *read receipts* privacy settings_`);
    const available_privacy = ['all', 'none'];
    const val = args.trim().toLowerCase();
    if (!available_privacy.includes(val)) return await m.reply(`_Action must be one of: *${available_privacy.join('/')}*_`);
    await client.updateReadReceiptsPrivacy(val);
    await m.reply(`_Read Receipts Privacy Updated to *${val}*_`);
});

Sparky({
    name: "groupadd",
    fromMe: true,
    category: "whatsapp",
    desc: "Changes group add privacy settings (*all*, *contacts*, *contact_blacklist*, *none*)"
}, async ({ m, args, client }) => {
    if (!args) return await m.reply(`_*Example:-* groupadd all_\n_to change *group add* privacy settings_`);
    const available_privacy = ['all', 'contacts', 'contact_blacklist', 'none'];
    const val = args.trim().toLowerCase();
    if (!available_privacy.includes(val)) return await m.reply(`_Action must be one of: *${available_privacy.join('/')}*_`);
    await client.updateGroupsAddPrivacy(val);
    await m.reply(`_Group Add Privacy Updated to *${val}*_`);
});
