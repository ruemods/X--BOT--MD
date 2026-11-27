const fs = require("fs");
const dotenv = require("dotenv");

function toBool(value) {
	return value === "true";
}

if (fs.existsSync("config.env")) {
	dotenv.config({
		path: "./config.env"
	});
}

module.exports = {
	VERSION: require("./package.json").version,
	ALLOWED_CALLS: process.env.ALLOWED_CALLS || "",
	ALWAYS_ONLINE: toBool(process.env.ALWAYS_ONLINE || "false"),
	BGMBOT: toBool(process.env.BGMBOT || "false"),
	BGM_GIST_URL: process.env.BGM_GIST_URL || "",
	API: "https://api-aswin-sparky.koyeb.app",
	AUDIO_DATA: process.env.AUDIO_DATA || "X BOT MD;ASWIN SPARKY;https://files.catbox.moe/ttdne9.jpg",
	AUTO_STATUS_VIEW: toBool(process.env.AUTO_STATUS_VIEW || "flase"),
	BOT_INFO: process.env.BOT_INFO || "X-BOT-MD;ASWIN SPARKY;https://url.aswinsparky.qzz.io/xbotmd.jpg",
	CALL_BLOCK: toBool(process.env.CALL_BLOCK || "false"),
	CALL_BLOCK_MSG: process.env.CALL_BLOCK_MSG || "_Calls are not allowed. Please don’t call again!._",
	DISABLE_PM: toBool(process.env.DISABLE_PM || "false"),
	GROQ_API_KEY: process.env.GROQ_API_KEY || "",
	GROQ_MODEL: process.env.GROQ_MODEL || "openai/gpt-oss-20b",
	CHATBOT_MAX_HISTORY: parseInt(process.env.CHATBOT_MAX_HISTORY || "10", 10),
	CHATBOT_MAX_TOKENS: parseInt(process.env.CHATBOT_MAX_TOKENS || "500", 10),
	CHATBOT_COOLDOWN: parseInt(process.env.CHATBOT_COOLDOWN || "2000", 10),
	CHATBOT_MAX_CONCURRENT_REQUESTS: parseInt(process.env.CHATBOT_MAX_CONCURRENT_REQUESTS || "3", 10),
	CHATBOT_PRIVATE_ENABLED: toBool(process.env.CHATBOT_PRIVATE_ENABLED || "false"),
	CHATBOT_GROUP_ENABLED: toBool(process.env.CHATBOT_GROUP_ENABLED || "false"),
	HANDLERS: (process.env.HANDLERS || process.env.HANDLER || process.env.PREFIX || ".").trim(),
	HEROKU_API_KEY: process.env.HEROKU_API_KEY || "",
	HEROKU_APP_NAME: process.env.HEROKU_APP_NAME || "",
	KOYEB_API_KEY: process.env.KOYEB_API_KEY || process.env.KOYEB_KEY || "",
	KOYEB_SERVICE_NAME: process.env.KOYEB_SERVICE_NAME || process.env.KOYEB_APP_NAME || process.env.KOYEB_NAME || "",
	RENDER_API_KEY: process.env.RENDER_API_KEY || process.env.RENDER_KEY || "",
	RENDER_APP_NAME: process.env.RENDER_APP_NAME || process.env.RENDER_NAME || "",
	LANGUAGE: process.env.LANGUAGE || "english",
	LOGS: toBool(process.env.LOGS || "false"),
	MENU_FONT: process.env.MENU_FONT || "tiny", // randomStyle, listall, strikeThrough, wingdings, vaporwave, typewriter, analucia, tildeStrikeThrough, underline, doubleUnderline, slashThrough, sparrow, heartsBetween, arrowBelow, crossAboveBelow, creepify, bubbles, mirror, squares, roundsquares, flip, tiny, createMap, serif_I, manga, ladybug, runes, serif_B, serif_BI, serif_I, fancy1, fancy2, fancy3, fancy4, fancy5, fancy6, fancy7, fancy8, fancy9, fancy10, fancy11, fancy12, fancy13, fancy14, fancy15, fancy16, fancy17, fancy18, fancy19, fancy20, fancy21, fancy22, fancy23, fancy24, fancy25, fancy26, fancy27, fancy28, fancy29, fancy30, fancy31, fancy32, fancy33 // randomStyle, listall, strikeThrough, wingdings, vaporwave, typewriter, analucia, tildeStrikeThrough, underline, doubleUnderline, slashThrough, sparrow, heartsBetween, arrowBelow, crossAboveBelow, creepify, bubbles, mirror, squares, roundsquares, flip, tiny, createMap, serif_I, manga, ladybug, runes, serif_B, serif_BI, serif_I, fancy1, fancy2, fancy3, fancy4, fancy5, fancy6, fancy7, fancy8, fancy9, fancy10, fancy11, fancy12, fancy13, fancy14, fancy15, fancy16, fancy17, fancy18, fancy19, fancy20, fancy21, fancy22, fancy23, fancy24, fancy25, fancy26, fancy27, fancy28, fancy29, fancy30, fancy31, fancy32, fancy33
	PORT: process.env.PORT || 8080,
	PING: process.env.PING || "Latency",
	READ_MESSAGES: toBool(process.env.READ_MESSAGES || "false"),
	REJECT_CALL: toBool(process.env.REJECT_CALL || "true"),
	REJECT_CALL_TXT: process.env.REJECT_CALL_TXT || "false",
	REJECT_CALL_MSG: process.env.REJECT_CALL_MSG || "_Calls are not allowed. Please don’t call again!._",
	SESSION_ID: process.env.SESSION_ID || "",
	START_MSG: toBool(process.env.START_MSG || "true"),
	STICKER_DATA: process.env.STICKER_DATA || `X BOT MD;ASWIN SPARKY`,
	SUDO: process.env.SUDO || "917012984396",
	WORK_TYPE: process.env.WORK_TYPE || "public",
	STATUS_REPLY: toBool(process.env.STATUS_REPLY || "false"),
	STATUS_REPLY_MSG: process.env.STATUS_REPLY_MSG || "Nice Status Brother 🦫✨",
	STATUS_REACTION: toBool(process.env.STATUS_REACTION || "false"),
	STATUS_REACTION_EMOJI: process.env.STATUS_REACTION_EMOJI || "🍉,🍓,🎀,💀,💗,📍,🔪,🛒,☠️,🐍,👍🏻",
	WARN_COUNT: process.env.WARN_COUNT || "3",
	WELCOME_MSG: process.env.WELCOME_MSG || "Welcome to @gname, &mention!",
	GOODBYE_MSG: process.env.GOODBYE_MSG || "Goodbye &mention from @gname!",
	ANTILINK_MSG: process.env.ANTILINK_MSG || "_Links are not allowed in this group!_",
	ANTIWORD_MSG: process.env.ANTIWORD_MSG || "_Restricted words are not allowed!_",
	ANTIBOT_MSG: process.env.ANTIBOT_MSG || "_Bots are not allowed in this group!_",
	ALIVE_DATA: process.env.ALIVE_DATA || "",
	TIMEZONE: process.env.TIMEZONE || "Asia/Kolkata",
	TGTOKEN: process.env.TGTOKEN || "",
	WA_BROWSER: process.env.WA_BROWSER || "",
	STICKER_PACKNAME: process.env.STICKER_PACKNAME || process.env.STICKER_DATA || "X BOT MD;ASWIN SPARKY",
	YT_COOKIE: process.env.YT_COOKIE || "",
	MAX_YT_DURATION: process.env.MAX_YT_DURATION || "4h",
	MAX_YT_SIZE: process.env.MAX_YT_SIZE || "250MB",
	YT_PROFILES_URL: process.env.YT_PROFILES_URL || "",
	AUTODL: toBool(process.env.AUTODL || "false"),
	AUTODL_ALL_GROUPS: toBool(process.env.AUTODL_ALL_GROUPS || "false"),
	AUTODL_ALL_DMS: toBool(process.env.AUTODL_ALL_DMS || "false")
};
