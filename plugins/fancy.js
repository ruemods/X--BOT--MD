const { Sparky, isPublic } = require("../lib");
const { fancy } = require("./pluginsCore");

Sparky(
    {
        name: "fancy",
        fromMe: isPublic,
        category: "converters",
        desc: "Fancy Text Generator",
    },
    async ({ m, args }) => {
        const fancyText = m.quoted?.text || '';
        const isArgsString = typeof args === 'string';
        const idMatch = isArgsString ? args.match(/\d+/g) : null;
        const id = idMatch ? parseInt(idMatch[0]) : null;

        if ((!isArgsString || args.trim() === '') && !fancyText) {
            return await m.reply(
                '\n*Fancy text*\n\n*Example:*\n*Reply to a text and type: fancy 7*\n*or*\n*fancy hello 5*\n\n' +
                String.fromCharCode(8206).repeat(4001) +
                fancy.list('Text here', fancy)
            );
        }

        if (!id || !fancy[id - 1]) {
            return await m.reply(fancy.list(args, fancy));
        }

        try {
            const selectedStyle = fancy[id - 1];
            const inputText = fancyText || args.replace(id.toString(), '').trim();

            return await m.reply(fancy.apply(selectedStyle, inputText));
        } catch (e) {
            return await m.reply(`_Error:_\n_${e}_`);
        }
    }
);
