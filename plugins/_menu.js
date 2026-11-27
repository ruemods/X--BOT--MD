const {
    Sparky,
    commands,
    isPublic
} = require("../lib");
const config = require("../config.js");
const { detectPlatform } = require("./pluginsCore/utils");
const font = require("@viper-x/fancytext");
const more = String.fromCharCode(8206);
const readMore = more.repeat(4001);

const style = (text) => {
    if (!text) return "";
    const fn = font[config.MENU_FONT];
    if (typeof fn === "function") {
        try {
            return fn(text);
        } catch (e) {
            return text;
        }
    }
    return text;
};

const getCommandName = (command) => {
    if (command.cmdName) return command.cmdName.trim();
    if (typeof command.name === 'string') {
        return command.name.split(/[\s\(\?\:\,\/]/)[0].trim();
    }
    if (typeof command.pattern === 'string') {
        return command.pattern.split(/[\s\(\?\:\,\/]/)[0].trim();
    }
    if (command.name instanceof RegExp) {
        const cleaned = command.name.source
            .replace(/^\^?\\s\*/, '')
            .replace(/^\[[^\]]+\]\\s\*/, '')
            .replace(/^\S\\s\*/, '')
            .replace(/^\^/, '');
        const match = cleaned.match(/([a-zA-Z0-9_\u00A0-\uFFFF-]+)/);
        if (match) return match[1].trim();
    }
    return '';
};

const SERVER = detectPlatform();

function detectMenuType(botInfo, configuredType) {
    const botParts = (botInfo || "").split(";");
    const mediaUrl = (botParts[2] || "").trim();
    const userChoice = (configuredType || "auto").toLowerCase().trim();
    const hasValidUrl = Boolean(mediaUrl && /^https?:\/\/\S+/i.test(mediaUrl));

    if (userChoice === 'text') return 'text';
    if (['image', 'video'].includes(userChoice)) {
        return hasValidUrl ? userChoice : 'text';
    }

    if (!hasValidUrl) {
        return 'text';
    }

    const cleanUrl = mediaUrl.split('?')[0].split('#')[0].toLowerCase();

    // If link ends with or contains video extension (mp4, mb4, mov, webm, mkv) -> video
    if (/\.(mp4|mb4|m4v|mkv|mov|webm)$/i.test(cleanUrl) || /\b(mp4|mb4|video)\b/i.test(cleanUrl)) {
        return 'video';
    }

    // If link ends with or contains image extension (jpg, jpeg, png, webp, etc.) -> image
    if (/\.(jpg|jpeg|png|webp|gif|avif|bmp|svg)$/i.test(cleanUrl) || /\b(jpg|jpeg|png|image)\b/i.test(cleanUrl)) {
        return 'image';
    }

    if (/\.(mp4|mb4)/i.test(mediaUrl)) {
        return 'video';
    }

    return 'image';
}

Sparky({
    name: "menu",
    category: "misc",
    fromMe: isPublic,
    desc: "List all available commands"
}, async ({
    client,
    m,
    args
}) => {
    try {
        const botParts = (config.BOT_INFO || "X-BOT-MD;ASWIN SPARKY;https://url.aswinsparky.qzz.io/xbotmd.jpg").split(";");
        const botName = (botParts[0] || "X-BOT-MD").trim();
        const botOwner = (botParts[1] || "ASWIN SPARKY").trim();
        const botThumb = (botParts[2] || "").trim();

        if (args) {
            const query = args.trim().toLowerCase();
            const cleanQuery = query.replace(/^[^\w\s]+/, '');
            for (let i of commands) {
                const cmdName = (getCommandName(i) || '').toLowerCase();
                const matchesName = cmdName && (cmdName === query || cmdName === cleanQuery);
                const matchesRegex = i.name instanceof RegExp && (i.name.test(args) || i.name.test((m.prefix || '.') + cleanQuery));
                if (matchesName || matchesRegex) {
                    return await m.reply(style(`• _*Command:* ${cmdName || cleanQuery}_\n• _*Description:* ${(i.desc || 'No description').toLowerCase()}_`));
                }
            }
            return await m.reply(style("_oops command not found_"));
        } else {
            let [date, time] = new Date().toLocaleString("en-IN", {
                timeZone: config.TIMEZONE || "Asia/Kolkata"
            }).split(",");

            const uptimeStr = typeof m.uptime === 'function' ? await m.uptime() : 'N/A';

            let cmnd = [];
            let type = [];
            const seen = new Set();

            for (const command of commands) {
                if (command.dontAddCommandList) continue;
                const cmdName = getCommandName(command);
                if (!cmdName) continue;

                const category = (command.category || command.type || "misc").toLowerCase();
                const key = `${category}:${cmdName.toLowerCase()}`;
                if (seen.has(key)) continue;
                seen.add(key);

                cmnd.push({
                    Sparky: cmdName,
                    category: category
                });
                if (!type.includes(category)) type.push(category);
            }

            let menu = `╭━━━〔${botName.toLowerCase()}〕━━>
┃╭━━━━━━━━━━━━━◉
┃┃•  owner : ${botOwner.toLowerCase()}
┃┃•  mode : ${(config.WORK_TYPE || "public").toLowerCase()}
┃┃•  prefix : ${m.prefix || "."}
┃┃•  platform : ${SERVER}
┃┃•  date : ${(date || '').trim()}
┃┃•  time : ${(time || '').trim()}
┃┃•  uptime : ${uptimeStr}
┃┃•  plugins : ${cmnd.length}
┃╰━━━━━━━━━━━━━◉
╰━━━━━━━━━━━━━>\n ${readMore}\n\n`;

            type.sort().forEach((cmmd) => {
                menu += `╭━━━>
┠┌─⭓『 *${cmmd.toUpperCase()}* 』\n`;
                let comad = cmnd.filter(({ category }) => category == cmmd);
                comad.sort((a, b) => a.Sparky.localeCompare(b.Sparky));
                comad.forEach(({ Sparky }) => {
                    menu += `┃│• ${Sparky}\n`;
                });
                menu += `┃└─⭓\n`;
                menu += `╰━━━━>\n`;
            });

            const senderNum = (m.sender || "").split('@')[0] || "user";
            let sperky = {
                "key": {
                    "participants": "0@s.whatsapp.net",
                    "remoteJid": "status@broadcast",
                    "fromMe": false,
                    "id": "Hey!"
                },
                "message": {
                    "contactMessage": {
                        "displayName": botName,
                        "vcard": `BEGIN:VCARD\nVERSION:3.0\nN:Sy;Bot;;;\nFN:y\nitem1.TEL;waid=${senderNum}:${senderNum}\nitem1.X-ABLabel:Ponsel\nEND:VCARD`
                    }
                },
                "participant": "0@s.whatsapp.net"
            };

            const menuType = detectMenuType(config.BOT_INFO, config.MENU_TYPE);
            switch (menuType) {
                case 'image': {
                    try {
                        return await m.sendFromUrl(botThumb, { caption: style(menu) });
                    } catch (e) {
                        return await client.sendMessage(m.jid, { text: style(menu) }, { quoted: sperky });
                    }
                }
                case 'video': {
                    try {
                        return await client.sendMessage(
                            m.jid,
                            {
                                video: { url: botThumb },
                                caption: style(menu),
                                gifPlayback: true
                            },
                            { quoted: sperky }
                        );
                    } catch (e) {
                        return await client.sendMessage(m.jid, { text: style(menu) }, { quoted: sperky });
                    }
                }
                case 'text':
                default: {
                    return await client.sendMessage(m.jid, {
                        text: style(menu)
                    }, {
                        quoted: sperky
                    });
                }
            }
        }
    } catch (e) {
        console.error("Error in menu command:", e);
    }
});
