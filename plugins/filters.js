const { Sparky } = require("../lib");
const { escapeRegex } = require("./pluginsCore/utils");
const {
  setFilter, deleteFilter, getFilter,
  setGFilter, deleteGFilter, getGFilter,
  setDFilter, deleteDFilter, getDFilter
} = require("../lib/database/filters");

Sparky(
  {
    name: "filter",
    fromMe: true,
    desc: "Set filter (autoreply)",
    category: "utility",
  },
  async ({ m }) => {
    return await m.reply(
      `_There are three types of filter:_\n\n` +
      `_1 ${m.prefix}cfilter - Sets filter in specific group/chat_\n\n` +
      `_2 ${m.prefix}dfilter - Sets filter in all DMs (inbox)_\n\n` +
      `_3 ${m.prefix}gfilter - Sets filter in all groups_\n\n` +
      `_Use ${m.prefix}stop command to delete a filter_\n\n` +
      `_(Example: ${m.prefix}cfilter "Hi" "Hello")_`
    );
  }
);

Sparky(
  {
    name: "stop",
    fromMe: true,
    desc: "Stop/delete a filter",
    category: "utility",
  },
  async ({ m }) => {
    return await m.reply(
      `_To stop (delete) a filter, use:_\n\n` +
      `_1 ${m.prefix}cstop - Deletes filter in specific group/chat_\n\n` +
      `_2 ${m.prefix}dstop - Deletes filter in all DMs (inbox)_\n\n` +
      `_3 ${m.prefix}gstop - Deletes filter in all groups_\n\n` +
      `_(Example: ${m.prefix}cstop "hello")_`
    );
  }
);

Sparky(
  {
    name: "cfilter",
    fromMe: true,
    desc: "Adds custom filter (autoreply) in specific chat",
    category: "utility",
  },
  async ({ m, args }) => {
    const raw = args || "";
    const matches = raw.match(/['"“](.*?)['"“]/gsm);
    if (m.quoted && m.quoted.text && matches && matches.length > 0) {
      const pattern = matches[0].replace(/['"“]+/g, "").trim();
      await setFilter(m.jid, pattern, m.quoted.text, matches[0][0] === "'");
      return await m.reply(`_Set "${pattern}" to this chat's filter._`);
    }

    if (!matches) {
      const filters = await getFilter(m.jid);
      if (!filters || filters.length === 0) {
        return await m.reply("_No filters set in this chat._");
      }
      let msg = "_Your filters in this chat:_\n\n";
      filters.forEach((f) => {
        msg += "```" + f.pattern + "```\n";
      });
      return await m.reply(msg.trim());
    }

    if (matches.length < 2) {
      return await m.reply(`_Wrong format! Use: \`${m.prefix}cfilter "input" "output"\`_`);
    }

    const pattern = matches[0].replace(/['"“]+/g, "").trim();
    const text = matches[1].replace(/['"“]+/g, "").replace(/#/g, "\n");
    await setFilter(m.jid, pattern, text, matches[0][0] === "'");
    return await m.reply(`_Successfully set "${pattern}" as filter in this chat._`);
  }
);

Sparky(
  {
    name: "gfilter",
    fromMe: true,
    desc: "Adds global filter (autoreply) in all groups",
    category: "utility",
  },
  async ({ m, args }) => {
    const raw = args || "";
    const matches = raw.match(/['"“](.*?)['"“]/gsm);
    if (m.quoted && m.quoted.text && matches && matches.length > 0) {
      const pattern = matches[0].replace(/['"“]+/g, "").trim();
      await setGFilter(pattern, m.quoted.text, matches[0][0] === "'");
      return await m.reply(`_Set "${pattern}" to all groups' filter._`);
    }

    if (!matches) {
      const filters = await getGFilter();
      if (!filters || filters.length === 0) {
        return await m.reply("_No filters set to all groups._");
      }
      let msg = "_Your global group filters:_\n\n";
      filters.forEach((f) => {
        msg += "```" + f.pattern + "```\n";
      });
      return await m.reply(msg.trim());
    }

    if (matches.length < 2) {
      return await m.reply(`_Wrong format! Use: \`${m.prefix}gfilter "input" "output"\`_`);
    }

    const pattern = matches[0].replace(/['"“]+/g, "").trim();
    const text = matches[1].replace(/['"“]+/g, "").replace(/#/g, "\n");
    await setGFilter(pattern, text, matches[0][0] === "'");
    return await m.reply(`_Successfully set "${pattern}" to all groups' filter._`);
  }
);

Sparky(
  {
    name: "dfilter",
    fromMe: true,
    desc: "Adds custom filter in all DM/PM/inbox",
    category: "utility",
  },
  async ({ m, args }) => {
    const raw = args || "";
    const matches = raw.match(/['"“](.*?)['"“]/gsm);
    if (m.quoted && m.quoted.text && matches && matches.length > 0) {
      const pattern = matches[0].replace(/['"“]+/g, "").trim();
      await setDFilter(pattern, m.quoted.text, matches[0][0] === "'");
      return await m.reply(`_Set "${pattern}" to DM filter._`);
    }

    if (!matches) {
      const filters = await getDFilter();
      if (!filters || filters.length === 0) {
        return await m.reply("_No filters set in DM._");
      }
      let msg = "_Your DM filters:_\n\n";
      filters.forEach((f) => {
        msg += "```" + f.pattern + "```\n";
      });
      return await m.reply(msg.trim());
    }

    if (matches.length < 2) {
      return await m.reply(`_Wrong format! Use: \`${m.prefix}dfilter "input" "output"\`_`);
    }

    const pattern = matches[0].replace(/['"“]+/g, "").trim();
    const text = matches[1].replace(/['"“]+/g, "").replace(/#/g, "\n");
    await setDFilter(pattern, text, matches[0][0] === "'");
    return await m.reply(`_Successfully set "${pattern}" to DM filter._`);
  }
);

Sparky(
  {
    name: "cstop",
    fromMe: true,
    desc: "Deletes a filter from specific chat",
    category: "utility",
  },
  async ({ m, args }) => {
    const raw = args || "";
    const matches = raw.match(/['"“](.*?)['"“]/gsm) || (raw.trim() ? [raw.trim()] : null);
    if (!matches || !matches[0]) {
      return await m.reply(`_Wrong format!_\n_*Example:*_ \`${m.prefix}cstop "hello"\``);
    }
    const pattern = matches[0].replace(/['"“]+/g, "").trim();
    const del = await deleteFilter(m.jid, pattern);
    if (!del) {
      return await m.reply("_There are no filters like this in this chat._");
    }
    return await m.reply(`_Successfully deleted filter "${pattern}" from this chat._`);
  }
);

Sparky(
  {
    name: "gstop",
    fromMe: true,
    desc: "Deletes a global group filter",
    category: "utility",
  },
  async ({ m, args }) => {
    const raw = args || "";
    const matches = raw.match(/['"“](.*?)['"“]/gsm) || (raw.trim() ? [raw.trim()] : null);
    if (!matches || !matches[0]) {
      return await m.reply(`_Wrong format!_\n_*Example:*_ \`${m.prefix}gstop "hello"\``);
    }
    const pattern = matches[0].replace(/['"“]+/g, "").trim();
    const del = await deleteGFilter(pattern);
    if (!del) {
      return await m.reply("_There are no Group filters like this._");
    }
    return await m.reply(`_Successfully deleted "${pattern}" from all groups' filter._`);
  }
);

Sparky(
  {
    name: "dstop",
    fromMe: true,
    desc: "Deletes a DM filter",
    category: "utility",
  },
  async ({ m, args }) => {
    const raw = args || "";
    const matches = raw.match(/['"“](.*?)['"“]/gsm) || (raw.trim() ? [raw.trim()] : null);
    if (!matches || !matches[0]) {
      return await m.reply(`_Wrong format!_\n_*Example:*_ \`${m.prefix}dstop "hello"\``);
    }
    const pattern = matches[0].replace(/['"“]+/g, "").trim();
    const del = await deleteDFilter(pattern);
    if (!del) {
      return await m.reply("_There are no DM filters like this._");
    }
    return await m.reply(`_Successfully deleted "${pattern}" from all DMs filter._`);
  }
);

Sparky(
  {
    on: "text",
    fromMe: false,
  },
  async ({ m }) => {
    if (!m.body || m.fromMe) return;
    const bodyLower = m.body.toLowerCase().trim();

    // 1. Specific chat filters
    const chatFilters = await getFilter(m.jid);
    if (chatFilters && chatFilters.length > 0) {
      for (const f of chatFilters) {
        const regex = f.regex ? new RegExp(f.pattern, "i") : new RegExp(`\\b(${escapeRegex(f.pattern)})\\b`, "i");
        if (regex.test(bodyLower)) {
          return await m.reply(f.text);
        }
      }
    }

    // 2. Group filters (if group)
    if (m.isGroup) {
      const gFilters = await getGFilter();
      if (gFilters && gFilters.length > 0) {
        for (const f of gFilters) {
          const regex = f.regex ? new RegExp(f.pattern, "i") : new RegExp(`\\b(${escapeRegex(f.pattern)})\\b`, "i");
          if (regex.test(bodyLower)) {
            return await m.reply(f.text);
          }
        }
      }
    }

    // 3. DM filters (if not group)
    if (!m.isGroup) {
      const dFilters = await getDFilter();
      if (dFilters && dFilters.length > 0) {
        for (const f of dFilters) {
          const regex = f.regex ? new RegExp(f.pattern, "i") : new RegExp(`\\b(${escapeRegex(f.pattern)})\\b`, "i");
          if (regex.test(bodyLower)) {
            return await m.reply(f.text);
          }
        }
      }
    }
  }
);

