const { Sparky, isPublic, ytHelpers } = require("../lib");
const {
    gis,
    getBuffer,
    getJson,
    getString,
    isUrl,
    ytmp4Sessions,
    getYouTubeQualities,
    downloadAndSendVideo,
} = require("./pluginsCore");
const config = require("../config.js");
const lang = getString('download');



Sparky(
    {
        name: "insta",
        fromMe: isPublic,
        desc: "Instagram media downloader - download images and videos from Instagram",
        category: "downloader",
    },
    async ({
        m, client, args
    }) => {
        args = args || m.quoted?.text;
        if (!args) return await m.reply(lang.NEED_URL);
        try {
            await m.react('⬇️');
            let response = await getJson(config.API + "/api/downloader/igdl?url=" + args);
            for (let i of response.data) {
                await m.sendMsg(m.jid, i.url, { quoted: m }, i.type)
            }
            await m.react('✅');
        } catch (e) {
            console.log(e);
            await m.react('❌');
        }
    }
);


Sparky(
    {
        name: "img",
        alias: ["gis"],
        fromMe: isPublic,
        desc: "Google Image search (max 10 results)",
        category: "downloader",
    },
    async ({
        m, client, args
    }) => {
        try {
            const rawInput = (args || m.quoted?.text || "").trim();
            if (!rawInput) return await m.reply("_Need a search term!_\n_Example: .img cute cat, 5_");

            const splitInput = rawInput.split(",");
            const searchTerm = splitInput[0].trim();
            if (!searchTerm) return await m.reply("_Need a search term!_");

            const parsedCount = parseInt(splitInput[1], 10);
            const count = Number.isFinite(parsedCount) ? Math.max(1, Math.min(10, parsedCount)) : 5;
            await m.reply(`_Searching for ${count} images..._`);

            const candidateBatch = Math.max(count * 3, 12);
            let results = await gis(searchTerm, candidateBatch);
            if (!results || results.length < 1) {
                return await m.reply("_No results found!_");
            }

            let successCount = 0;
            let i = 0;
            let page = 1;
            const seenUrls = new Set(results);
            const imagesToSend = [];

            while (successCount < count && i < results.length) {
                try {
                    const imageBuffer = await getBuffer(results[i], { timeout: 10000 });
                    const buf = Buffer.from(imageBuffer);
                    if (buf.length > 0) {
                        imagesToSend.push(buf);
                        successCount++;
                    }
                } catch (err) {
                    console.log(`Failed to buffer image ${i + 1}:`, err.message);
                }
                i++;
                if (i >= results.length && successCount < count && page <= 2) {
                    const moreResults = await gis(searchTerm, candidateBatch, { page: page++ });
                    for (const u of moreResults) {
                        if (!seenUrls.has(u)) {
                            seenUrls.add(u);
                            results.push(u);
                        }
                    }
                }
            }

            if (imagesToSend.length === 0) {
                return await m.reply("_Failed to download any images._");
            }

            for (const imageBuffer of imagesToSend) {
                try {
                    await client.sendMessage(m.jid, { image: imageBuffer }, { quoted: m });
                } catch (sendErr) {
                    console.log("Failed to send image:", sendErr.message);
                }
            }

            if (successCount < count) {
                await m.reply(`_Only able to download ${successCount}/${count} images. Some URLs had access issues._`);
            }
        } catch (e) {
            console.error("GIS image search error:", e);
            await m.reply("_Failed to search images._");
        }
    }
);

Sparky({
    name: "pintrest",
    fromMe: isPublic,
    category: "downloader",
    desc: "Download images and content from Pinterest",
},
    async ({
        m, client, args
    }) => {
        try {
            let match = args || m.quoted?.text;
            if (!match) return await m.reply(lang.NEED_URL);
            await m.react('⬇️');
            const result = await getJson(config.API + "/api/downloader/pin?url=" + match);
            await m.sendFromUrl(result.data.url, { caption: result.data.title });
            await m.react('✅');
        } catch (error) {
            await m.react('❌');
            console.error(error);
        }
    });

Sparky({
    name: "fb",
    fromMe: isPublic,
    category: "downloader",
    desc: "Download files from Facebook by providing a valid URL",
},
    async ({
        m, client, args
    }) => {
        try {
            let match = args || m.quoted?.text;
            if (!match) return await m.reply(lang.NEED_URL);
            await m.react('⬇️');
            const data = await getJson(config.API + "/api/downloader/fbdl?url=" + match);
            await m.sendFromUrl(data.data.high, { caption: data.data.title });
            await m.react('✅');
        } catch (error) {
            await m.react('❌');
            return m.reply(error);
        }
    });

// Sparky({
//     name: "spotify",
//     fromMe: isPublic,
//     category: "downloader",
//     desc: "play a song"
// },
//     async ({
//         m, client, args
//     }) => {
//         try {
//             args = args || m.quoted?.text;
//             if (!args) return await m.reply(lang.NEED_Q);
//             await m.react('🔎');
//             let title = args;
//             let artist = "";
//             try {
//                 const ser = await getJson(config.API + "/api/search/spotify?search=" + encodeURIComponent(args));
//                 const play = ser?.data?.[0];
//                 if (play?.name) {
//                     title = play.name;
//                     artist = play.artists || "";
//                 }
//             } catch (_) {}
//             await m.react('⬇️');
//             const query = artist ? `${title} ${artist}` : title;
//             const results = await ytHelpers.searchYoutube(query, 1);
//             if (!results || !results.length) {
//                 await m.react('❌');
//                 return await m.reply("_No matching tracks found!_");
//             }
//             const ok = await ytHelpers.sendYoutubeAudio(m, results[0].url, {
//                 meta: { title, artist, thumbnail: results[0].thumbnail },
//                 client
//             });
//             await m.react(ok ? '✅' : '❌');
//         } catch (error) {
//             await m.react('❌');
//             m.reply(String(error?.message || error));
//         }
//     });

// Sparky({
//     name: "spotifydl",
//     fromMe: isPublic,
//     category: "downloader",
//     desc: "play a song"
// },
//     async ({
//         m, client, args
//     }) => {
//         try {
//             args = (args || m.quoted?.text || "").trim();
//             if (!args) return await m.reply(lang.NEED_URL);
//             await m.react('⬇️');
//             const oembedRes = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(args)}`, {
//                 signal: AbortSignal.timeout(10000)
//             });
//             if (!oembedRes.ok) throw new Error(`Failed to fetch Spotify info (${oembedRes.status})`);
//             const info = await oembedRes.json();
//             const title = info?.title || args;
//             const artist = info?.author_name || "";
//             const query = artist ? `${title} ${artist}` : title;
//             const results = await ytHelpers.searchYoutube(query, 1);
//             if (!results || !results.length) {
//                 await m.react('❌');
//                 return await m.reply("_No matching audio found on YouTube!_");
//             }
//             const ok = await ytHelpers.sendYoutubeAudio(m, results[0].url, {
//                 meta: { title, artist, thumbnail: info?.thumbnail_url || results[0].thumbnail },
//                 client
//             });
//             await m.react(ok ? '✅' : '❌');
//         } catch (error) {
//             await m.react('❌');
//             m.reply(String(error?.message || error));
//         }
//     });



Sparky({
    name: "terabox",
    fromMe: isPublic,
    category: "downloader",
    desc: "Download files from TeraBox by providing a valid URL",
},
    async ({
        m, client, args
    }) => {
        try {
            let match = args || m.quoted?.text;
            if (!match) return await m.reply(lang.NEED_URL);
            await m.react('⬇️');
            const result = await getJson(config.API + "/api/downloader/terabox?url=" + match);
            await m.sendFromUrl(result.data.url, { caption: result.data.title });
            await m.react('✅');
        } catch (error) {
            await m.react('❌');
            console.error(error);
        }
    });


Sparky({
    name: "gitclone",
    fromMe: isPublic,
    category: "downloader",
    desc: "Download GitHub repositories as ZIP files",
},
    async ({
        m, client, args
    }) => {
        try {
            let match = args || m.quoted?.text;
            if (!isUrl(match)) return await m.reply(lang.NEED_URL)
            await m.react('⬇️');
            let user = match.split("/")[3];
            let repo = match.split("/")[4];
            const msg = await m.reply(lang.DOWNLOADING);
            await client.sendMessage(m.jid, {
                document: {
                    url: `https://api.github.com/repos/${user}/${repo}/zipball`
                },
                fileName: repo,
                mimetype: "application/zip"
            }, {
                quoted: m
            });
            await m.react('✅');
        } catch (error) {
            await m.react('❌');
            console.error(error);
        }
    });


Sparky(
    {
        name: "ytmp4",
        fromMe: isPublic,
        desc: "Download YouTube video with quality selection",
        category: "downloader",
    },
    async ({
        m, client, args
    }) => {
        const fullText = (args || m.quoted?.text || "").trim();
        if (!fullText) {
            return await m.reply(
                "_Enter a YouTube video link!_\n\n*Example:*\n`.ytmp4 https://youtu.be/LW5oQl0CxdQ`"
            );
        }

        const parts = fullText.split(/\s+/);
        const videoUrl = parts[0];
        const manualQuality = parts[1];

        const isYt = /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i.test(videoUrl);
        if (!isYt) {
            return await m.reply(
                "_Invalid YouTube URL!_\n\n_*Example:*_\n_\`.ytmp4 https://youtu.be/LW5oQl0CxdQ\`_"
            );
        }

        // Direct download if quality was specified in command e.g. .ytmp4 <url> 720p or 720
        if (manualQuality && /^\d+p?$/i.test(manualQuality)) {
            const h = parseInt(manualQuality.replace(/p$/i, ""), 10);
            return await downloadAndSendVideo({
                m,
                client,
                videoUrl,
                quality: { label: `${h}p`, height: h },
                title: "YouTube Video"
            });
        }

        await m.reply("_Detecting available video qualities... Please wait._");

        let videoInfo;
        try {
            videoInfo = await getYouTubeQualities(videoUrl);
        } catch (err) {
            console.error("Failed to detect qualities via yt-dlp, trying Innertube:", err.message);
            try {
                const ytInfo = await ytHelpers.getVideoInfo(videoUrl);
                const ytQualities = (ytInfo?.formats || [])
                    .filter((f) => f.type === "video" && f.quality)
                    .map((f) => ({
                        label: f.quality,
                        height: parseInt(String(f.quality).match(/(\d+)/)?.[1] || "0", 10)
                    }))
                    .filter((q) => q.height > 0);
                if (ytQualities.length) {
                    videoInfo = {
                        title: ytInfo.title || "YouTube Video",
                        duration: ytInfo.lengthSeconds || 0,
                        thumbnail: ytInfo.thumbnail || null,
                        qualities: ytQualities
                    };
                }
            } catch (ytInfoErr) {
                console.error("Innertube quality detection failed:", ytInfoErr.message);
            }
            if (!videoInfo) {
                return await downloadAndSendVideo({
                    m,
                    client,
                    videoUrl,
                    quality: { label: "720p", height: 720 },
                    title: "YouTube Video"
                });
            }
        }

        const { title, duration, thumbnail, qualities } = videoInfo;

        let durationStr = "";
        if (duration) {
            const mins = Math.floor(duration / 60);
            const secs = duration % 60;
            durationStr = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
        }

        let menuText = `_*YouTube Video Quality Selection*_\n\n`;
        menuText += `• _*Title:* ${title}_\n`;
        if (durationStr) menuText += `• _*Duration:* ${durationStr}_\n`;
        menuText += `\n_*Available Qualities:*_\n`;

        qualities.forEach((q, idx) => {
            menuText += `• _${idx + 1}. ${q.label}_\n`;
        });

        menuText += `\n_Reply with a number (1-${qualities.length}) to download._`;

        let sentMsg;
        try {
            if (thumbnail) {
                sentMsg = await client.sendMessage(
                    m.jid,
                    {
                        image: { url: thumbnail },
                        caption: menuText
                    },
                    { quoted: m }
                );
            } else {
                sentMsg = await m.reply(menuText);
            }
        } catch (sendErr) {
            sentMsg = await m.reply(menuText);
        }

        const sessionData = {
            videoUrl,
            title,
            qualities,
            sender: m.sender,
            jid: m.jid,
            quotedId: sentMsg?.key?.id,
            createdAt: Date.now()
        };

        if (sentMsg?.key?.id) {
            ytmp4Sessions.set(sentMsg.key.id, sessionData);
        }
        ytmp4Sessions.set(`${m.jid}_${m.sender}`, sessionData);

        // Auto expire session after 5 minutes
        setTimeout(() => {
            if (sentMsg?.key?.id) ytmp4Sessions.delete(sentMsg.key.id);
            const current = ytmp4Sessions.get(`${m.jid}_${m.sender}`);
            if (current && current.quotedId === sentMsg?.key?.id) {
                ytmp4Sessions.delete(`${m.jid}_${m.sender}`);
            }
        }, 5 * 60 * 1000);
    }
);

Sparky(
    {
        on: "text",
        fromMe: false,
    },
    async ({ m, client }) => {
        if (!m.body || typeof m.body !== "string") return;
        const text = m.body.trim();

        // Must be a numeric reply
        if (!/^\d+$/.test(text)) return;

        const quotedId = m.quoted?.key?.id || m.quoted?.stanzaId || m.quoted?.id;
        if (quotedId && ytHelpers?.hasReplySession?.(m.jid, quotedId)) return;
        let session = null;

        if (quotedId && ytmp4Sessions.has(quotedId)) {
            session = ytmp4Sessions.get(quotedId);
        } else if (ytmp4Sessions.has(`${m.jid}_${m.sender}`)) {
            session = ytmp4Sessions.get(`${m.jid}_${m.sender}`);
            if (quotedId && session.quotedId && quotedId !== session.quotedId) {
                return;
            }
        }

        if (!session) return;

        // Security check: Only the requesting user (or sudo) can choose quality
        const senderNum = (m.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
        const sessionNum = (session.sender || "").split("@")[0].split(":")[0].replace(/[^0-9]/g, "");
        if (senderNum !== sessionNum && !m.sudo) return;

        const choice = parseInt(text, 10);
        if (choice < 1 || choice > session.qualities.length) {
            return await m.reply(`_Invalid selection! Please choose a number between 1 and ${session.qualities.length}._`);
        }

        const selectedQuality = session.qualities[choice - 1];

        // Consume the session
        if (session.quotedId) ytmp4Sessions.delete(session.quotedId);
        ytmp4Sessions.delete(`${session.jid}_${session.sender}`);

        await downloadAndSendVideo({
            m,
            client,
            videoUrl: session.videoUrl,
            quality: selectedQuality,
            title: session.title
        });
    }
);

Sparky(
    {
        name: "ts",
        fromMe: isPublic,
        category: "downloader",
        alias: ["tg"],
        desc: "Download Sticker From Telegram",
    },
    async ({ m, client, args }) => {
        const match = (args || m.quoted?.text || "").trim();
        if (!match) {
            return await m.reply("_Enter a tg sticker url_\nEg: https://t.me/addstickers/Vc_me_dance_pack_by_fStikBot\nKeep in mind that there is a chance of ban if used frequently");
        }

        let packid = match;
        if (match.includes("/addstickers/")) {
            packid = match.split("/addstickers/")[1].split(/[\s?&#]/)[0];
        } else if (match.includes("t.me/")) {
            packid = match.split("t.me/")[1].split(/[\s?&#]/)[0];
        } else {
            packid = match.split(/[\s?&#]/)[0];
        }

        const rawToken = (config.TGTOKEN || process.env.TGTOKEN || "bot8966371668:AAGyqC9hhgRc1Au-old5SWCoKr9w81eaNs4").trim();
        const tgToken = rawToken.startsWith("bot") ? rawToken : `bot${rawToken}`;

        try {
            await m.react("⏳");
            const data = await getJson(`https://api.telegram.org/${tgToken}/getStickerSet?name=${encodeURIComponent(packid)}`);
            if (!data || !data.ok || !data.result) {
                await m.react("❌");
                return await m.reply(`_Failed to find sticker pack "${packid}". Please verify the URL or pack name._`);
            }

            const result = data.result;
            if (result.is_animated) {
                await m.react("❌");
                return await m.reply("_Animated stickers are not supported_");
            }

            const stickers = result.stickers || [];
            if (stickers.length === 0) {
                await m.react("❌");
                return await m.reply("_No stickers found in this pack._");
            }

            await m.reply(`*Total stickers :* ${stickers.length}\n*Estimated complete in:* ${Math.ceil(stickers.length * 1.5)} seconds\nKeep in mind that there is a chance of ban if used frequently`.trim());

            const stickerParts = (config.STICKER_PACKNAME || config.STICKER_DATA || "X BOT MD;ASWIN SPARKY").split(";");
            const packname = (stickerParts[0] || "X BOT MD").trim();
            const author = (stickerParts[1] || "ASWIN SPARKY").trim();

            for (let sticker of stickers) {
                try {
                    let file_path = await getJson(`https://api.telegram.org/${tgToken}/getFile?file_id=${sticker.file_id}`);
                    if (file_path?.ok && file_path.result?.file_path) {
                        const buff = `https://api.telegram.org/file/${tgToken}/${file_path.result.file_path}`;
                        await m.sendMsg(m.jid, buff, {
                            packName: packname,
                            authorName: author,
                            packname,
                            author,
                            quoted: m
                        }, "sticker");
                        await new Promise((resolve) => setTimeout(resolve, 2500));
                    }
                } catch (stErr) {
                    console.error("Error sending sticker:", stErr.message);
                }
            }

            await m.react("✅");
            return await m.reply("Done");
        } catch (err) {
            console.error("TS command error:", err);
            await m.react("❌");
            return await m.reply(`_Error downloading sticker set: ${err.message}_`);
        }
    }
);
