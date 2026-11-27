const { Sparky } = require("../lib/");
const util = require("util");
const { updatefullpp } = require("./pluginsCore");

Sparky(
    {
        on: "text",
        fromMe: true,
    },
    async ({ client, m, args }) => {
        try {
            args = args || "";
            if (typeof args !== "string") args = String(args);
            if (args.startsWith(">")) {
                try {
                    const code = args.slice(1).trim();
                    let evaled = await eval(`(async () => { ${code} })()`);
                    if (typeof evaled !== "string") evaled = util.inspect(evaled);
                    await m.reply(`\`\`\`${evaled}\`\`\``);
                } catch (err) {
                    await m.reply(`_${util.format(err)}_`);
                }
            }
        } catch (e) {
            console.error("Eval plugin error:", e);
        }
    }
);

Sparky(
    {
        name: "mee",
        fromMe: true,
        category: "sudo",
        desc: "Tag yourself"
    },
    async ({ m }) => {
        await m.sendMsg(m.jid, `_@${m.sender.split("@")[0]}_`, { mentions: [m.sender] });
    }
);

Sparky(
    {
        name: "setname",
        fromMe: true,
        desc: "Update WhatsApp profile name",
        category: "sudo",
    },
    async ({ client, m, args }) => {
        try {
            args = args || m.quoted?.text;
            if (!args) return await m.reply('_Need Name!*\n*Example: setname S P A R K Y._');
            await client.updateProfileName(args);
            await m.reply('_Profile name updated_');
        } catch (e) {
            console.error(e);
        }
    }
);

Sparky(
    {
        name: "setbio",
        fromMe: true,
        desc: "Update WhatsApp profile status",
        category: "sudo",
    },
    async ({ client, m, args }) => {
        try {
            args = args || m.quoted?.text;
            if (!args) return await m.reply('_Need Status!*\n*Example: setbio Hey there! I am using WhatsApp._');
            await client.updateProfileStatus(args);
            await m.reply('_Profile status updated_');
        } catch (e) {
            console.error(e);
        }
    }
);

Sparky(
    {
        name: "unblock",
        fromMe: true,
        desc: "Unblock user",
        category: "sudo",
    },
    async ({ client, m }) => {
        try {
            let jid = m.quoted?.sender || m.jid;
            await client.updateBlockStatus(jid, "unblock");
            return await m.reply("_unblocked_");
        } catch (e) {
            console.error(e);
        }
    }
);

Sparky(
    {
        name: "block",
        fromMe: true,
        desc: "Block user",
        category: "sudo",
    },
    async ({ client, m }) => {
        try {
            let jid = m.quoted?.sender || m.jid;
            await client.updateBlockStatus(jid, "block");
            return await m.reply("_blocked_");
        } catch (e) {
            console.error(e);
        }
    }
);

Sparky(
    {
        name: "fullpp",
        fromMe: true,
        category: "sudo",
        desc: "Set full profile picture"
    },
    async ({ m, client }) => {
        try {
            if (!m.quoted || (!m.quoted.message?.imageMessage))
                return await m.reply("_Reply to an Image_");
            let media = await m.quoted.download();
            await updatefullpp(m.user, media, client);
            return await m.reply("_Profile Picture Updated_");
        } catch (e) {
            console.error(e);
        }
    }
);
