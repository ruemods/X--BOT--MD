const { Sparky, isPublic } = require('../lib');
const { getGroupTarget, addWarn, resetWarn, getWarnCount } = require('./pluginsCore/group');
const config = require('../config.js');

Sparky(
	{
		name: "warn",
		fromMe: isPublic,
		category: "group",
		desc: "Warn a user in the group (kicks after max warnings)",
	},
	async ({ client, m, args }) => {
		if (!m.isGroup) return await m.reply("_This command only works in groups!_");
		if (!m.sudo && !(await m.isAdmin(m.sender))) {
			return await m.reply("_Only group admins can use this command!_");
		}

		const rawArgs = (args || "").trim();
		const firstWord = rawArgs.split(/\s+/)[0]?.toLowerCase();

		// Handle subcommands: .warn reset / .warn get
		if (firstWord === "reset") {
			const targetInfo = await getGroupTarget(m, rawArgs.replace(/^reset\s*/i, ''), client);
			if (!targetInfo) return await m.reply("_Reply to a user or mention them to reset warnings!_\n_Example: .warn reset @user_");
			await resetWarn(m.jid, targetInfo.targetJid);
			const maxWarn = parseInt(config.WARN_COUNT || "3");
			return await m.sendMsg(
				m.jid,
				`_Warnings reset for @${targetInfo.displayNum} (0/${maxWarn})._`,
				{ mentions: [targetInfo.targetJid, targetInfo.displayJid], quoted: m }
			);
		}

		if (firstWord === "get" || firstWord === "list") {
			const targetInfo = await getGroupTarget(m, rawArgs.replace(/^(get|list)\s*/i, ''), client) || {
				targetJid: m.quoted?.sender || m.sender,
				displayJid: m.quoted?.sender || m.sender,
				displayNum: (m.quoted?.sender || m.sender).split('@')[0].replace(/[^0-9]/g, '')
			};
			const maxWarn = parseInt(config.WARN_COUNT || "3");
			const count = await getWarnCount(m.jid, targetInfo.targetJid);
			const remaining = Math.max(0, maxWarn - count);
			return await m.sendMsg(
				m.jid,
				`_*WARNING STATUS*_\n\n• _*User:* @${targetInfo.displayNum}_\n• _*Count:* ${count} / ${maxWarn}_\n• _*Remaining:* ${remaining}_`,
				{ mentions: [targetInfo.targetJid, targetInfo.displayJid], quoted: m }
			);
		}

		const targetInfo = await getGroupTarget(m, args, client);
		if (!targetInfo) {
			return await m.reply("_Reply to a user or mention them to warn!_\n_Example: .warn @user [reason]_");
		}

		const botJid = client.user?.id ? client.user.id.replace(/:.*@/, '@').trim() : '';
		const sudoList = (config.SUDO || "").split(',').map(s => s.trim().replace(/[^0-9]/g, ''));

		if (targetInfo.targetJid === botJid || targetInfo.displayNum === botJid.split('@')[0]) {
			return await m.reply("_Cannot warn the bot!_");
		}

		if (sudoList.includes(targetInfo.displayNum)) {
			return await m.reply("_Cannot warn the bot owner!_");
		}

		if (targetInfo.isAdmin) {
			return await m.reply("_Cannot warn a group administrator!_");
		}

		// Delete the offending message if replied and bot is admin
		try {
			if (m.quoted?.key && m.botIsAdmin) {
				await client.sendMessage(m.jid, { delete: m.quoted.key });
			}
		} catch (e) {
			console.error("Failed to delete quoted message during warn:", e);
		}

		// Determine reason
		let reason = rawArgs.replace(/@[0-9]+/g, '').trim();
		if (!reason) {
			if (m.quoted) {
				const qMsg = m.quoted.message;
				if (qMsg?.audioMessage) reason = "Audio";
				else if (qMsg?.videoMessage) reason = "Video";
				else if (qMsg?.imageMessage) reason = "Image";
				else if (qMsg?.stickerMessage) reason = "Sticker";
				else if (m.quoted.text) {
					reason = m.quoted.text.length > 50 ? "Replied message" : m.quoted.text;
				} else {
					reason = "Replied message";
				}
			} else {
				reason = "Rule violation";
			}
		}

		const maxWarn = parseInt(config.WARN_COUNT || "3");
		const newCount = await addWarn(m.jid, targetInfo.targetJid);
		const remaining = Math.max(0, maxWarn - newCount);

		if (newCount < maxWarn) {
			const warnMsg =
				`_*WARNING*_\n\n` +
				`• _*User:* @${targetInfo.displayNum}_\n` +
				`• _*Reason:* ${reason}_\n` +
				`• _*Count:* ${newCount} / ${maxWarn}_\n` +
				`• _*Remaining:* ${remaining}_`;

			return await m.sendMsg(m.jid, warnMsg, {
				mentions: [targetInfo.targetJid, targetInfo.displayJid],
				quoted: m
			});
		} else {
			const overMsg =
				`_*MAXIMUM WARNINGS EXCEEDED*_\n\n` +
				`• _*User:* @${targetInfo.displayNum}_\n` +
				`• _*Warn Limit:* ${maxWarn}/${maxWarn}_\n` +
				`• _*Action:* Removing user from the group..._`;

			await m.sendMsg(m.jid, overMsg, {
				mentions: [targetInfo.targetJid, targetInfo.displayJid]
			});

			await resetWarn(m.jid, targetInfo.targetJid);

			if (m.botIsAdmin) {
				try {
					return await client.groupParticipantsUpdate(m.jid, [targetInfo.targetJid], 'remove');
				} catch (kickErr) {
					console.error("Failed to remove warned user:", kickErr);
					return await m.reply("_Failed to remove user: Bot lacks permission._");
				}
			} else {
				return await m.reply("_Cannot remove user: Bot is not an administrator._");
			}
		}
	}
);

Sparky(
	{
		name: "resetwarn",
		alias: ["rwarn", "warnreset"],
		fromMe: isPublic,
		category: "group",
		desc: "Resets the warning count of a user in the group",
	},
	async ({ client, m, args }) => {
		if (!m.isGroup) return await m.reply("_This command only works in groups!_");
		if (!m.sudo && !(await m.isAdmin(m.sender))) {
			return await m.reply("_Only group admins can use this command!_");
		}

		const targetInfo = await getGroupTarget(m, args, client);
		if (!targetInfo) {
			return await m.reply("_Reply to a user or mention them to reset warnings!_\n_Example: .resetwarn @user_");
		}

		await resetWarn(m.jid, targetInfo.targetJid);
		const maxWarn = parseInt(config.WARN_COUNT || "3");

		return await m.sendMsg(
			m.jid,
			`_Warnings reset for @${targetInfo.displayNum} (0/${maxWarn})._`,
			{ mentions: [targetInfo.targetJid, targetInfo.displayJid], quoted: m }
		);
	}
);

Sparky(
	{
		name: "getwarn",
		alias: ["warns", "checkwarn"],
		fromMe: isPublic,
		category: "group",
		desc: "Check warning count of a user in the group",
	},
	async ({ client, m, args }) => {
		if (!m.isGroup) return await m.reply("_This command only works in groups!_");

		const targetInfo = await getGroupTarget(m, args, client) || {
			targetJid: m.quoted?.sender || m.sender,
			displayJid: m.quoted?.sender || m.sender,
			displayNum: (m.quoted?.sender || m.sender).split('@')[0].replace(/[^0-9]/g, '')
		};

		const maxWarn = parseInt(config.WARN_COUNT || "3");
		const count = await getWarnCount(m.jid, targetInfo.targetJid);
		const remaining = Math.max(0, maxWarn - count);

		return await m.sendMsg(
			m.jid,
			`_*WARNING STATUS*_\n\n• _*User:* @${targetInfo.displayNum}_\n• _*Count:* ${count} / ${maxWarn}_\n• _*Remaining:* ${remaining}_`,
			{ mentions: [targetInfo.targetJid, targetInfo.displayJid], quoted: m }
		);
	}
);

