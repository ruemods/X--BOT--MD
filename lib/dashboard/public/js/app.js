(function () {
  const api = window.DashboardAPI;
  const MAX_DOM_LOG_LINES = 1500;
  const state = {
    section: "overview",
    configItems: [],
    revealedSecrets: new Map(),
    pollTimer: null,
    uptimeTimer: null,
    startedAtMs: null,
    clockOffsetMs: 0,
    logSource: null,
    logReconnectTimer: null,
    logStreamConnected: false,
    logPaused: false,
    pausedBuffer: [],
    logEntries: [],
    logSeenSeqs: new Set(),
    oldestSeq: null,
    newestSeq: null,
    hasMoreLogs: false,
    autoScrollLogs: true,
    cronJobs: [],
    cronPollTimer: null,
  };

  const SECTION_TITLES = {
    overview: "Overview",
    env: "Environment Variables",
    "bot-config": "Bot Configuration",
    updates: "Update Manager",
    "cron-jobs": "Cron Jobs",
    logs: "Logs",
    system: "System Information",
    security: "Security Settings",
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
  }

  function formatUptime(sec) {
    const s = Number(sec || 0);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    return `${d > 0 ? d + "d " : ""}${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }

  function showToast(msg, type = "ok") {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = msg;
    $("toast-container").appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  function showRestartBanner(keys = []) {
    if (keys.length > 0) {
      $("restart-keys-list").textContent = keys.join(", ");
      $("restart-banner").classList.remove("hidden");
    } else {
      $("restart-banner").classList.add("hidden");
    }
  }

  function toggleSidebar(open) {
    $("sidebar").classList.toggle("open", open);
    $("sidebar-backdrop").classList.toggle("hidden", !open);
  }

  function switchSection(section) {
    state.section = section;
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.section === section);
    });
    document.querySelectorAll(".page-section").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `section-${section}`);
    });
    $("page-title").textContent = SECTION_TITLES[section] || "Dashboard";
    toggleSidebar(false);
    refreshCurrentSection();
  }

  async function refreshCurrentSection() {
    try {
      if (state.section === "overview" || state.section === "system") await loadSystem();
      if (state.section === "env" || state.section === "bot-config") await loadConfig();
      if (state.section === "updates") await loadUpdates();
      if (state.section === "cron-jobs") await loadCronJobs();
      if (state.section === "logs") await loadLogs();
    } catch (err) {
      if (err.status !== 401) showToast(err.message, "error");
    }
  }

  function renderLiveUptime() {
    if (state.section === "cron-jobs") renderCronCountdowns();
    if (!state.startedAtMs) return;
    const elapsedSec = Math.max(0, Math.floor((Date.now() + state.clockOffsetMs - state.startedAtMs) / 1000));
    const el = $("ov-uptime");
    if (el) el.textContent = formatUptime(elapsedSec);
  }

  function startUptimeClock() {
    if (state.uptimeTimer) clearInterval(state.uptimeTimer);
    renderLiveUptime();
    state.uptimeTimer = setInterval(renderLiveUptime, 1000);
  }

  async function loadSystem() {
    const data = await api.getSystem();
    const { bot, platform, system } = data;

    if (bot.startedAtMs) {
      state.startedAtMs = bot.startedAtMs;
    } else if (typeof bot.uptimeSeconds === "number") {
      state.startedAtMs = Date.now() - bot.uptimeSeconds * 1000;
    }
    if (typeof data.serverTime === "number") {
      state.clockOffsetMs = data.serverTime - Date.now();
    }

    $("sidebar-version").textContent = `v${bot.version}`;
    $("sidebar-platform").textContent = `Platform: ${platform.platform}`;

    const dot = $("top-wa-status").querySelector(".dot");
    const online = bot.whatsappStatus === "Online";
    dot.className = `dot ${online ? "online" : "offline"}`;
    $("top-wa-text").textContent = online ? `WhatsApp Online` : `WhatsApp Offline`;

    // Overview metrics
    $("ov-status").textContent = bot.whatsappStatus;
    $("ov-wa-user").textContent = bot.whatsappUser ? `+${bot.whatsappUser}` : "Session connecting";
    $("ov-version").textContent = `v${bot.version}`;
    $("ov-mode").textContent = `Mode: ${bot.mode} • Prefix: ${bot.prefix}`;
    $("ov-platform").textContent = platform.platform;
    $("ov-db").textContent = `MongoDB: ${bot.databaseStatus}`;
    renderLiveUptime();
    $("ov-restarted").textContent = `Started: ${new Date(bot.lastRestartAt).toLocaleString()}`;

    $("ov-rss").textContent = formatBytes(system.processMemory.rss);
    $("ov-heap").textContent = `${formatBytes(system.processMemory.heapUsed)} / ${formatBytes(system.processMemory.heapTotal)}`;
    $("ov-sysmem").textContent = `${formatBytes(system.systemMemory.used)} / ${formatBytes(system.systemMemory.total)}`;
    $("ov-cpu").textContent =
      system.cpuUsagePercent !== null
        ? `${system.cpuUsagePercent}% (${system.cpuCount} cores, load ${system.loadAverage[0]})`
        : `${system.cpuCount} cores`;
    $("ov-node").textContent = system.nodeVersion;
    $("ov-plugins").textContent = `${bot.pluginsLoaded} plugin files`;

    $("ov-provider-note").textContent = platform.providerIntegration.instructions;
    $("ov-capabilities").innerHTML = [
      `<span class="badge ${platform.hasGitRepo ? "badge-ok" : "badge-muted"}">.git ${platform.hasGitRepo ? "Available" : "Absent"}</span>`,
      `<span class="badge ${platform.writableFs ? "badge-ok" : "badge-warn"}">FS ${platform.writableFs ? "Writable" : "Read-Only"}</span>`,
      `<span class="badge ${platform.ephemeralFilesystem ? "badge-warn" : "badge-ok"}">${platform.ephemeralFilesystem ? "Ephemeral Container" : "Persistent Disk"}</span>`,
      `<span class="badge ${platform.providerIntegration.configured ? "badge-ok" : "badge-muted"}">Provider API: ${platform.providerIntegration.method}</span>`,
    ].join("");

    // System page details
    $("sys-host-rows").innerHTML = [
      ["OS / Arch", `${system.osType} (${system.osPlatform} ${system.osRelease}) • ${system.arch}`],
      ["Hostname", system.hostname],
      ["CPU Model", system.cpuModel],
      ["CPU Cores & Load", `${system.cpuCount} cores • [${system.loadAverage.join(", ")}]`],
      ["Process Memory (RSS / Ext)", `${formatBytes(system.processMemory.rss)} / ${formatBytes(system.processMemory.external)}`],
      ["Total System RAM", formatBytes(system.systemMemory.total)],
    ]
      .map(([k, v]) => `<div class="metric-row"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`)
      .join("");

    $("sys-platform-rows").innerHTML = [
      ["Detected Platform", platform.platform],
      ["Config Persistence", bot.databaseStatus === "connected" ? "MongoDB Active" : "In-Memory Only"],
      ["Provider Sync Method", platform.providerIntegration.method],
      ["Provider API Ready", platform.providerIntegration.configured ? "Yes" : "No"],
      ["Notes", platform.providerIntegration.instructions],
    ]
      .map(([k, v]) => `<div class="metric-row"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`)
      .join("");
  }

  async function loadConfig() {
    const data = await api.getConfig();
    state.configItems = data.items || [];
    showRestartBanner(data.pendingRestartKeys || []);

    $("env-persistence-note").textContent = data.dbConnected
      ? `MongoDB connected: bot-managed changes persist across restarts. (${data.platform.providerIntegration.instructions})`
      : `MongoDB disconnected: changes apply in memory only and will reset on restart.`;

    renderEnvTable();
    renderAddEnvSelect();
    renderBotConfigGrid();
  }

  function renderEnvTable() {
    const filter = ($("env-search").value || "").trim().toLowerCase();
    const rows = state.configItems.filter((item) => {
      if (!filter) return true;
      return (
        item.key.toLowerCase().includes(filter) ||
        item.label.toLowerCase().includes(filter) ||
        item.aliases.some((a) => a.toLowerCase().includes(filter))
      );
    });

    if (rows.length === 0) {
      $("env-table-body").innerHTML = `<tr><td colspan="4" class="muted center">No matching variables.</td></tr>`;
      return;
    }

    $("env-table-body").innerHTML = rows
      .map((item) => {
        const revealedVal = state.revealedSecrets.get(item.key);
        const displayVal = item.secret && revealedVal !== undefined ? revealedVal : item.value || "(empty)";
        const statusBadges = [
          `<span class="badge ${item.configured ? "badge-ok" : "badge-muted"}">${item.configured ? "Configured" : "Not Set"}</span>`,
          item.persistedInDb ? `<span class="badge badge-ok">DB</span>` : "",
          item.restartRequired ? `<span class="badge badge-warn">Restart Req.</span>` : "",
        ].join(" ");

        return `
          <tr>
            <td>
              <strong><code>${escapeHtml(item.key)}</code></strong>
              <div class="muted small">${escapeHtml(item.label)}</div>
            </td>
            <td>${statusBadges}</td>
            <td class="value-cell">${escapeHtml(displayVal)}</td>
            <td>
              <div class="row-actions">
                ${
                  item.secret && item.configured
                    ? `<button class="btn btn-ghost btn-sm" data-action="reveal" data-key="${escapeHtml(item.key)}">${revealedVal !== undefined ? "Hide" : "Reveal"}</button>`
                    : ""
                }
                <button class="btn btn-secondary btn-sm" data-action="edit" data-key="${escapeHtml(item.key)}">Edit</button>
                ${
                  !["SESSION_ID", "SUDO"].includes(item.key) && item.configured
                    ? `<button class="btn btn-danger btn-sm" data-action="delete" data-key="${escapeHtml(item.key)}">Remove</button>`
                    : ""
                }
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  function renderAddEnvSelect() {
    $("add-env-key").innerHTML = state.configItems
      .map((item) => `<option value="${escapeHtml(item.key)}">${escapeHtml(item.key)} — ${escapeHtml(item.label)}</option>`)
      .join("");
  }

  function renderBotConfigGrid() {
    const botItems = state.configItems.filter((item) => item.category === "bot");
    $("bot-config-grid").innerHTML = botItems
      .map((item) => {
        const rawVal = item.value;
        let control = "";
        if (item.type === "boolean") {
          const isTrue = rawVal === "true";
          control = `
            <select data-bot-key="${escapeHtml(item.key)}">
              <option value="true" ${isTrue ? "selected" : ""}>Enabled (true)</option>
              <option value="false" ${!isTrue ? "selected" : ""}>Disabled (false)</option>
            </select>
          `;
        } else if (item.type === "enum" && Array.isArray(item.options)) {
          control = `
            <select data-bot-key="${escapeHtml(item.key)}">
              ${item.options
                .map((opt) => `<option value="${escapeHtml(opt)}" ${rawVal === opt ? "selected" : ""}>${escapeHtml(opt)}</option>`)
                .join("")}
            </select>
          `;
        } else {
          control = `<input type="text" data-bot-key="${escapeHtml(item.key)}" value="${escapeHtml(rawVal)}" />`;
        }

        return `
          <div class="config-item">
            <div class="config-item-head">
              <strong>${escapeHtml(item.label)}</strong>
              ${item.restartRequired ? `<span class="badge badge-warn">Restart Req.</span>` : `<span class="badge badge-ok">Hot Reload</span>`}
            </div>
            <div class="muted small">${escapeHtml(item.description)}</div>
            ${control}
          </div>
        `;
      })
      .join("");
  }

  async function loadUpdates(force = false) {
    const data = force ? await api.checkUpdates() : await api.getUpdates();
    const u = data.update || {};
    $("upd-curr-ver").textContent = `v${u.currentVersion || "--"}`;
    $("upd-curr-sha").textContent = u.currentCommit ? `Commit ${u.currentCommit}` : `Source: ${u.source || "pending check"}`;
    $("upd-latest-ver").textContent = u.latestVersion ? `v${u.latestVersion}` : "Not checked";
    $("upd-latest-sha").textContent = u.latestCommit ? `Commit ${u.latestCommit}` : "--";
    $("upd-last-check").textContent = u.lastCheckedAt ? `Checked: ${new Date(u.lastCheckedAt).toLocaleString()}` : "Never checked";

    const feedback = $("upd-feedback");
    feedback.classList.add("hidden");

    if (u.error) {
      $("upd-status").textContent = "Check Failed";
      $("apply-updates-btn").disabled = true;
      feedback.className = "alert alert-error";
      feedback.textContent = u.error;
      feedback.classList.remove("hidden");
    } else if (u.updateAvailable === true) {
      $("upd-status").textContent = "Update Available";
      $("apply-updates-btn").disabled = false;
      $("upd-commits-wrap").classList.remove("hidden");
      $("upd-commits-list").innerHTML = (u.commits || [])
        .map((c) => `<li><code>${escapeHtml(c.hash || "")}</code> ${escapeHtml(c.message)}</li>`)
        .join("");
    } else if (u.upToDate === true) {
      $("upd-status").textContent = "Up to Date";
      $("apply-updates-btn").disabled = true;
      $("upd-commits-wrap").classList.add("hidden");
      feedback.className = "alert alert-ok";
      feedback.textContent = `Bot is already up-to-date! (Platform: ${u.platform})`;
      feedback.classList.remove("hidden");
    } else {
      $("upd-status").textContent = "Unknown";
      $("apply-updates-btn").disabled = true;
    }
  }

  function updateLogStreamBadge() {
    const pill = $("log-stream-pill");
    const text = $("log-stream-text");
    const dot = pill?.querySelector(".dot");
    if (!pill || !text || !dot) return;

    if (state.logPaused) {
      pill.className = "stream-pill paused";
      dot.className = "dot";
      const buffered = state.pausedBuffer.length;
      text.textContent = buffered > 0 ? `PAUSED (${buffered} queued)` : "PAUSED";
    } else if (state.logStreamConnected) {
      pill.className = "stream-pill live";
      dot.className = "dot online";
      text.textContent = "LIVE";
    } else {
      pill.className = "stream-pill disconnected";
      dot.className = "dot offline";
      text.textContent = "DISCONNECTED";
    }
  }

  function matchesLogFilters(entry) {
    const lvl = ($("log-level")?.value || "all").toLowerCase();
    const search = ($("log-search")?.value || "").trim().toLowerCase();
    if (lvl !== "all" && entry.level !== lvl) return false;
    if (search && !String(entry.message || "").toLowerCase().includes(search)) return false;
    return true;
  }

  function buildLogLineElement(entry) {
    const row = document.createElement("div");
    row.className = "log-line";
    row.dataset.seq = String(entry.seq || entry.id || "");
    const ts = document.createElement("span");
    ts.className = "log-ts";
    ts.textContent = entry.timestamp;
    const lvl = document.createElement("span");
    lvl.className = `log-lvl-${entry.level}`;
    lvl.textContent = `[${String(entry.level || "info").toUpperCase()}] `;
    const msg = document.createTextNode(entry.message || "");
    row.appendChild(ts);
    row.appendChild(lvl);
    row.appendChild(msg);
    return row;
  }

  function renderAllFilteredLogs({ preserveScroll = false } = {}) {
    const viewer = $("log-viewer");
    const prevScrollHeight = viewer.scrollHeight;
    const prevScrollTop = viewer.scrollTop;

    const filtered = state.logEntries.filter(matchesLogFilters).slice(-MAX_DOM_LOG_LINES);
    viewer.innerHTML = "";
    if (filtered.length === 0) {
      viewer.innerHTML = `<div class="muted center">No matching log entries.</div>`;
      return;
    }
    const frag = document.createDocumentFragment();
    for (const entry of filtered) {
      frag.appendChild(buildLogLineElement(entry));
    }
    viewer.appendChild(frag);

    if (preserveScroll) {
      viewer.scrollTop = prevScrollTop + (viewer.scrollHeight - prevScrollHeight);
    } else if (state.autoScrollLogs) {
      viewer.scrollTop = viewer.scrollHeight;
    }
  }

  function appendIncomingLog(entry) {
    const seq = entry.seq || entry.id;
    if (seq && state.logSeenSeqs.has(seq)) return;
    if (seq) state.logSeenSeqs.add(seq);

    state.logEntries.push(entry);
    if (!state.oldestSeq || (seq && seq < state.oldestSeq)) state.oldestSeq = seq;
    if (!state.newestSeq || (seq && seq > state.newestSeq)) state.newestSeq = seq;

    // Keep browser memory bounded cleanly while older batches remain loadable from DB
    if (state.logEntries.length > MAX_DOM_LOG_LINES * 2) {
      const removed = state.logEntries.shift();
      if (removed?.seq) state.logSeenSeqs.delete(removed.seq);
      state.oldestSeq = state.logEntries[0]?.seq || state.oldestSeq;
    }

    if (!matchesLogFilters(entry)) return;
    const viewer = $("log-viewer");
    const emptyNotice = viewer.querySelector(".muted.center");
    if (emptyNotice) emptyNotice.remove();

    viewer.appendChild(buildLogLineElement(entry));
    while (viewer.childElementCount > MAX_DOM_LOG_LINES) {
      viewer.removeChild(viewer.firstElementChild);
    }
    if (state.autoScrollLogs) {
      viewer.scrollTop = viewer.scrollHeight;
    }
  }

  function formatRelativeOrTime(iso) {
    if (!iso) return "Never";
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return "Unknown";
    return dt.toLocaleString();
  }

  function formatCountdownText(job) {
    if (!job.enabled) return "Paused";
    if (!job.nextPingAt) return "Pending first run";
    const targetMs = new Date(job.nextPingAt).getTime();
    if (Number.isNaN(targetMs)) return "Scheduled";
    const diffSec = Math.max(0, Math.round((targetMs - (Date.now() + state.clockOffsetMs)) / 1000));
    const estSuffix = job.nextPingEstimated ? " (est.)" : "";
    if (diffSec === 0) return `Due now${estSuffix}`;
    if (diffSec < 60) return `Next ping in ${diffSec}s${estSuffix}`;
    const mins = Math.floor(diffSec / 60);
    const secs = diffSec % 60;
    return `Next ping in ${mins}m ${secs}s${estSuffix}`;
  }

  function renderCronCountdowns() {
    if (!state.cronJobs.length) return;
    for (const job of state.cronJobs) {
      const el = document.querySelector(`[data-cron-countdown="${CSS.escape(String(job.id))}"]`);
      if (el) {
        el.textContent = formatCountdownText(job);
      }
    }
  }

  function renderCronJobsError(message) {
    const pill = $("cron-worker-pill");
    const dot = pill.querySelector(".dot");
    const txt = $("cron-worker-text");
    const alert = $("cron-scheduler-alert");

    pill.className = "stream-pill disconnected";
    dot.className = "dot offline";
    txt.textContent = "KEEP-ALIVE SERVICE UNAVAILABLE";
    alert.className = "alert alert-error";
    alert.textContent = message || "Centralized Keep-Alive service cannot currently be reached.";
  }

  function renderCronJobs(data) {
    const jobs = data.jobs || [];
    const scheduler = data.scheduler || {};
    state.cronJobs = jobs;

    if (typeof data.serverTime === "number") {
      state.clockOffsetMs = data.serverTime - Date.now();
    }

    const pill = $("cron-worker-pill");
    const dot = pill.querySelector(".dot");
    const txt = $("cron-worker-text");
    const alert = $("cron-scheduler-alert");

    if (scheduler.active) {
      pill.className = "stream-pill live";
      dot.className = "dot online";
      txt.textContent = "CENTRALIZED SERVICE CONNECTED";
      alert.className = "alert alert-ok";
      alert.textContent =
        scheduler.note || "Scheduled health pings are managed by the centralized Keep-Alive service.";
    } else {
      renderCronJobsError(scheduler.note);
    }

    $("cron-jobs-count").textContent = `${jobs.length} URL${jobs.length === 1 ? "" : "s"} configured`;

    if (jobs.length === 0) {
      $("cron-jobs-body").innerHTML = `<tr><td colspan="5" class="muted center">No health-check URLs registered yet. Click "+ Add URL" above to add one.</td></tr>`;
      return;
    }

    $("cron-jobs-body").innerHTML = jobs
      .map((job) => {
        let statusBadge = `<span class="badge badge-muted">Pending</span>`;
        if (!job.enabled || job.connectionStatus === "disabled") {
          statusBadge = `<span class="badge badge-muted">Disabled</span>`;
        } else if (job.connectionStatus === "online") {
          statusBadge = `<span class="badge badge-ok">Online</span>`;
        } else if (job.connectionStatus === "error") {
          statusBadge = `<span class="badge badge-danger">Error</span>`;
        }

        let httpDisplay = "No execution yet";
        if (job.lastHttpStatus === 0) {
          httpDisplay = "Connection / Timeout Error";
        } else if (job.lastHttpStatus !== null && job.lastHttpStatus !== undefined) {
          httpDisplay = `HTTP ${job.lastHttpStatus}${job.lastResponseMs != null ? ` • ${job.lastResponseMs}ms` : ""}`;
        }

        const lastPingDisplay = job.lastPingAt ? formatRelativeOrTime(job.lastPingAt) : "Never";
        const countdownDisplay = formatCountdownText(job);

        return `
          <tr>
            <td>
              <div class="value-cell"><code>${escapeHtml(job.url)}</code></div>
              ${job.lastError ? `<div class="cron-error-text">${escapeHtml(job.lastError)}</div>` : ""}
            </td>
            <td>
              <div>${statusBadge}</div>
              <div class="muted small">${escapeHtml(httpDisplay)}</div>
            </td>
            <td>
              <select class="input-sm" data-cron-interval data-id="${escapeHtml(job.id)}">
                <option value="1" ${Number(job.intervalMinutes) === 1 ? "selected" : ""}>Every 1 minute</option>
                <option value="2" ${Number(job.intervalMinutes) === 2 ? "selected" : ""}>Every 2 minutes</option>
              </select>
            </td>
            <td>
              <div class="small"><strong>Last Ping:</strong> ${escapeHtml(lastPingDisplay)}</div>
              <div class="muted small"><strong>Next:</strong> <span data-cron-countdown="${escapeHtml(job.id)}">${escapeHtml(countdownDisplay)}</span></div>
            </td>
            <td>
              <div class="row-actions">
                <label class="switch-toggle">
                  <input type="checkbox" data-cron-toggle data-id="${escapeHtml(job.id)}" ${job.enabled ? "checked" : ""} />
                  <span>${job.enabled ? "Enabled" : "Disabled"}</span>
                </label>
                <button class="btn btn-danger btn-sm" data-cron-action="delete" data-id="${escapeHtml(job.id)}">Delete</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");
  }

  async function loadCronJobs() {
    if (state.cronJobs.length === 0) {
      $("cron-jobs-body").innerHTML = `<tr><td colspan="5" class="muted center">Loading jobs from centralized Keep-Alive service...</td></tr>`;
    }
    try {
      const data = await api.getCronJobs();
      renderCronJobs(data);
    } catch (err) {
      renderCronJobsError(err.message);
      if (state.cronJobs.length === 0) {
        $("cron-jobs-body").innerHTML = `<tr><td colspan="5" class="muted center">Unable to load jobs.</td></tr>`;
      }
      throw err;
    }
  }

  async function loadInitialLogs() {
    const data = await api.getLogs({ limit: 200 });
    if (data.retentionNote) $("log-retention-note").textContent = data.retentionNote;

    state.logEntries = [];
    state.logSeenSeqs.clear();
    state.oldestSeq = data.oldestSeq || null;
    state.newestSeq = data.newestSeq || null;
    state.hasMoreLogs = Boolean(data.hasMore);

    for (const entry of data.entries || []) {
      const seq = entry.seq || entry.id;
      if (seq) state.logSeenSeqs.add(seq);
      state.logEntries.push(entry);
    }

    $("load-older-logs-btn").disabled = !state.hasMoreLogs && state.logEntries.length === 0;
    renderAllFilteredLogs();
  }

  async function loadOlderLogs() {
    if (!state.oldestSeq) return;
    const btn = $("load-older-logs-btn");
    btn.disabled = true;
    try {
      const data = await api.getLogs({ limit: 150, beforeSeq: state.oldestSeq });
      const older = (data.entries || []).filter((e) => !state.logSeenSeqs.has(e.seq || e.id));
      if (older.length === 0) {
        state.hasMoreLogs = false;
        showToast("No older logs available.", "warn");
        return;
      }
      for (const e of older) {
        if (e.seq || e.id) state.logSeenSeqs.add(e.seq || e.id);
      }
      state.logEntries = [...older, ...state.logEntries];
      state.oldestSeq = older[0]?.seq || state.oldestSeq;
      state.hasMoreLogs = Boolean(data.hasMore);
      renderAllFilteredLogs({ preserveScroll: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      btn.disabled = !state.hasMoreLogs;
    }
  }

  function disconnectLogStream() {
    if (state.logReconnectTimer) {
      clearTimeout(state.logReconnectTimer);
      state.logReconnectTimer = null;
    }
    if (state.logSource) {
      state.logSource.close();
      state.logSource = null;
    }
    state.logStreamConnected = false;
    updateLogStreamBadge();
  }

  function connectLogStream() {
    disconnectLogStream();
    const qs = state.newestSeq ? `?lastEventId=${encodeURIComponent(state.newestSeq)}` : "";
    const es = new EventSource(`/api/logs/stream${qs}`, { withCredentials: true });
    state.logSource = es;

    es.addEventListener("connected", () => {
      state.logStreamConnected = true;
      updateLogStreamBadge();
    });

    es.addEventListener("log", (ev) => {
      try {
        const entry = JSON.parse(ev.data);
        if (state.logPaused) {
          state.pausedBuffer.push(entry);
          if (state.pausedBuffer.length > 1000) state.pausedBuffer.shift();
          updateLogStreamBadge();
          return;
        }
        appendIncomingLog(entry);
      } catch {}
    });

    es.onerror = () => {
      state.logStreamConnected = false;
      updateLogStreamBadge();
      if (state.logSource) {
        state.logSource.close();
        state.logSource = null;
      }
      if (!state.logReconnectTimer) {
        state.logReconnectTimer = setTimeout(() => {
          state.logReconnectTimer = null;
          connectLogStream();
        }, 3000);
      }
    };
  }

  async function loadLogs() {
    if (state.logEntries.length === 0) {
      await loadInitialLogs();
    } else {
      renderAllFilteredLogs();
    }
    if (!state.logSource && !state.logReconnectTimer) {
      connectLogStream();
    }
  }

  function openEditModal(key) {
    const item = state.configItems.find((i) => i.key === key);
    if (!item) return;
    $("modal-key-name").value = item.key;
    $("modal-key-title").textContent = `Edit ${item.key}`;
    $("modal-key-desc").textContent = item.description;
    $("modal-key-input").value = item.secret ? "" : item.value;
    $("modal-key-input").placeholder = item.secret ? "Enter new secret value" : "Enter value";
    $("modal-restart-note").classList.toggle("hidden", !item.restartRequired);
    $("edit-modal").classList.remove("hidden");
  }

  async function bootstrap() {
    api.onUnauthorized(() => {
      api.setCsrfToken(null);
      if (state.pollTimer) clearInterval(state.pollTimer);
      if (state.uptimeTimer) clearInterval(state.uptimeTimer);
      disconnectLogStream();
      $("app-shell").classList.add("hidden");
      $("auth-screen").classList.remove("hidden");
      checkAuthState();
    });

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && state.startedAtMs) {
        renderLiveUptime();
        loadSystem().catch(() => {});
      }
    });

    await checkAuthState();
  }

  async function checkAuthState() {
    try {
      const pub = await api.getPublicStatus();
      $("auth-status-dot").className = `dot ${pub.connected ? "online" : "offline"}`;
      $("auth-status-text").textContent = `${pub.bot} v${pub.version} • ${pub.status} (${pub.platform})`;
    } catch {}

    let auth;
    try {
      auth = await api.getAuthStatus();
    } catch (err) {
      $("app-shell").classList.add("hidden");
      $("auth-screen").classList.remove("hidden");
      $("login-form").classList.remove("hidden");
      $("setup-form").classList.add("hidden");
      $("login-error").textContent = err?.message || "Unable to reach dashboard API.";
      $("login-error").classList.remove("hidden");
      return;
    }

    if (auth.authenticated) {
      api.setCsrfToken(auth.csrfToken);
      $("auth-screen").classList.add("hidden");
      $("app-shell").classList.remove("hidden");
      const results = await Promise.allSettled([loadSystem(), loadConfig(), loadInitialLogs()]);
      for (const r of results) {
        if (r.status === "rejected" && r.reason?.status !== 401) {
          showToast(r.reason?.message || "Partial load failure", "warn");
        }
      }
      startUptimeClock();
      connectLogStream();
      if (state.pollTimer) clearInterval(state.pollTimer);
      state.pollTimer = setInterval(() => {
        if (state.section === "overview" || state.section === "system") loadSystem().catch(() => {});
      }, 30000);
      if (state.cronPollTimer) clearInterval(state.cronPollTimer);
      state.cronPollTimer = setInterval(() => {
        if (state.section === "cron-jobs") loadCronJobs().catch(() => {});
      }, 45000);
    } else {
      if (state.uptimeTimer) clearInterval(state.uptimeTimer);
      if (state.cronPollTimer) clearInterval(state.cronPollTimer);
      disconnectLogStream();
      $("app-shell").classList.add("hidden");
      $("auth-screen").classList.remove("hidden");
      $("setup-form").classList.toggle("hidden", !auth.setupRequired);
      $("login-form").classList.toggle("hidden", auth.setupRequired);
      $("setup-db-warn").classList.toggle("hidden", auth.dbConnected);
    }
  }

  // Event Listeners
  $("setup-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = $("setup-password").value;
    const conf = $("setup-password-confirm").value;
    const errBox = $("setup-error");
    errBox.classList.add("hidden");
    if (pw !== conf) {
      errBox.textContent = "Passwords do not match.";
      errBox.classList.remove("hidden");
      return;
    }
    try {
      const res = await api.setupOwner(pw);
      api.setCsrfToken(res.csrfToken);
      showToast(res.warning || "Owner account created!", res.warning ? "warn" : "ok");
      await checkAuthState();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    }
  });

  $("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pw = $("login-password").value;
    const errBox = $("login-error");
    errBox.classList.add("hidden");
    try {
      const res = await api.login(pw);
      api.setCsrfToken(res.csrfToken);
      $("login-password").value = "";
      await checkAuthState();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove("hidden");
    }
  });

  $("logout-btn").addEventListener("click", async () => {
    await api.logout().catch(() => {});
    api.setCsrfToken(null);
    if (state.pollTimer) clearInterval(state.pollTimer);
    await checkAuthState();
  });

  $("nav-list").addEventListener("click", (e) => {
    const btn = e.target.closest(".nav-item");
    if (btn?.dataset.section) switchSection(btn.dataset.section);
  });

  document.body.addEventListener("click", (e) => {
    const navBtn = e.target.closest("[data-nav]");
    if (navBtn?.dataset.nav) switchSection(navBtn.dataset.nav);
  });

  $("open-sidebar-btn").addEventListener("click", () => toggleSidebar(true));
  $("close-sidebar-btn").addEventListener("click", () => toggleSidebar(false));
  $("sidebar-backdrop").addEventListener("click", () => toggleSidebar(false));
  $("refresh-now-btn").addEventListener("click", refreshCurrentSection);

  $("env-search").addEventListener("input", renderEnvTable);

  $("env-table-body").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const key = btn.dataset.key;
    const action = btn.dataset.action;

    if (action === "reveal") {
      if (state.revealedSecrets.has(key)) {
        state.revealedSecrets.delete(key);
        renderEnvTable();
        return;
      }
      try {
        const res = await api.revealSecret(key);
        state.revealedSecrets.set(key, res.value);
        renderEnvTable();
      } catch (err) {
        showToast(err.message, "error");
      }
    } else if (action === "edit") {
      openEditModal(key);
    } else if (action === "delete") {
      try {
        const sync = $("env-sync-provider").checked;
        await api.deleteConfig(key, sync);
        state.revealedSecrets.delete(key);
        showToast(`Reset ${key}`);
        await loadConfig();
      } catch (err) {
        showToast(err.message, "error");
      }
    }
  });

  $("add-env-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = $("add-env-key").value;
    const value = $("add-env-value").value;
    const sync = $("env-sync-provider").checked;
    try {
      const res = await api.saveConfig({ [key]: value }, sync);
      $("add-env-value").value = "";
      showToast(res.persistenceNotice || `Saved ${key}`, res.persistedToDb ? "ok" : "warn");
      await loadConfig();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("edit-modal-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = $("modal-key-name").value;
    const value = $("modal-key-input").value;
    const sync = $("env-sync-provider").checked;
    try {
      const res = await api.saveConfig({ [key]: value }, sync);
      $("edit-modal").classList.add("hidden");
      state.revealedSecrets.delete(key);
      showToast(res.persistenceNotice || `Saved ${key}`, res.persistedToDb ? "ok" : "warn");
      await loadConfig();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("modal-close-btn").addEventListener("click", () => $("edit-modal").classList.add("hidden"));
  $("modal-cancel-btn").addEventListener("click", () => $("edit-modal").classList.add("hidden"));

  $("save-bot-config-btn").addEventListener("click", async () => {
    const updates = {};
    document.querySelectorAll("[data-bot-key]").forEach((el) => {
      updates[el.dataset.botKey] = el.value;
    });
    try {
      const res = await api.saveConfig(updates, false);
      showToast(res.persistenceNotice || "Bot configuration saved!", res.persistedToDb ? "ok" : "warn");
      await loadConfig();
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("check-updates-btn").addEventListener("click", async () => {
    try {
      $("check-updates-btn").disabled = true;
      await loadUpdates(true);
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      $("check-updates-btn").disabled = false;
    }
  });

  $("apply-updates-btn").addEventListener("click", async () => {
    try {
      $("apply-updates-btn").disabled = true;
      const res = await api.applyUpdates();
      const feedback = $("upd-feedback");
      feedback.className = `alert ${res.ok ? "alert-ok" : "alert-warn"}`;
      feedback.textContent = res.outcome?.message || res.error || "Update action completed.";
      feedback.classList.remove("hidden");
      showToast(res.ok ? "Update processed" : "Manual update action required", res.ok ? "ok" : "warn");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  $("log-viewer").addEventListener("scroll", () => {
    const viewer = $("log-viewer");
    const nearBottom = viewer.scrollHeight - viewer.scrollTop - viewer.clientHeight < 40;
    state.autoScrollLogs = nearBottom;
  });

  $("log-level").addEventListener("change", () => renderAllFilteredLogs());
  $("log-search").addEventListener("input", () => renderAllFilteredLogs());
  $("load-older-logs-btn").addEventListener("click", loadOlderLogs);

  $("pause-logs-btn").addEventListener("click", () => {
    state.logPaused = !state.logPaused;
    $("pause-logs-btn").textContent = state.logPaused ? "Resume" : "Pause";
    if (!state.logPaused && state.pausedBuffer.length > 0) {
      const queued = state.pausedBuffer.splice(0, state.pausedBuffer.length);
      for (const entry of queued) {
        appendIncomingLog(entry);
      }
    }
    updateLogStreamBadge();
  });

  $("reconnect-logs-btn").addEventListener("click", () => {
    connectLogStream();
    showToast("Reconnecting live log stream...");
  });

  $("jump-bottom-btn").addEventListener("click", () => {
    state.autoScrollLogs = true;
    const viewer = $("log-viewer");
    viewer.scrollTop = viewer.scrollHeight;
  });

  $("clear-logs-btn").addEventListener("click", async () => {
    await api.clearLogs();
    state.logEntries = [];
    state.logSeenSeqs.clear();
    state.pausedBuffer = [];
    state.oldestSeq = null;
    state.newestSeq = null;
    renderAllFilteredLogs();
    updateLogStreamBadge();
    showToast("Logs cleared");
  });

  $("toggle-add-cron-btn").addEventListener("click", () => {
    const form = $("add-cron-form");
    form.classList.toggle("hidden");
    if (!form.classList.contains("hidden")) {
      $("cron-url-input").focus();
    }
  });

  $("cancel-add-cron-btn").addEventListener("click", () => {
    $("add-cron-form").reset();
    $("add-cron-form").classList.add("hidden");
  });

  $("refresh-cron-btn").addEventListener("click", () => {
    loadCronJobs().catch((err) => showToast(err.message, "error"));
  });

  $("add-cron-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const rawUrl = $("cron-url-input").value.trim();
    const intervalMinutes = Number($("cron-interval-input").value || 1);
    const saveBtn = $("save-cron-btn");

    let parsedUrl;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      return showToast("Please enter a valid URL starting with http:// or https://", "error");
    }
    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      return showToast("Only http:// and https:// URLs are supported.", "error");
    }

    try {
      saveBtn.disabled = true;
      const res = await api.addCronJob({ url: rawUrl, intervalMinutes });
      $("add-cron-form").reset();
      $("add-cron-form").classList.add("hidden");
      showToast(res.message || "Cron job registered");
      await loadCronJobs();
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      saveBtn.disabled = false;
    }
  });

  $("cron-jobs-body").addEventListener("change", async (e) => {
    const toggle = e.target.closest("input[data-cron-toggle]");
    if (toggle) {
      const id = toggle.dataset.id;
      const enabled = toggle.checked;
      try {
        toggle.disabled = true;
        await api.updateCronJob(id, { enabled });
        showToast(enabled ? "Keep-alive enabled" : "Keep-alive disabled");
        await loadCronJobs();
      } catch (err) {
        toggle.checked = !enabled;
        showToast(err.message, "error");
      } finally {
        toggle.disabled = false;
      }
      return;
    }

    const sel = e.target.closest("select[data-cron-interval]");
    if (sel) {
      const id = sel.dataset.id;
      const intervalMinutes = Number(sel.value);
      const prevJob = state.cronJobs.find((j) => String(j.id) === String(id));
      const prevInterval = prevJob ? String(prevJob.intervalMinutes) : "1";
      try {
        sel.disabled = true;
        await api.updateCronJob(id, { intervalMinutes });
        showToast(`Interval updated to Every ${intervalMinutes} minute${intervalMinutes === 1 ? "" : "s"}`);
        await loadCronJobs();
      } catch (err) {
        sel.value = prevInterval;
        showToast(err.message, "error");
      } finally {
        sel.disabled = false;
      }
    }
  });

  $("cron-jobs-body").addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-cron-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.cronAction;

    if (action === "delete") {
      const targetJob = state.cronJobs.find((j) => String(j.id) === String(id));
      const label = targetJob ? targetJob.url : id;
      if (!window.confirm(`Delete keep-alive job for ${label}?`)) {
        return;
      }
      try {
        btn.disabled = true;
        await api.deleteCronJob(id);
        showToast("Health endpoint removed");
        await loadCronJobs();
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    }
  });

  $("change-password-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const curr = $("sec-curr-pw").value;
    const next = $("sec-new-pw").value;
    const conf = $("sec-conf-pw").value;
    if (next !== conf) return showToast("New passwords do not match.", "error");
    try {
      const res = await api.changePassword(curr, next);
      api.setCsrfToken(res.csrfToken);
      $("change-password-form").reset();
      showToast(res.message || "Password updated");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  async function triggerRestart() {
    try {
      const res = await api.restartBot();
      showToast(res.message || "Restarting bot...");
    } catch (err) {
      showToast(err.message, "error");
    }
  }
  $("ov-restart-btn").addEventListener("click", triggerRestart);
  $("banner-restart-btn").addEventListener("click", triggerRestart);

  bootstrap();
})();
