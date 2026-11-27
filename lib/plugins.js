const config = require("../config.js");
const {
  HANDLERS,
  WORK_TYPE
} = config;

let sparkymon;
if (HANDLERS == "false") {
  sparkymon = '^';
} else {
  sparkymon = HANDLERS;
}
let aswin;
if (HANDLERS.split('').length > 0x1 && HANDLERS.split('')[0x0] === HANDLERS.split('')[0x1]) {
  aswin = HANDLERS;
} else {
  if (/[-!$%^&*()_+|~=`{}\[\]:";'<>?,.\/]/.test(sparkymon) && sparkymon !== '^') {
    aswin = '^' + '[' + sparkymon + ']';
  } else {
    aswin = sparkymon;
  }
}
if (config.MULTI_HANDLERS && aswin.includes('^[')) {
  aswin = aswin + '?';
}

const commands = [];
function Sparky(info, func) {
  const infos = { ...info };

  const patternVal = info.pattern || info.name;
  if (patternVal) {
    if (patternVal instanceof RegExp) {
      infos.name = patternVal;
    } else if (typeof patternVal === 'string') {
      if (patternVal.includes('(?:') || patternVal.includes('(.*)')) {
        infos.name = new RegExp(`${aswin}\\s*${patternVal}`, "is");
      } else {
        infos.name = new RegExp(`${aswin}\\s*${patternVal}\\s*(?!\\S)([\\s\\S]*)$`, "is");
      }
    }
  }

  // Explicit command name for menu and command lookup
  const originalName = info.name || info.pattern;
  if (typeof originalName === 'string') {
    infos.cmdName = originalName.split(/[\s\(\?\:\,\/]/)[0].trim();
  } else if (originalName instanceof RegExp) {
    const cleaned = originalName.source.replace(/^\^\s*(\\s\*)?(\[[^\]]*\]|\S)?(\\s\*)?/, '');
    const match = cleaned.match(/([a-zA-Z0-9_\u00A0-\uFFFF-]+)/);
    infos.cmdName = match ? match[1] : '';
  }

  if (info['on'] === undefined && infos.name === undefined) {
    infos.on = 'message';
  }

  // Explicit owner-only commands (e.g. eval, settings, restart, setvar, sudo, mode)
  // General commands use `fromMe: isPublic` or `fromMe: false` and are governed dynamically by WORK_TYPE
  const isExplicitOwnerOnly = Boolean(info.fromMe === true && info.fromMe !== isPublic);
  infos.onlyOwner = isExplicitOwnerOnly;
  infos.fromMe = isExplicitOwnerOnly;
  if (!(infos.name === undefined && infos.name)) {
    infos.dontAddCommandList = false;
  }
  if (infos.on) {
    infos.dontAddCommandList = true;
  }

  if (!info.category) infos.category = info.type || "misc";

  // Compatibility function wrapper to support both ({ m, args, client }) and (message, match)
  infos.function = async (opt, secondArg) => {
    if (opt && typeof opt === 'object' && opt.m && opt.client && secondArg === undefined) {
      const { m, args, client } = opt;
      if (!m.send) {
        m.send = async (content, options = {}, type = "text") => {
          if (typeof content === "string") return await m.reply(content);
          return await m.sendMsg(m.jid, content, options, type);
        };
      }
      if (!m.reply_message) {
        m.reply_message = m.quoted || {};
      }
      m.client = client;

      if (typeof func === 'function') {
        if (func.length >= 2) {
          return await func(m, args);
        }
        try {
          return await func({ m, args, client });
        } catch (e) {
          return await func(m, args);
        }
      }
      return;
    }
    if (typeof func === 'function') {
      return await func(opt, secondArg);
    }
  };

  commands.push(infos);

  if (info.alias && Array.isArray(info.alias)) {
    info.alias.forEach(al => {
      const aliasInfo = { ...infos };
      delete aliasInfo.alias;
      aliasInfo.cmdName = al;
      aliasInfo.name = new RegExp(`${aswin}\\s*${al}\\s*(?!\\S)([\\s\\S]*)$`, "is");
      aliasInfo.dontAddCommandList = true;
      commands.push(aliasInfo);
    });
  }

  return infos;
}

// Backward compatibility for plugins passing `fromMe: isPublic`
// A general command marked with isPublic is open to users in Public mode,
// while strictly restricted to authorized users in Private mode by the central dispatcher.
const isPublic = false;
const isPrivate = true;

const disabledCommands = new Set(
  (process.env.DISABLED_COMMANDS || "")
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
);

function isCommandDisabled(cmdName) {
  if (!cmdName) return false;
  return disabledCommands.has(cmdName.toLowerCase());
}

function getDisabledCommands() {
  return Array.from(disabledCommands);
}

function setCommandDisabled(cmdName, disable) {
  if (!cmdName) return;
  const name = cmdName.toLowerCase();
  if (disable) {
    disabledCommands.add(name);
  } else {
    disabledCommands.delete(name);
  }
  process.env.DISABLED_COMMANDS = Array.from(disabledCommands).join(",");
}

module.exports = {
  commands,
  Sparky,
  isPrivate,
  isPublic,
  isCommandDisabled,
  getDisabledCommands,
  setCommandDisabled
};
