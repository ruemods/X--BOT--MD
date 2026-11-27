const {delay} = require('baileys');
const {Sparky, isPublic} = require('../lib');
const {getString} = require('./pluginsCore');
const {getGroupTarget} = require('./pluginsCore/group');
const lang = getString('group');


Sparky({
	name: 'tag',
	fromMe: isPublic,
	desc: lang.TAG_DESC,
	category: 'group',
}, async ({
	m,
	client,
	args
}) => {
	args = args || m.quoted;
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!args) return await m.reply(lang.TAG_ALERT);
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	const groupMetadata = await client.groupMetadata(m.jid);
	const jids = groupMetadata.participants.map(p => p.id);
	const content = typeof args === 'string' ? {
		text: args ? args : m.quoted.text,
		mentions: jids
	} : args;
	const options = {
		contextInfo: {
			mentionedJid: jids
		}
	};
	return typeof args === 'string' ? await client.sendMessage(m.jid, content, {
		quoted: m
	}) : await m.forwardMessage(m.jid, content, options);
});


Sparky({
	name: "tagall",
	fromMe: isPublic,
	desc: lang.TAGALL_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
		const {
			participants
		} = await client.groupMetadata(m.jid).catch(() => ({
			participants: []
		}));
		if (!participants.length) return await m.reply(lang.ERROR_METADATA);
		const msg = participants.map((p, i) => `${i + 1}. @${p.id.split('@')[0]}`).join("\n");
		const jids = participants.map(p => p.id);
		return await m.sendMsg(m.jid, msg, {
			mentions: jids,
			quoted: m
		});
});


// Target resolution helper imported from ../pluginsCore/group

// Sparky({
// 	name: "add",
// 	fromMe: isPublic,
// 	desc: lang.ADD_DESC || "Add participant(s) to the group",
// 	category: "group",
// }, async ({
// 	client,
// 	m,
// 	args
// }) => {
// 	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
// 	if (!m.sudo && !await m.isAdmin(m.sender)) {
// 		return await m.reply(lang.NOT_GROUP_ADMIN);
// 	}
// 	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);

// 	let input = (args || "").trim();
// 	if (!input && m.quoted?.sender) input = m.quoted.sender;
// 	if (!input) return await m.reply(lang.ADD_ALERT);

// 	// Support multiple comma or space separated numbers
// 	const rawNumbers = input.split(/[\s,]+/).filter(Boolean);
// 	const addedJids = [];
// 	const failedMsgs = [];

// 	for (const raw of rawNumbers) {
// 		const cleanNum = raw.replace(/[^0-9]/g, "");
// 		if (!cleanNum) continue;
// 		const jid = cleanNum + "@s.whatsapp.net";

// 		try {
// 			const res = await client.groupParticipantsUpdate(m.jid, [jid], 'add');
// 			const status = res?.[0]?.status;
// 			if (!status || status === '200') {
// 				addedJids.push(jid);
// 			} else if (status === '409') {
// 				failedMsgs.push(`@${cleanNum} is already in the group.`);
// 			} else if (status === '403') {
// 				const code = await client.groupInviteCode(m.jid).catch(() => null);
// 				if (code) {
// 					const link = `https://chat.whatsapp.com/${code}`;
// 					await client.sendMessage(jid, {
// 						text: `_You have been invited to join this group:_\n${link}`
// 					}).catch(() => null);
// 					failedMsgs.push(`Cannot add @${cleanNum} directly (privacy enabled). Sent invite link.`);
// 				} else {
// 					failedMsgs.push(`Cannot add @${cleanNum} (privacy settings enabled).`);
// 				}
// 			} else if (status === '408') {
// 				failedMsgs.push(`@${cleanNum} recently left the group.`);
// 			} else {
// 				failedMsgs.push(`Failed to add @${cleanNum} (status ${status}).`);
// 			}
// 		} catch (err) {
// 			failedMsgs.push(`Error adding @${cleanNum}: ${err.message}`);
// 		}
// 	}

// 	let replyText = "";
// 	if (addedJids.length > 0) {
// 		replyText += `• _*Added:* ${addedJids.map(j => `@${j.split("@")[0]}`).join(", ")}_\n`;
// 	}
// 	if (failedMsgs.length > 0) {
// 		replyText += `${failedMsgs.map(m => `• _${m}_`).join("\n")}`;
// 	}

// 	const allMentions = [...addedJids, ...rawNumbers.map(n => n.replace(/[^0-9]/g, "") + "@s.whatsapp.net")].filter(j => j.includes("@s.whatsapp.net"));

// 	return await m.sendMsg(m.jid, replyText.trim() || "_No users added._", {
// 		mentions: allMentions,
// 		quoted: m
// 	});
// });


Sparky({
	name: "kick",
	fromMe: isPublic,
	desc: lang.KICK_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);

	const info = await getGroupTarget(m, args, client);
	if (!info) return await m.reply(lang.KICK_ALERT);
	if (!info.participant) return await m.reply("_User is not a member of this group!_");
	if (info.isSuperAdmin) return await m.reply("_Cannot kick the group creator / superadmin._");

	const res = await client.groupParticipantsUpdate(m.jid, [info.targetJid], 'remove');
	const status = res?.[0]?.status;
	if (status && status !== '200') {
		if (status === '406') return await m.reply("_Failed: Bot cannot remove this member._");
		return await m.reply(`_Failed to remove: WhatsApp error code ${status}._`);
	}

	return await m.sendMsg(m.jid, lang.KICKED.replace("{}", `@${info.displayNum}`), {
		mentions: [info.targetJid, info.displayJid],
		quoted: m
	});
});


Sparky({
	name: "promote",
	fromMe: isPublic,
	desc: lang.PROMOTE_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);

	const info = await getGroupTarget(m, args, client);
	if (!info) return await m.reply(lang.PROMOTE_ALERT);
	if (!info.participant) return await m.reply("_User is not a member of this group!_");
	if (info.isAdmin) return await m.reply(lang.ALREADY_PROMOTED);

	const res = await client.groupParticipantsUpdate(m.jid, [info.targetJid], 'promote');
	const status = res?.[0]?.status;
	if (status && status !== '200') {
		if (status === '406') return await m.reply("_Failed: Bot does not have permission to promote this member._");
		if (status === '409') return await m.reply(lang.ALREADY_PROMOTED);
		return await m.reply(`_Failed to promote: WhatsApp error code ${status}._`);
	}

	return await m.sendMsg(m.jid, lang.PROMOTED.replace("{}", `@${info.displayNum}`), {
		mentions: [info.targetJid, info.displayJid],
		quoted: m
	});
});


Sparky({
	name: "demote",
	fromMe: isPublic,
	desc: lang.DEMOTE_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);

	const info = await getGroupTarget(m, args, client);
	if (!info) return await m.reply(lang.DEMOTE_ALERT);
	if (!info.participant) return await m.reply("_User is not a member of this group!_");
	if (info.isSuperAdmin) return await m.reply("_Cannot demote the group creator / superadmin._");
	if (!info.isAdmin) return await m.reply(lang.ALREADY_DEMOTED);

	const res = await client.groupParticipantsUpdate(m.jid, [info.targetJid], 'demote');
	const status = res?.[0]?.status;
	if (status && status !== '200') {
		if (status === '406') return await m.reply("_Failed: Bot cannot demote this admin._");
		if (status === '409') return await m.reply(lang.ALREADY_DEMOTED);
		return await m.reply(`_Failed to demote: WhatsApp error code ${status}._`);
	}

	return await m.sendMsg(m.jid, lang.DEMOTED.replace("{}", `@${info.displayNum}`), {
		mentions: [info.targetJid, info.displayJid],
		quoted: m
	});
});


Sparky({
	name: "mute",
	fromMe: isPublic,
	desc: lang.MUTE_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupSettingUpdate(m.jid, 'announcement');
	return await m.sendMsg(m.jid, lang.MUTED);
});


Sparky({
	name: "unmute",
	fromMe: isPublic,
	desc: lang.UNMUTE_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupSettingUpdate(m.jid, 'not_announcement');
	return await m.sendMsg(m.jid, lang.UNMUTED);
});


Sparky({
	name: "glock",
	fromMe: isPublic,
	desc: lang.GLOCK_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupSettingUpdate(m.jid, 'locked');
	return await m.sendMsg(m.jid, lang.GLOCKED);
});


Sparky({
	name: "gunlock",
	fromMe: isPublic,
	desc: lang.GUNLOCK_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupSettingUpdate(m.jid, 'unlocked');
	return await m.sendMsg(m.jid, lang.GUNLOCKED);
});


Sparky({
	name: "invite",
	fromMe: isPublic,
	desc: lang.INVITE_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	return await m.reply(lang.INVITE.replace("{}", `https://chat.whatsapp.com/${await client.groupInviteCode(m.jid)}`));
});


Sparky({
	name: "revoke",
	fromMe: isPublic,
	desc: lang.REVOKE_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupRevokeInvite(m.jid)
	return await m.reply(lang.REVOKED);
});


Sparky({
	name: "gname",
	fromMe: isPublic,
	desc: lang.GNAME_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if(!args) return await m.reply(lang.GNAME_ALERT);
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupUpdateSubject(m.jid, args)
	return await m.sendMsg(m.jid, lang.GNAME_SUCCESS.replace("{}", args));
});


Sparky({
	name: "gdesc",
	fromMe: isPublic,
	desc: lang.GDESC_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if(!args) return await m.reply(lang.GDESC_ALERT);
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.groupUpdateDescription(m.jid, args)
	return await m.sendMsg(m.jid, lang.GDESC_SUCCESS.replace("{}", args));
});


Sparky({
	name: "joinrequests",
	fromMe: isPublic,
	desc: lang.JOINREQUESTS_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	const allJoinRequests = await client.groupRequestParticipantsList(m.jid);
	if(allJoinRequests.length === 0) {
	return await m.reply(lang.JOINREQUESTS_NULL);
	}
	if(args) {
	switch(args.toLowerCase()) {
	case 'approve all': {
	await m.sendMsg(m.jid, lang.JOINREQUESTS_APPROVING.replace("{}", allJoinRequests.length));
	for(let i of allJoinRequests) {
	await client.groupRequestParticipantsUpdate(m.jid, [i.jid], "approve");
	await delay(900);
	}
	break;
	}
	case 'reject all': {
	await m.sendMsg(m.jid, lang.JOINREQUESTS_REJECTING.replace("{}", allJoinRequests.length));
	for(let i of allJoinRequests) {
	await client.groupRequestParticipantsUpdate(m.jid, [i.jid], "reject");
	await delay(900);
	}
	break;
	}
	default: {
	return await m.reply(lang.JOINREQUESTS_INVAILD_PARAMS);
	}
	}
	return;
	}
	const formattedList = allJoinRequests
    .map((item, index) => {
	    const requestVia = item.request_method === "linked_group_join" ? "community_" : item.request_method === "invite_link" ? "invite link_" : `added by @${item.requestor?.split("@")[0]}_`;
	    return `_${index + 1}. @${item.jid.split("@")[0]}_\n_• Request via: ${requestVia}\n_• Requested time: ${new Date(parseInt(item.request_time) * 1000).toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })}_`})
    .join('\n\n');
	const jids = allJoinRequests.map(i => i.jid);
	return await m.sendMsg(m.jid,lang.JOINREQUESTS_FOUND.replace("{}", formattedList), { mentions: jids });
});


Sparky({
	name: "leave",
	fromMe: true,
	desc: lang.LEAVE_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	await m.sendMsg(m.jid, lang.LEAVE_MSG);
	return await client.groupLeave(m.jid);
});


Sparky({
	name: "removegpp",
	fromMe: true,
	desc: lang.REMOVEGPP_DESC,
	category: "group",
}, async ({
	client,
	m
}) => {
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	await client.removeProfilePicture(m.jid);
	return await m.sendMsg(m.jid, lang.REMOVEGPP_SUCCESS);
});


Sparky({
	name: "gpp",
	fromMe: true,
	desc: lang.GPP_DESC,
	category: "group",
}, async ({
	client,
	m,
	args
}) => {
    args = args || m.quoted;
	if (!m.isGroup) return await m.reply(lang.NOT_GROUP);
	if (!m.sudo && !await m.isAdmin(m.sender)) {
		return await m.reply(lang.NOT_GROUP_ADMIN);
	}
	if(!args) return await m.reply(lang.GPP_ALERT);
	if (!m.botIsAdmin) return await m.reply(lang.NOT_ADMIN);
	if(m.quoted && !m.quoted.message.imageMessage) return await m.reply(lang.GPP_NOTIMAGE);
	try {
	await client.updateProfilePicture(m.jid, m.quoted ? await m.quoted.download() : { url: args });
	return await m.sendMsg(m.jid, lang.GPP_SUCCESS);
	} catch {
	return await m.reply(lang.GPP_FAILED);
	}
});
