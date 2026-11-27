const botSentMessageIds = new Set();

function trackBotMessage(sent) {
  const id = sent?.key?.id;
  if (!id) return sent;
  botSentMessageIds.add(id);
  if (botSentMessageIds.size > 500) {
    botSentMessageIds.delete(botSentMessageIds.values().next().value);
  }
  return sent;
}

function isBotSentMessage(id) {
  return Boolean(id && botSentMessageIds.has(id));
}

const REPLY_SESSION_TTL_MS = 30 * 60 * 1000;
const replySessions = new Map();

function pruneReplySessions() {
  const now = Date.now();
  for (const [k, v] of replySessions) {
    if (now - v.createdAt > REPLY_SESSION_TTL_MS) replySessions.delete(k);
  }
  while (replySessions.size > 300) {
    replySessions.delete(replySessions.keys().next().value);
  }
}

function setReplySession(jid, messageId, data) {
  if (!jid || !messageId || !data) return;
  pruneReplySessions();
  replySessions.set(`${jid}:${messageId}`, { ...data, createdAt: Date.now() });
}

function getReplySession(jid, messageId) {
  if (!jid || !messageId) return null;
  const entry = replySessions.get(`${jid}:${messageId}`);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > REPLY_SESSION_TTL_MS) {
    replySessions.delete(`${jid}:${messageId}`);
    return null;
  }
  return entry;
}

function hasReplySession(jid, messageId) {
  return Boolean(getReplySession(jid, messageId));
}

function deleteReplySession(jid, messageId) {
  if (!jid || !messageId) return;
  replySessions.delete(`${jid}:${messageId}`);
}

const chatQueues = new Map();
function runInChatQueue(jid, task) {
  const key = jid || "_global";
  const prev = chatQueues.get(key) || Promise.resolve();
  const next = prev.then(task, task);
  const guard = next.catch(() => {});
  chatQueues.set(key, guard);
  guard.finally(() => {
    if (chatQueues.get(key) === guard) chatQueues.delete(key);
  });
  return next;
}

function getClient(m, explicitClient) {
  return explicitClient || m?.client || null;
}

async function sendTextMessage(m, text, explicitClient) {
  const client = getClient(m, explicitClient);
  if (typeof m?.reply === "function" && (!explicitClient || m.client === explicitClient)) {
    return trackBotMessage(await m.reply(text));
  }
  if (client && typeof client.sendMessage === "function") {
    return trackBotMessage(await client.sendMessage(m.jid, { text }, { quoted: m }));
  }
  return null;
}

async function editTextMessage(m, sent, text, explicitClient) {
  const client = getClient(m, explicitClient);
  if (sent?.key && client && typeof client.sendMessage === "function") {
    return trackBotMessage(await client.sendMessage(m.jid, { text, edit: sent.key }));
  }
  return await sendTextMessage(m, text, client);
}

function statusReporter(m, existing, explicitClient) {
  let sent = existing || null;
  return async (text) => {
    try {
      if (sent?.key) {
        await editTextMessage(m, sent, text, explicitClient);
      } else {
        sent = await sendTextMessage(m, text, explicitClient);
      }
    } catch (err) {
      console.error("status update failed:", err.message);
    }
  };
}

module.exports = {
  trackBotMessage,
  isBotSentMessage,
  setReplySession,
  getReplySession,
  hasReplySession,
  deleteReplySession,
  runInChatQueue,
  getClient,
  sendTextMessage,
  editTextMessage,
  statusReporter,
};
