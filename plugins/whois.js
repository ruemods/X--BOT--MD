const {
	Sparky,
	isPublic
} = require("../lib/");

Sparky({
	name: "whois",
	fromMe: isPublic,
	category: "misc",
	desc: "Get profile information, bio, and image of a user"
}, async ({ m, client, args }) => {
	let user = m.quoted ? m.quoted.sender : (args ? args.replace(/[^0-9]/g, '') + '@s.whatsapp.net' : (m.mentions?.[0] || ''));
	if (!user || user === '@s.whatsapp.net') {
		return await m.reply("_Reply to a user or mention someone!_\n_Example: .whois @user_");
	}
	try {
		await m.react('⏳');
		let statusInfo;
		try {
			statusInfo = await client.fetchStatus(user);
		} catch {
			statusInfo = { status: "Hidden / Private", setAt: null };
		}

		let ppUrl;
		try {
			ppUrl = await client.profilePictureUrl(user, 'image');
		} catch {
			ppUrl = "https://i.ibb.co/sFjZh7S/6883ac4d6a92.jpg";
		}

		let name = (await client.getName(user)) || user.split('@')[0];
		let setAt = statusInfo?.setAt ? new Date(statusInfo.setAt).toLocaleString('en-US', {
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			hour: 'numeric',
			minute: 'numeric',
			second: 'numeric'
		}) : "Unknown";
		let about = statusInfo?.status || "None";
		let wm = 'https://wa.me/' + user.split('@')[0];

		const caption = `_*USER INFORMATION*_\n\n` +
			`• _*Name:* ${name}_\n` +
			`• _*Number:* +${user.split('@')[0]}_\n` +
			`• _*About:* ${about}_\n` +
			`• _*About Set Date:* ${setAt}_\n` +
			`• _*WhatsApp:* ${wm}_`;

		await m.sendFromUrl(ppUrl, { caption, quoted: m });
		return await m.react('✅');
	} catch (e) {
		console.error("Whois error:", e);
		await m.react('❌');
		return await m.reply("_Failed to fetch user information._");
	}
});

