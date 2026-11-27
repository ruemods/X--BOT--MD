const { Sparky, commands, isCommandDisabled, setCommandDisabled, getDisabledCommands, setData } = require('../lib');
const { getJson } = require('./pluginsCore');

Sparky({
    name: "pair",
    fromMe: true,
    category: "misc",
    desc: "Get WhatsApp pairing code",
},
    async ({ m, args }) => {
        try {
            if (!args) {
                return await m.reply("_Example : .pair 917012984396_");
            }
            const pair = await getJson(`https://x-bot-md-qr.koyeb.app/code?number=${args}`);
            if (!pair || !pair.code) {
                return await m.reply("_Failed to retrieve pairing code. Please check the phone number and try again._");
            }
            const pairingCode = pair.code;
            await m.reply(
                `_*PAIR CODE:* ${pairingCode}_\n\n` +
                `_*How to Link:*_\n` +
                `_1. Open WhatsApp on your phone._\n` +
                `_2. Go to Settings > Linked Devices._\n` +
                `_3. Tap Link a Device then Link with Phone._\n` +
                `_4. Enter the pair code above._\n` +
                `_5. Alternatively, tap the WhatsApp notification sent to your phone._\n\n` +
                `_*Code expires in 2 minutes!*_`
            );
            await m.reply(`${pairingCode}`);
        } catch (error) {
            console.error(error);
            await m.reply("_An error occurred. Please try again later._");
        }
    });

async function getRepoInfo(m) {
    const data = await getJson('https://api.github.com/repos/Aswin-Sparky/XBOTMD');
    const repoInfo =
        `_*BOT REPOSITORY*_\n\n` +
        `• _*Name:* ${data.name}_\n` +
        `• _*Stars:* ${data.stargazers_count}_\n` +
        `• _*Forks:* ${data.forks_count}_\n` +
        `• _*GitHub Link:* https://github.com/Aswin-Sparky/XBOTMD_\n\n` +
        `_Hey ${m.pushName || 'there'}! Don't forget to star and fork my repository!_`;
    return m.reply(repoInfo);
}

Sparky({
    name: "repo",
    fromMe: true,
    category: "misc",
    desc: "Get bot repository details",
},
    async ({ m }) => {
        return await getRepoInfo(m);
    });

Sparky({
    name: "sc",
    fromMe: true,
    category: "misc",
    desc: "Get bot source code details",
},
    async ({ m }) => {
        return await getRepoInfo(m);
    });

Sparky(
    {
        name: "toggle",
        fromMe: true,
        category: "manage",
        desc: "To toggle commands on/off (enable/disable)",
    },
    async ({ m, args }) => {
        const match = (args || "").trim().toLowerCase();
        if (!match) {
            return await m.reply(`_Example: ${m.prefix}toggle img_\n\n_(This will disable .img command)_`);
        }

        const validCmd = commands.find(
            (c) =>
                (c.cmdName && c.cmdName.toLowerCase() === match) ||
                (Array.isArray(c.alias) && c.alias.map((a) => a.toLowerCase()).includes(match))
        );
        const targetName = validCmd ? (validCmd.cmdName || match).toLowerCase() : match;

        if (!validCmd && match !== "toggle") {
            return await m.reply(`_${m.prefix}${match} is not a valid command!_`);
        }

        if (targetName === "toggle") {
            return await m.reply("_You cannot disable the toggle command itself!_");
        }

        if (!isCommandDisabled(targetName)) {
            setCommandDisabled(targetName, true);
            const allDisabled = getDisabledCommands().join(",");
            await setData("bot", allDisabled, "true", "DISABLED_COMMANDS");
            return await m.reply(
                `_Successfully turned off \`${m.prefix}${targetName}\` command_\n_Use ${m.prefix}toggle ${targetName} to enable this command back_`
            );
        } else {
            setCommandDisabled(targetName, false);
            const allDisabled = getDisabledCommands().join(",");
            await setData("bot", allDisabled, "true", "DISABLED_COMMANDS");
            return await m.reply(`_Successfully turned on \`${m.prefix}${targetName}\` command_`);
        }
    }
);

