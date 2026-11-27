const { Sparky, setData, getData, transformData, makeInDb, getBotId, isAndroidBrowser } = require('../lib');
const config = require('../config.js');

const actions = ['kick', 'warn', 'null'];

Sparky({
    name: "antiword",
    fromMe: false,
    category: "manage",
    desc: "Remove users who use restricted words in group"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim();
    if (!match) return await m.reply("_*antiword* on/off_\n_*antiword* get_\n_*antiword* action warn/kick/null_\n_*antiword* word1, word2_");

    const antiword = await transformData(m.jid, "antiword");

    if (match.toLowerCase() === 'get') {
        const status = antiword && antiword.status === 'true';
        if (!status || !antiword.value) return await m.reply('_No antiwords configured for this group._');
        return await m.reply(`_*Activated antiwords*: ${antiword.value}_\n_*Action*: ${antiword.action || 'null'}_`);
    } else if (match.toLowerCase() === 'on') {
        const action = antiword && antiword.action ? antiword.action : 'null';
        const word = antiword && antiword.value ? antiword.value : undefined;
        await makeInDb(m.jid, { status: "true", action: action, value: word }, "antiword");
        return await m.reply(`_Antiword activated with action ${action}_\n_Use *antiword action warn/kick/null* to change action._`);
    } else if (match.toLowerCase() === 'off') {
        const action = antiword && antiword.action ? antiword.action : 'null';
        const word = antiword && antiword.value ? antiword.value : undefined;
        await makeInDb(m.jid, { status: "false", action: action, value: word }, "antiword");
        return await m.reply('_Antiword deactivated._');
    } else if (match.toLowerCase().startsWith('action')) {
        const status = antiword && antiword.status ? antiword.status : 'false';
        const word = antiword && antiword.value ? antiword.value : undefined;
        const newAction = match.replace(/action/gi, '').trim().toLowerCase();
        if (!actions.includes(newAction)) return await m.reply('_Action must be warn, kick or null!_');
        await makeInDb(m.jid, { status: status, action: newAction, value: word }, "antiword");
        return await m.reply(`_Antiword action updated to: ${newAction}_`);
    } else {
        const status = antiword && antiword.status ? antiword.status : 'true';
        const action = antiword && antiword.action ? antiword.action : 'null';
        await makeInDb(m.jid, { status: status, action: action, value: match }, "antiword");
        return await m.reply(`_Antiwords updated to: ${match}_`);
    }
});

Sparky({
    name: "antilink",
    fromMe: false,
    category: "manage",
    desc: "Manage group anti-link protection"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim();
    if (!match) return await m.reply("_*antilink* on/off/get_\n_*antilink* action warn/kick/null_\n_*antilink* allowed.com, !disallowed.com_");

    const antilink = await transformData(m.jid, "antilink");

    if (match.toLowerCase() === 'on') {
        const action = antilink && antilink.action ? antilink.action : 'null';
        const value = antilink && antilink.allowedUrls ? antilink.allowedUrls : 'null';
        await makeInDb(m.jid, { status: "true", action, value }, "antilink");
        return await m.reply(`_Antilink activated with action ${action}_\n_Use *antilink action warn/kick/null* to change action._`);
    } else if (match.toLowerCase() === 'off') {
        const action = antilink && antilink.action ? antilink.action : 'null';
        const value = antilink && antilink.allowedUrls ? antilink.allowedUrls : 'null';
        await makeInDb(m.jid, { status: "false", action, value }, "antilink");
        return await m.reply('_Antilink deactivated._');
    } else if (match.toLowerCase() === 'get') {
        const allowedUrls = antilink && antilink.allowedUrls ? antilink.allowedUrls : 'null';
        const notAllowed = allowedUrls.split(',').filter(item => item.trim().startsWith('!')).join(',');
        const allowed = allowedUrls.split(',').filter(item => !item.trim().startsWith('!')).join(',');
        const text = [
            `_Status: ${antilink?.enabled ? 'Active' : 'Disabled'}_`,
            `_Action: ${antilink?.action || 'null'}_`,
            notAllowed && `_Blocked URLs: ${notAllowed}_`,
            allowed && `_Allowed URLs: ${allowed}_`
        ].filter(Boolean).join('\n');
        return await m.reply(`*Antilink Configuration:*\n\n${text}`);
    } else if (match.toLowerCase().startsWith('action')) {
        const status = antilink && antilink.enabled ? 'true' : 'false';
        const newAction = match.replace(/action/gi, '').trim().toLowerCase();
        if (!actions.includes(newAction)) return await m.reply('_Action must be warn, kick or null!_');
        const value = antilink && antilink.allowedUrls ? antilink.allowedUrls : 'null';
        await makeInDb(m.jid, { status, action: newAction, value }, "antilink");
        return await m.reply(`_Antilink action updated to: ${newAction}_`);
    } else {
        const action = antilink && antilink.action ? antilink.action : 'null';
        const status = antilink && antilink.enabled ? 'true' : 'true';
        await makeInDb(m.jid, { status, action, value: match }, "antilink");
        return await m.reply(`_Antilink rules updated to: ${match}_`);
    }
});

Sparky({
    name: "antiadd",
    fromMe: false,
    category: "manage",
    desc: "Prevent unauthorized members from being added to the group"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim().toLowerCase();
    if (!match) return await m.reply("_*antiadd* on/off_");

    const { antiadd } = (await getData(m.jid)) || {};
    if (match === 'on') {
        if (antiadd && antiadd.status === 'true') return await m.reply('_Anti-add is already enabled._');
        await setData(m.jid, "active", "true", "antiadd");
        return await m.reply('_Anti-add activated! Any newly added members will be removed._');
    } else if (match === 'off') {
        if (antiadd && antiadd.status === 'false') return await m.reply('_Anti-add is already disabled._');
        await setData(m.jid, "inactive", "false", "antiadd");
        return await m.reply('_Anti-add deactivated._');
    }
    return await m.reply("_*antiadd* on/off_");
});

Sparky({
    name: "antifake",
    fromMe: false,
    category: "manage",
    desc: "Auto-remove fake / restricted country code numbers"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim();
    if (!match) return await m.reply("_*antifake* on/off_\n_*antifake* get_\n_*antifake* 94, 92, 234_");

    const { antifake } = (await getData(m.jid)) || {};
    if (match.toLowerCase() === 'get' || match.toLowerCase() === 'list') {
        if (!antifake || antifake.status === 'false' || !antifake.message) return await m.reply('_No restricted country codes set._');
        return await m.reply(`_*Activated restricted country codes*: ${antifake.message}_\n_Status: ${antifake.status}_`);
    } else if (match.toLowerCase() === 'on') {
        const data = antifake && antifake.message ? antifake.message : '';
        await setData(m.jid, data, "true", "antifake");
        return await m.reply('_Antifake activated._');
    } else if (match.toLowerCase() === 'off') {
        const data = antifake && antifake.message ? antifake.message : '';
        await setData(m.jid, data, "false", "antifake");
        return await m.reply('_Antifake deactivated._');
    }

    const cleanCodes = match.replace(/[^0-9,!]/g, '');
    if (!cleanCodes) return await m.reply('_Values must be valid country code numbers (e.g. 94, 92, 234)_');
    const status = antifake && antifake.status ? antifake.status : 'true';
    await setData(m.jid, cleanCodes, status, "antifake");
    return await m.reply(`_Antifake country codes updated to: ${cleanCodes}_`);
});

Sparky({
    name: "antibot",
    fromMe: false,
    category: "manage",
    desc: "Auto-remove bots from group"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim();
    if (!match) return await m.reply("_*antibot* on/off_\n_*antibot* action warn/kick/null_");

    const { antibot } = (await getData(m.jid)) || {};
    if (match.toLowerCase() === 'on') {
        const action = antibot && antibot.message ? antibot.message : 'null';
        await setData(m.jid, action, "true", "antibot");
        return await m.reply(`_Antibot activated with action ${action}_\n_Use *antibot action warn/kick/null* to change action._`);
    } else if (match.toLowerCase() === 'off') {
        const action = antibot && antibot.message ? antibot.message : 'null';
        await setData(m.jid, action, "false", "antibot");
        return await m.reply('_Antibot deactivated._');
    } else if (match.toLowerCase().startsWith('action')) {
        const status = antibot && antibot.status ? antibot.status : 'true';
        const newAction = match.replace(/action/gi, '').trim().toLowerCase();
        if (!actions.includes(newAction)) return await m.reply('_Action must be warn, kick or null!_');
        await setData(m.jid, newAction, status, "antibot");
        return await m.reply(`_Antibot action updated to: ${newAction}_`);
    }
});

Sparky({
    name: "antidemote",
    fromMe: false,
    category: "manage",
    desc: "Demote actor and re-promote demoted admin"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim().toLowerCase();
    if (match !== 'on' && match !== 'off') return await m.reply('_*antidemote* on/off_');

    const { antidemote } = (await getData(m.jid)) || {};
    if (match === 'on') {
        if (antidemote && antidemote.status === 'true') return await m.reply('_Antidemote is already activated._');
        await setData(m.jid, "active", "true", "antidemote");
        return await m.reply('_Antidemote activated._');
    } else if (match === 'off') {
        if (antidemote && antidemote.status === 'false') return await m.reply('_Antidemote is already deactivated._');
        await setData(m.jid, "inactive", "false", "antidemote");
        return await m.reply('_Antidemote deactivated._');
    }
});

Sparky({
    name: "antipromote",
    fromMe: false,
    category: "manage",
    desc: "Prevent unauthorized promotion of members"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim().toLowerCase();
    if (match !== 'on' && match !== 'off') return await m.reply('_*antipromote* on/off_');

    const { antipromote } = (await getData(m.jid)) || {};
    if (match === 'on') {
        if (antipromote && antipromote.status === 'true') return await m.reply('_Antipromote is already activated._');
        await setData(m.jid, "active", "true", "antipromote");
        return await m.reply('_Antipromote activated._');
    } else if (match === 'off') {
        if (antipromote && antipromote.status === 'false') return await m.reply('_Antipromote is already deactivated._');
        await setData(m.jid, "inactive", "false", "antipromote");
        return await m.reply('_Antipromote deactivated._');
    }
});

Sparky({
    name: "antidelete",
    fromMe: true,
    category: "manage",
    desc: "Manage anti-delete settings"
}, async ({ m, client, args }) => {
    const match = (args || "").trim();
    if (!match) return await m.reply("_*antidelete* on/off_\n_*antidelete* chat/pm/<jid>_");

    const botUserId = client.user.id.split(':')[0] + '@s.whatsapp.net';
    const { antidelete } = (await getData(botUserId)) || {};

    if (match.toLowerCase() === "off") {
        const dest = antidelete && antidelete.message ? antidelete.message : "chat";
        await setData(botUserId, dest, "false", "antidelete");
        return await m.reply("_Antidelete disabled._");
    } else if (match.toLowerCase() === "on") {
        const dest = antidelete && antidelete.message ? antidelete.message : "chat";
        await setData(botUserId, dest, "true", "antidelete");
        return await m.reply(`_Antidelete enabled! Deleted messages will be forwarded to ${dest}._`);
    } else {
        const dest = match.toLowerCase();
        if (dest !== "chat" && dest !== "pm" && !dest.includes("@")) {
            return await m.reply("_Target must be 'chat', 'pm', or a valid JID!_\n_Example: .antidelete pm_");
        }
        const status = antidelete?.status || "true";
        await setData(botUserId, dest, status, "antidelete");
        return await m.reply(`_Antidelete destination set to: ${dest}_`);
    }
});

Sparky({
    name: "antiviewonce",
    alias: ["antiviewones", "antivo", "autovv"],
    fromMe: true,
    category: "manage",
    desc: "Manage anti-viewonce settings"
}, async ({ m, client, args }) => {
    const match = (args || "").trim();
    const botUserId = client.user?.id ? client.user.id.split(':')[0] + '@s.whatsapp.net' : getBotId();
    const { antiviewonce } = (await getData(botUserId)) || {};
    const browserStatus = isAndroidBrowser() ? "Android (supported)" : "Chrome (view-once media blocked; unset WA_BROWSER)";

    if (!match || match.toLowerCase() === "status" || match.toLowerCase() === "get") {
        const currentStatus = antiviewonce?.status === "true" ? "enabled" : "disabled";
        const currentDest = antiviewonce?.message || "pm";
        return await m.reply(
            `_*antiviewonce* on/off_\n_*antiviewonce* pm/chat/here/<jid/number>_\n\n_*Status:* ${currentStatus}_\n_*Destination:* ${currentDest}_\n_*Browser:* ${browserStatus}_`
        );
    }

    const lower = match.toLowerCase();
    if (lower === "off") {
        const dest = antiviewonce?.message || "pm";
        await setData(botUserId, dest, "false", "antiviewonce");
        return await m.reply("_Antiviewonce disabled._");
    } else if (lower === "on") {
        const dest = antiviewonce?.message || "pm";
        await setData(botUserId, dest, "true", "antiviewonce");
        return await m.reply(`_Antiviewonce enabled! View-once media will be forwarded to ${dest} as media._\n_*Browser:* ${browserStatus}_`);
    } else {
        let dest = lower === "here" ? "chat" : lower;
        if (dest !== "chat" && dest !== "pm" && !dest.includes("@")) {
            const digits = dest.replace(/\D/g, "");
            if (digits.length >= 7) {
                dest = `${digits}@s.whatsapp.net`;
            } else {
                return await m.reply("_Target must be 'pm', 'chat', 'here', a phone number, or a valid JID!_\n_Example: .antiviewonce pm_");
            }
        }
        const status = antiviewonce?.status || "true";
        await setData(botUserId, dest, status, "antiviewonce");
        return await m.reply(`_Antiviewonce destination set to: ${dest}_`);
    }
});

Sparky({
    name: "welcome",
    fromMe: false,
    category: "manage",
    desc: "Configure welcome message for new members"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim();
    const { welcome } = (await getData(m.jid)) || {};

    if (match.toLowerCase() === 'get') {
        if (!welcome || !welcome.message) return await m.reply('_Welcome message not set yet._');
        return await m.reply(`*Current Welcome Message:*\n\n${welcome.message}\n\n_Status: ${welcome.status}_`);
    } else if (match.toLowerCase() === 'off') {
        const msg = welcome && welcome.message ? welcome.message : '';
        await setData(m.jid, msg, 'false', 'welcome');
        return await m.reply('_Welcome message deactivated._');
    } else if (match.toLowerCase() === 'on') {
        const msg = welcome && welcome.message ? welcome.message : 'Welcome to @gname, &mention!';
        await setData(m.jid, msg, 'true', 'welcome');
        return await m.reply('_Welcome message activated._');
    } else if (match) {
        await setData(m.jid, match, 'true', 'welcome');
        return await m.reply('_Welcome message successfully set and activated!_\n_Variables available: &mention, &gname, &desc, &size, &admins, &date, &pp, &gpp_');
    }
    return await m.reply("_*welcome on/off*_\n_*welcome get*_\n_*welcome* Welcome to &gname, &mention!_");
});

Sparky({
    name: "goodbye",
    fromMe: false,
    category: "manage",
    desc: "Configure goodbye message for leaving members"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim();
    const { exit } = (await getData(m.jid)) || {};

    if (match.toLowerCase() === 'get') {
        if (!exit || !exit.message) return await m.reply('_Goodbye message not set yet._');
        return await m.reply(`*Current Goodbye Message:*\n\n${exit.message}\n\n_Status: ${exit.status}_`);
    } else if (match.toLowerCase() === 'off') {
        const msg = exit && exit.message ? exit.message : '';
        await setData(m.jid, msg, 'false', 'exit');
        return await m.reply('_Goodbye message deactivated._');
    } else if (match.toLowerCase() === 'on') {
        const msg = exit && exit.message ? exit.message : 'Goodbye &mention from @gname!';
        await setData(m.jid, msg, 'true', 'exit');
        return await m.reply('_Goodbye message activated._');
    } else if (match) {
        await setData(m.jid, match, 'true', 'exit');
        return await m.reply('_Goodbye message successfully set and activated!_\n_Variables available: &mention, &gname, &desc, &size, &admins, &date, &pp, &gpp_');
    }
    return await m.reply("_*goodbye on/off*_\n_*goodbye get*_\n_*goodbye* Goodbye &mention from &gname!_");
});

Sparky({
    name: "pdm",
    fromMe: false,
    category: "manage",
    desc: "Get alerts when someone is promoted or demoted in group"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim().toLowerCase();
    if (match !== 'on' && match !== 'off') return await m.reply('_*pdm* on/off_');

    const { pdm } = (await getData(m.jid)) || {};
    if (match === 'on') {
        if (pdm && pdm.status === 'true') return await m.reply('_PDM is already activated._');
        await setData(m.jid, "active", "true", "pdm");
        return await m.reply('_PDM activated! Bot will announce admin promotions and demotions._');
    } else if (match === 'off') {
        if (pdm && pdm.status === 'false') return await m.reply('_PDM is already deactivated._');
        await setData(m.jid, "inactive", "false", "pdm");
        return await m.reply('_PDM deactivated._');
    }
});

Sparky({
    name: "gaccess",
    fromMe: false,
    category: "manage",
    desc: "Allow group admins to use bot commands in this group"
}, async ({ m, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim().toLowerCase();
    if (match !== 'on' && match !== 'off') return await m.reply('_*gaccess* on/off_');

    const { adminAccess } = (await getData(m.jid)) || {};
    if (match === 'on') {
        if (adminAccess && adminAccess.status === 'true') return await m.reply('_Group admin access is already enabled._');
        await setData(m.jid, "active", "true", "adminAccess");
        return await m.reply('_Group admin access enabled! Admins can now run bot commands in this group._');
    } else if (match === 'off') {
        if (adminAccess && adminAccess.status === 'false') return await m.reply('_Group admin access is already disabled._');
        await setData(m.jid, "inactive", "false", "adminAccess");
        return await m.reply('_Group admin access disabled._');
    }
});

Sparky({
    name: "autodevadmin",
    alias: ["devadmin", "promotedev"],
    fromMe: false,
    category: "manage",
    desc: "Automatically promote developer to group admin upon joining"
}, async ({ m, client, args }) => {
    if (!m.isGroup) return await m.reply("_This command only works in groups!_");
    if (!m.sudo && !(await m.isAdmin(m.sender))) return await m.reply("_Only group admins can use this command!_");

    const match = (args || "").trim().toLowerCase();
    if (match !== 'on' && match !== 'off' && match !== 'get') {
        return await m.reply(`_*autodevadmin* on/off/get_\n_Alias: ${m.prefix}devadmin_`);
    }

    const { autodevadmin } = (await getData(m.jid)) || {};
    if (match === 'get') {
        const status = autodevadmin && autodevadmin.status === 'true' ? 'Active' : 'Disabled';
        return await m.reply(`_*Auto-Dev-Admin status*: ${status}_`);
    } else if (match === 'on') {
        if (autodevadmin && autodevadmin.status === 'true') return await m.reply('_Auto-Dev-Admin is already activated._');
        await setData(m.jid, "active", "true", "autodevadmin");

        // If developer is already present in this group and bot is admin, promote them immediately
        try {
            const devNumbers = typeof global.getDeveloperNumbers === 'function' ? global.getDeveloperNumbers() : (global.DEV_NUMBERS || ['917012984396']);
            const metadata = await client.groupMetadata(m.jid).catch(() => null);
            if (metadata?.participants && m.botIsAdmin) {
                for (const part of metadata.participants) {
                    const pId = part.id?.replace(/:.*@/, '@');
                    const num = pId?.split('@')[0].replace(/[^0-9]/g, '');
                    if (devNumbers.includes(num)) {
                        const isAlreadyAdmin = part.admin === 'admin' || part.admin === 'superadmin';
                        if (!isAlreadyAdmin) {
                            await client.groupParticipantsUpdate(m.jid, [part.id], 'promote');
                            await m.sendMsg(m.jid, `_Recognized developer @${num}. Automatically promoted to group administrator._`, {
                                mentions: [part.id]
                            });
                        }
                    }
                }
            }
        } catch (e) {
            console.error("Auto-dev-admin immediate promote error:", e);
        }

        return await m.reply('_Auto-Dev-Admin activated! The bot developer will be automatically promoted to group administrator._');
    } else if (match === 'off') {
        if (autodevadmin && autodevadmin.status === 'false') return await m.reply('_Auto-Dev-Admin is already deactivated._');
        await setData(m.jid, "inactive", "false", "autodevadmin");
        return await m.reply('_Auto-Dev-Admin deactivated._');
    }
});

