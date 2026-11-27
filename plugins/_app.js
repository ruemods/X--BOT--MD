const {Sparky, setData} = require('../lib');
const {getString} = require('./pluginsCore');
const appClient = require('./pluginsCore/app.js');
const app = new appClient();
const simpleGit = require('simple-git');
const git = simpleGit();
const {exec} = require("child_process");
const config = require("../config")
const lang = getString('app');


Sparky({
      name: "update",
      fromMe: true,
      desc: "Update",
      category: "app",
  },
  async ( { args, m }) => {
      await git.fetch();
      var commits = await git.log(['main' + "..origin/" + 'main']);
      let message = "*_New updates available!_*\n\n";
      commits["all"].map((e, i) =>
          message += "```" + `${i + 1}. ${e.message}\n[${e.date.substring(0, 10)}]\n` + "```"
      );

      if (args) {
            switch (args) {
                        case 'now': {
                              if(commits.total === 0) return await m.reply("```Bot is up-to-date!```");
                              await m.reply('_*Updating...*_');
          await app.update();
            const interval = setInterval(async () => {
                  const status = await app.deploymentInfo()
                  if(status === 'STARTING') {
                        await m.reply("_*Bot updated!*_\n_Restarting..._");
                        clearInterval(interval);
                  }
            }, 5000)
                              break;
                        }
            default: {
                  
            }
            }
            return;
      }
        return await m.reply(commits.total !== 0 ? message + `\n_Use '${m.prefix}update now' to update the bot._` : "```Bot is up-to-date!```");
  }
);

Sparky({
      name: "platform",
      fromMe: true,
      desc: "Show current deployment platform",
      category: "app",
  },
  async ({ m }) => {
      return await m.reply(`_*Platform Information*_\n\n• _*Server:* ${app.platform}_`);
 });

Sparky({
      name: "restart",
      fromMe: true,
      desc: lang.RESTART_DESC,
      category: "app",
  },
  async ( {
        m
  }) => {
      await m.reply(lang.RESTARTING);
      exec("pm2 restart X-BOT-MD", async (error, stdout, stderr) => {
      if (error) {
            return await m.reply(`Error: ${error}`);
      } 
      return;
    });
 });


Sparky({
		name: "setvar",
		fromMe: true,
		desc: lang.SETVAR_DESC,
		category: "app",
	},
	async ({
		m,
		args
	}) => {
		if (!args) return await m.reply(lang.SETVAR_ALERT.replace("{}", m.prefix));
		const [key, value] = args.split("=");
		const setVariable = await app.setVar(key.trim().toUpperCase(), value.trim());
		return await m.reply(setVariable ? lang.SETVAR_SUCCESS.replace("{}", key.trim().toUpperCase()).replace("{}", value.trim()) : lang.SETVAR_FAILED);
	});


Sparky({
		name: "delvar",
		fromMe: true,
		desc: lang.DELVAR_DESC,
		category: "app",
	},
	async ({
		m,
		args
	}) => {
		if (!args) return await m.reply(lang.DELVAR_ALERT.replace("{}", m.prefix));
		const delVariable = await app.deleteVar(args.trim().toUpperCase());
		return await m.reply(delVariable ? lang.DELVAR_SUCCESS.replace("{}", args.trim().toUpperCase()) : lang.DELVAR_NOTFOUND.replace("{}", args.trim().toUpperCase()));
	});


Sparky({
		name: "getvar",
		fromMe: true,
		desc: lang.GETVAR_DESC,
		category: "app",
	},
	async ({
		m,
		args
	}) => {
		if (!args) return await m.reply(lang.GETVAR_ALERT.replace("{}", m.prefix));
		const getVariables = await app.getVars();
		const vars = getVariables.find(i => i.key === args.toUpperCase());
		return await m.reply(`_${vars.key}: ${vars.value}_`);
	});
	
	
Sparky({
		name: "getallvars",
		fromMe: true,
		desc: lang.GETALLVARS_DESC,
		category: "app",
	},
	async ({
		m
	}) => {
		const getVariables = await app.getVars();
		const vars = getVariables.map((e, i)=> `\`\`\`${i + 1}. ${e.key}: ${e.value}\`\`\``).join('\n');
		return await m.reply(vars);
	});


Sparky({
	name: "mode",
	fromMe: true,
	desc: "Change bot mode to public or private",
	category: "app",
},
async ({ m, args }) => {
	const newMode = (args || "").toLowerCase().trim();
	if (newMode === "public" || newMode === "private") {
		config.WORK_TYPE = newMode;
		process.env.WORK_TYPE = newMode;
		try {
			await setData("bot", newMode, "true", "WORK_TYPE");
		} catch (e) {
			console.error("Failed to save WORK_TYPE to database:", e.message);
		}
		try {
			await app.setVar("WORK_TYPE", newMode, m);
		} catch (e) {
			console.error("Failed to setVar WORK_TYPE:", e.message);
		}
		return await m.reply(`_Mode successfully changed to: ${newMode}_`);
	} else {
		return await m.reply(`_*Mode manager*_\n_Current mode: ${config.WORK_TYPE || "public"}_\n_Use .mode public/private_`);
	}
});


const settingsMenu = [
    { title: "Auto read all messages", env_var: "READ_MESSAGES" },
    { title: "Auto status react", env_var: "STATUS_REACTION" },
    { title: "Auto read status updates", env_var: "AUTO_STATUS_VIEW" },
    { title: "Auto reject calls", env_var: "REJECT_CALL" },
    { title: "Always online", env_var: "ALWAYS_ONLINE" },
    { title: "Disable bot in PM", env_var: "DISABLE_PM" },
    { title: "Bot Work type", env_var: "WORK_TYPE" }
];

let settingsContext = null;

Sparky({
    name: "settings",
    fromMe: true,
    desc: "Settings Configuration",
    category: "downloader",
}, async ({ m }) => {
    const menu = settingsMenu.map((e, i) => `_${i + 1}. ${e.title}_`).join("\n");
    const sent = await m.reply(`*_Settings Configuration Menu_*\n\n${menu}\n\n_Reply with a number to continue._`);
    settingsContext = { step: "menu", sender: m.sender, quotedId: sent.key.id };
});

Sparky({
    on: "text",
    fromMe: true,
}, async ({ client, m }) => {
    if (!settingsContext || settingsContext.sender !== m.sender) return;

    if (settingsContext.step === "menu" && m.quoted?.key?.id === settingsContext.quotedId) {
        const selected = settingsMenu[parseInt(m.text) - 1];
        if (!selected) return;

        if (selected.env_var === "WORK_TYPE") {
            const currentMode = (config.WORK_TYPE || "public").toLowerCase().trim();
            const modeOptions = ["public", "private"].map((s, i) => `_${i + 1}. ${s}_`).join("\n");
            const sent = await m.reply(
                `*_${selected.title}_*\n\n_Current mode: ${currentMode}_\n\n_Reply with a number to update the mode._\n\n${modeOptions}`
            );
            settingsContext = { step: "mode", sender: m.sender, quotedId: sent.key.id, title: selected.title, env_var: selected.env_var };
            return;
        }

        const currentStatus = config[selected.env_var] ? "on" : "off";
        const statusOptions = ["on", "off"].map((s, i) => `_${i + 1}. ${s}_`).join("\n");

        const sent = await m.reply(
            `*_${selected.title}_*\n\n_Current status: ${currentStatus}_\n\n_Reply with a number to update the status._\n\n${statusOptions}`
        );

        settingsContext = { step: "status", sender: m.sender, quotedId: sent.key.id, title: selected.title, env_var: selected.env_var };
    }

    else if (settingsContext.step === "mode" && m.quoted?.key?.id === settingsContext.quotedId) {
        const mode = ["public", "private"][parseInt(m.text) - 1];
        if (!mode) return;

        config.WORK_TYPE = mode;
        process.env.WORK_TYPE = mode;
        try { await setData("bot", mode, "true", "WORK_TYPE"); } catch (e) {}
        try { await app.setVar("WORK_TYPE", mode, m); } catch (e) {}

        await m.reply(`_${settingsContext.title} set to: ${mode}._`);
        settingsContext = null;
    }

    else if (settingsContext.step === "status" && m.quoted?.key?.id === settingsContext.quotedId) {
        const status = ["on", "off"][parseInt(m.text) - 1];
        if (!status) return;

        const boolStr = status === "on" ? "true" : "false";
        config[settingsContext.env_var] = status === "on";
        process.env[settingsContext.env_var] = boolStr;
        await app.setVar(settingsContext.env_var, boolStr);

        await m.reply(`_${settingsContext.title} ${status === "on" ? "enabled." : "disabled."}_`);

        settingsContext = null;
    }
});

Sparky({
    name: "setsudo",
    fromMe: true,
    desc: lang.SETSUDO,
    category: "app",
},
async ({ m, args, client }) => {
    let newSudo =
        (m.quoted?.sender?.split("@")[0]) || 
        (m.mentions.length > 0 ? m.mentions[0].split("@")[0] : "") || 
        (args[0] ? args[0] : "");

    if (!newSudo) return await m.reply("_Need reply/mention/number_");

    newSudo = newSudo.replace(/[^0-9]/g, "");

    let oldSudo = config.SUDO?.split(",") || [];
    if (oldSudo.includes(newSudo)) {
        return await m.reply("_User is already a sudo_");
    }

    oldSudo.push(newSudo);
    let setSudo = oldSudo
        .map(x => (typeof x === "number" ? x.toString() : x.replace(/[^0-9]/g, "")))
        .join(",");

    await client.sendMessage(m.jid, {
        text: `_Added @${newSudo} as sudo_`,
        mentions: [`${newSudo}@s.whatsapp.net`],
    });

    await app.setVar("SUDO", setSudo, m);
});

Sparky({
    name: "delsudo",
    fromMe: true,
    desc: "Remove a sudo user",
    category: "app",
},
async ({ m, args, client }) => {
    let delSudo =
        (m.quoted?.sender?.split("@")[0]) ||
        ((m.mentions?.length ?? 0) > 0 ? m.mentions[0].split("@")[0] : "") ||
        (args[0] ? args[0] : "");

    if (!delSudo) return await m.reply("_Need reply/mention/number_");

    delSudo = delSudo.replace(/[^0-9]/g, "");

    let oldSudo = config.SUDO?.split(",") || [];
    if (!oldSudo.includes(delSudo)) {
        return await m.reply("_User is not a sudo_");
    }

    oldSudo = oldSudo.filter(num => num !== delSudo);
    let setSudo = oldSudo.join(",");

    await client.sendMessage(m.jid, {
        text: `_Removed @${delSudo} from sudo_`,
        mentions: [`${delSudo}@s.whatsapp.net`],
    });

    await app.setVar("SUDO", setSudo, m);
});

Sparky({
    name: "getsudo",
    fromMe: true,
    desc: "Show all current sudo users",
    category: "app",
},
async ({ m }) => {
    let sudoList = config.SUDO?.split(",").filter(x => x.trim() !== "") || [];

    if (sudoList.length === 0) {
        return await m.reply("_No sudo users found_");
    }

    let mentionList = sudoList.map(num => `${num}@s.whatsapp.net`);
    let textList = sudoList.map((num, i) => `• _*${i + 1}.* ${num}_`).join("\n");

    await m.reply(`_*Current SUDO Users:*_\n\n${textList}`, {
        mentions: mentionList
    });
});