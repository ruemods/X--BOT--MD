const utils = require("./utils");
const validation = require("./validation");
const messageHelpers = require("./messageHelpers");
const ffmpeg = require("./ffmpeg");
const media = require("./media");
const audio = require("./audio");
const converters = require("./converters");
const language = require("./language");
const fancy = require("./fancy");
const misc = require("./misc");
const appClient = require("./app");
const ytAuth = require("./youtubeAuth");
const ytEngine = require("./youtubeEngine");
const ytHelpers = require("./youtube");
const ytdlp = require("./ytdlp");
const groupHelpers = require("./group");
const bgmService = require("./bgm");
const pluginInstaller = require("./pluginInstaller");
const gisHelper = require("./gis");
const aiTtsHelper = require("./aiTts");

module.exports = {
  ...utils,
  ...validation,
  ...messageHelpers,
  ...ffmpeg,
  ...media,
  ...audio,
  ...converters,
  ...language,
  ...misc,
  ...groupHelpers,
  ...ytdlp,
  ...bgmService,
  ...pluginInstaller,
  ...gisHelper,
  ...aiTtsHelper,
  fancy,
  appClient,
  ytAuth,
  ytEngine,
  ytHelpers,
  bgmService,
};
