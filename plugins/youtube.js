const axios = require("axios");
const { Sparky, isPublic, config, ytHelpers, ytEngine } = require("../lib");
const { helpPrefix } = require("./pluginsCore/utils");

const {
  searchYoutube,
  getVideoInfo,
  sendYoutubeAudio,
  sendYoutubeVideo,
  youtubeUrlFrom,
  videoIdOf,
  assertWithinLimits,
  qualityMenuText,
  qualityOptions,
  formatBytes,
  failureText,
  runInChatQueue,
  setReplySession,
  getReplySession,
  sendTextMessage,
  editTextMessage,
  trackBotMessage,
} = ytHelpers;

const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

function formatViews(views) {
  if (views >= 1000000) {
    return (views / 1000000).toFixed(1) + "M";
  }
  if (views >= 1000) {
    return (views / 1000).toFixed(1) + "K";
  }
  return views?.toString() || "N/A";
}

function stripItalics(line) {
  let s = String(line || "").trim();
  while (s.startsWith("_") && s.endsWith("_") && s.length >= 2) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function searchResultText(query, results, footer) {
  let text = "*YouTube Search Results*\n\n";
  text += `_Found ${results.length} results for:_ *${query}*\n\n`;
  results.forEach((video, index) => {
    const id = video.id || videoIdOf(video.url);
    text += `*${index + 1}.* ${video.title}${id ? ` (${id})` : ""}\n`;
    text += `   _Duration:_ ${video.duration || "N/A"} | _Views:_ ${formatViews(video.views)}\n`;
    text += `   _Channel:_ ${video.channel?.name || "N/A"}\n\n`;
  });
  return text + footer;
}

// Reads the printed ID when present, falling back to live search if missing or truncated
async function listedVideo(repliedText, n) {
  const lines = String(repliedText || "").split("\n").map(stripItalics);
  const at = lines.findIndex((line) => line.startsWith(`*${n}.*`));
  const id = at >= 0 ? lines[at]?.match(/\(([\w-]{11})\)\s*$/)?.[1] : null;
  if (id) {
    const title = lines[at].replace(/^\*\d+\.\*\s*/, "").replace(/\s*\([\w-]{11}\)\s*$/, "");
    const detail = lines[at + 1]?.match(/_Duration:_\s*`?([^`|]+)`?\s*\|\s*_Views:_\s*`?([^`]+)`?/);
    return {
      id,
      url: watchUrl(id),
      title,
      duration: detail?.[1]?.trim(),
      views: detail?.[2]?.trim(),
      channel: lines[at + 2]?.match(/_Channel:_\s*(.*)/)?.[1]?.trim(),
    };
  }
  const query = String(repliedText || "").match(/Found \d+ results for:.*?\*(.+?)\*/)?.[1];
  if (!query) return null;
  const video = (await searchYoutube(query, 10))[n - 1];
  if (!video) return null;
  return {
    id: video.id || videoIdOf(video.url),
    url: video.url,
    title: video.title,
    duration: video.duration,
    views: formatViews(video.views),
    channel: video.channel?.name,
    uploadedAt: video.uploadedAt,
    thumbnail: video.thumbnail,
  };
}

async function runSearch(m, client, query, footer, sessionType, errorLabel) {
  let searchMsg;
  try {
    searchMsg = await sendTextMessage(m, "_Searching YouTube..._", client);
    const results = await searchYoutube(query, 10);

    if (!results || results.length === 0) {
      return await editTextMessage(m, searchMsg, "_No results found!_", client);
    }
    const text = searchResultText(query, results, footer);
    const sent = await editTextMessage(m, searchMsg, text, client);
    const msgId = sent?.key?.id || searchMsg?.key?.id;
    if (msgId) {
      setReplySession(m.jid, msgId, {
        type: sessionType,
        items: results.map((video) => ({
          id: video.id || videoIdOf(video.url),
          url: video.url || watchUrl(video.id),
          title: video.title,
          duration: video.duration,
          views: formatViews(video.views),
          channel: video.channel?.name,
          uploadedAt: video.uploadedAt,
          thumbnail: video.thumbnail,
        })),
      });
    }
  } catch (error) {
    console.error(errorLabel, error);
    await sendTextMessage(m, "_Search failed. Please try again later._", client);
  }
}

const clockOf = (secs) => {
  if (!secs) return undefined;
  const h = Math.floor(secs / 3600);
  const min = Math.floor((secs % 3600) / 60);
  const sec = String(Math.floor(secs % 60)).padStart(2, "0");
  return h ? `${h}:${String(min).padStart(2, "0")}:${sec}` : `${min}:${sec}`;
};

async function sendVideoDetails(m, client, video) {
  let caption = `_*${video.title}*_\n\n`;
  caption += `*Channel:* ${video.channel || "N/A"}\n`;
  caption += `*Duration:* ${video.duration || "N/A"}\n`;
  caption += `*Views:* ${video.views || "N/A"}\n`;
  if (video.uploadedAt) caption += `*Uploaded:* ${video.uploadedAt}\n`;
  caption += `\n*URL:* ${video.url}\n\n`;
  caption += "_Reply with:_\n";
  caption += "*1.* Audio\n";
  caption += "*2.* Video";

  let thumbnail;
  try {
    const thumbUrl = video.thumbnail || (video.id ? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` : null);
    if (thumbUrl) {
      const response = await axios.get(thumbUrl, { responseType: "arraybuffer", timeout: 10000 });
      thumbnail = Buffer.from(response.data);
    }
  } catch (error) {
    console.error("YTS thumbnail error:", error.message);
  }

  let sent;
  if (thumbnail && client && typeof client.sendMessage === "function") {
    sent = trackBotMessage(await client.sendMessage(
      m.jid,
      { image: thumbnail, caption },
      { quoted: m }
    ));
  } else {
    sent = await sendTextMessage(m, caption, client);
  }

  if (sent?.key?.id && video.url) {
    setReplySession(m.jid, sent.key.id, {
      type: "details",
      url: video.url,
      title: video.title,
    });
  }
}

async function showVideoDetails(m, client, url) {
  try {
    const info = await getVideoInfo(url);
    const id = videoIdOf(url) || info.videoId;
    await sendVideoDetails(m, client, {
      id,
      url: id ? watchUrl(id) : url,
      title: info.title,
      channel: info.channel?.name,
      duration: clockOf(info.lengthSeconds),
      views: info.views != null ? formatViews(info.views) : undefined,
      uploadedAt: info.uploadedAt,
      thumbnail: info.thumbnail,
    });
  } catch (error) {
    console.error("YTS details error:", error);
    await sendTextMessage(m, failureText(error), client);
  }
}

Sparky(
  {
    name: "song",
    fromMe: isPublic,
    desc: "Search YouTube and download audio",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const query = (args || "").trim();
    if (!query) {
      return await sendTextMessage(
        m,
        `_Please provide a search query!_\n_Example: ${helpPrefix()}song faded alan walker_`,
        client
      );
    }
    const directUrl = youtubeUrlFrom(query);
    if (directUrl) {
      return await sendYoutubeAudio(m, directUrl, { client });
    }
    await runSearch(m, client, query, "_Reply with a number (1-10) to download audio_", "song", "Song search error:");
  }
);

Sparky(
  {
    name: "yts",
    fromMe: isPublic,
    desc: "Search YouTube with detailed info",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const query = (args || "").trim();
    if (!query) {
      return await sendTextMessage(
        m,
        `_Please provide a search query!_\n_Example: ${helpPrefix()}yts ncs music_`,
        client
      );
    }
    const url = youtubeUrlFrom(query);
    if (url) return await showVideoDetails(m, client, url);
    await runSearch(m, client, query, "_Reply with a number (1-10) to see video details_", "yts", "YTS search error:");
  }
);

Sparky(
  {
    name: "ytv",
    fromMe: isPublic,
    desc: "Download YouTube video with quality selection",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const url = youtubeUrlFrom((args || "").trim() || m.quoted?.text);

    if (!url) {
      return await sendTextMessage(
        m,
        `_Please provide a valid YouTube link!_\n_Example: ${helpPrefix()}ytv https://youtube.com/watch?v=xxxxx_`,
        client
      );
    }

    let infoMsg;
    try {
      infoMsg = await sendTextMessage(m, "_Fetching video info..._", client);
      const info = await getVideoInfo(url);
      assertWithinLimits(info);

      const videoId = videoIdOf(url) || info.videoId || "";
      const menu = qualityMenuText(info, videoId);
      const options = qualityOptions(info);
      const sent = await editTextMessage(m, infoMsg, menu || "_No video formats available for this video._", client);
      const msgId = sent?.key?.id || infoMsg?.key?.id;
      if (msgId && menu && options) {
        setReplySession(m.jid, msgId, {
          type: "ytv",
          videoId,
          url,
          title: info.title,
          options,
        });
      }
    } catch (error) {
      console.error("YTV info error:", error);
      const text = failureText(error);
      const finalMsg = text === "_Download failed!_" ? "_Failed to fetch video info. Please check the link._" : text;
      if (infoMsg?.key) await editTextMessage(m, infoMsg, finalMsg, client);
      else await sendTextMessage(m, finalMsg, client);
    }
  }
);

Sparky(
  {
    name: "video",
    fromMe: isPublic,
    desc: "Download YouTube video (360p unless a quality is given)",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const input = (args || "").trim();
    const quality = input.match(/(?:^|\s)(\d{3,4}p)\s*$/i)?.[1]?.toLowerCase() || "360p";
    const url = youtubeUrlFrom(input || m.quoted?.text);

    if (!url) {
      return await sendTextMessage(
        m,
        `_Please provide a valid YouTube link!_\n_Example: ${helpPrefix()}video https://youtube.com/watch?v=xxxxx 720p_`,
        client
      );
    }
    await sendYoutubeVideo(m, url, quality, { client });
  }
);

Sparky(
  {
    name: "yta",
    alias: ["ytmp3"],
    fromMe: isPublic,
    desc: "Download YouTube audio as document (best quality) from a link or search",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const input = (args || m.quoted?.text || "").trim();
    if (!input) {
      return await sendTextMessage(
        m,
        `_Please provide a song name or link!_\n_Example: ${helpPrefix()}yta faded alan walker_`,
        client
      );
    }

    const url = youtubeUrlFrom(input);
    if (url) return await sendYoutubeAudio(m, url, { asDocument: true, best: true, client });

    let searchMsg;
    try {
      searchMsg = await sendTextMessage(m, "_Searching..._", client);
      const results = await searchYoutube(input, 1);
      if (!results || results.length === 0) {
        return await editTextMessage(m, searchMsg, "_No results found!_", client);
      }
      await sendYoutubeAudio(m, results[0].url, { asDocument: true, best: true, status: searchMsg, client });
    } catch (error) {
      console.error("yta error:", error);
      if (searchMsg?.key) await editTextMessage(m, searchMsg, "_Download failed!_", client);
      else await sendTextMessage(m, "_Download failed. Please try again._", client);
    }
  }
);

Sparky(
  {
    name: "play",
    fromMe: isPublic,
    desc: "Play audio from YouTube search or link",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const input = (args || m.quoted?.text || "").trim();
    if (!input) {
      return await sendTextMessage(
        m,
        `_Please provide a song name or link!_\n_Example: ${helpPrefix()}play faded alan walker_`,
        client
      );
    }

    const url = youtubeUrlFrom(input);
    if (url) return await sendYoutubeAudio(m, url, { client });

    let searchMsg;
    try {
      searchMsg = await sendTextMessage(m, "_Searching..._", client);
      const results = await searchYoutube(input, 1);

      if (!results || results.length === 0) {
        return await editTextMessage(m, searchMsg, "_No results found!_", client);
      }

      const video = results[0];
      await editTextMessage(m, searchMsg, `_Downloading *${video.title}*..._`, client);
      await sendYoutubeAudio(m, video.url, { status: searchMsg, client });
    } catch (error) {
      console.error("Play error:", error);
      if (searchMsg?.key) await editTextMessage(m, searchMsg, "_Download failed!_", client);
      else await sendTextMessage(m, "_Download failed. Please try again._", client);
    }
  }
);

Sparky(
  {
    name: "ytlogin",
    fromMe: true,
    desc: "Sign in to YouTube, for servers YouTube asks to confirm they're not a bot",
    category: "youtube",
  },
  async ({ m, client, args }) => {
    const arg = (args || "").trim().toLowerCase();
    const loggedIn = await ytEngine.isLoggedIn();
    if (arg === "status") {
      return await sendTextMessage(m, loggedIn ? "_Signed in to YouTube._" : "_Not signed in to YouTube._", client);
    }
    if (loggedIn && arg !== "force") {
      return await sendTextMessage(
        m,
        `_Already signed in._\n_${helpPrefix()}ytlogout to sign out, ${helpPrefix()}ytlogin force to sign in again._`,
        client
      );
    }
    await new Promise((codeSent) => {
      ytEngine
        .login(async ({ verification_url, user_code, expires_in }) => {
          await sendTextMessage(
            m,
            `*YouTube login*\n\n1. Open ${verification_url}\n2. Enter *${user_code}*\n3. Choose an account and allow access\n\n_Use a spare account. The code expires in ${Math.round(expires_in / 60)} minutes._`,
            client
          ).catch(() => { });
          codeSent();
        })
        .then(() => sendTextMessage(m, "_Signed in to YouTube._", client))
        .catch((error) => sendTextMessage(m, `_YouTube login failed: ${error.message}_`, client))
        .catch(() => { })
        .finally(codeSent);
    });
  }
);

Sparky(
  {
    name: "ytlogout",
    fromMe: true,
    desc: "Sign out of YouTube",
    category: "youtube",
  },
  async ({ m, client }) => {
    await ytEngine.logout();
    await sendTextMessage(m, "_Signed out of YouTube._", client);
  }
);

Sparky(
  {
    on: "text",
  },
  async ({ m, client }) => {
    const currentMode = (config.WORK_TYPE || "public").toLowerCase().trim();
    if (currentMode === "private" && !m.sudo) return;

    const rawText = typeof m.body === "string" ? m.body.trim() : "";
    const numberMatch = rawText.match(/^\d+$/);
    if (!numberMatch || !m.quoted) return;

    const selectedNumber = parseInt(numberMatch[0], 10);
    const quotedId = m.quoted.stanzaId || m.quoted.key?.id;
    const session = getReplySession(m.jid, quotedId);
    const repliedText = typeof m.quoted.text === "string" ? m.quoted.text : "";

    const isBotQuoted = Boolean(session || m.quoted.isSelf || (!m.isGroup && !m.quoted.sender));
    if (!isBotQuoted) return;

    if (session?.type === "song" || (repliedText.includes("YouTube Search Results") && repliedText.includes("to download audio"))) {
      if (selectedNumber < 1 || selectedNumber > 10) {
        return await sendTextMessage(m, "_Please select a number between 1-10_", client);
      }
      try {
        const video = session?.items?.[selectedNumber - 1] || (await listedVideo(repliedText, selectedNumber));
        if (!video) return await sendTextMessage(m, "_Invalid selection!_", client);

        const status = await sendTextMessage(m, `_Downloading *${video.title}*..._`, client);
        await runInChatQueue(m.jid, () => sendYoutubeAudio(m, video.url, { status, client }));
      } catch (error) {
        console.error("Song selection error:", error);
        await sendTextMessage(m, "_Failed to process your selection._", client);
      }
      return;
    }

    if (session?.type === "yts" || (repliedText.includes("YouTube Search Results") && repliedText.includes("see video details"))) {
      if (selectedNumber < 1 || selectedNumber > 10) {
        return await sendTextMessage(m, "_Please select a number between 1-10_", client);
      }
      try {
        const video = session?.items?.[selectedNumber - 1] || (await listedVideo(repliedText, selectedNumber));
        if (!video) return await sendTextMessage(m, "_Invalid selection!_", client);
        await sendVideoDetails(m, client, video);
      } catch (error) {
        console.error("YTS video info error:", error);
        await sendTextMessage(m, "_Failed to fetch video info._", client);
      }
      return;
    }

    if (session?.type === "details" || (repliedText.includes("Reply with:") && /\*\s*1\.\*?\s*Audio|1\.\s*Audio/i.test(repliedText))) {
      if (selectedNumber !== 1 && selectedNumber !== 2) {
        return await sendTextMessage(m, "_Please select 1 for Audio or 2 for Video_", client);
      }
      const url = session?.url || youtubeUrlFrom(repliedText.match(/\*URL:\*\s*(https?:\/\/\S+)/m)?.[1]);
      if (!url) return;

      if (selectedNumber === 1) {
        await runInChatQueue(m.jid, () => sendYoutubeAudio(m, url, { client }));
      } else {
        await runInChatQueue(m.jid, () => sendYoutubeVideo(m, url, "360p", { client }));
      }
      return;
    }

    if (session?.type === "ytv" || (repliedText.includes("Select Video Quality") && repliedText.includes("Reply with a number"))) {
      if (session?.options?.length) {
        const selected = session.options[selectedNumber - 1];
        if (!selected) {
          return await sendTextMessage(m, "_Invalid quality selection!_", client);
        }
        const targetUrl = session.url || watchUrl(session.videoId);
        if (selected.audio) {
          await runInChatQueue(m.jid, () => sendYoutubeAudio(m, targetUrl, { asDocument: true, best: true, client }));
        } else {
          await runInChatQueue(m.jid, () => sendYoutubeVideo(m, targetUrl, selected.quality, { client }));
        }
        return;
      }

      const lines = repliedText.split("\n").map(stripItalics);
      const videoId = lines.map((line) => line.match(/^\(([\w-]{11})\)$/)?.[1]).find(Boolean);
      if (!videoId) {
        return await sendTextMessage(m, "_Failed to retrieve video ID._", client);
      }
      const url = watchUrl(videoId);
      const qualityLines = lines.filter((line) => line.match(/^\*\d+\./));
      const selectedLine = qualityLines[selectedNumber - 1];
      if (!selectedLine) {
        return await sendTextMessage(m, "_Invalid quality selection!_", client);
      }
      if (selectedLine.includes("Audio Only")) {
        await runInChatQueue(m.jid, () => sendYoutubeAudio(m, url, { asDocument: true, best: true, client }));
      } else {
        const quality = selectedLine.match(/(\d+p)/)?.[1];
        if (!quality) return;
        await runInChatQueue(m.jid, () => sendYoutubeVideo(m, url, quality, { client }));
      }
    }
  }
);
