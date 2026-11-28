(function () {
  let csrfToken = null;
  let onUnauthorized = null;

  async function request(url, options = {}) {
    const method = (options.method || "GET").toUpperCase();
    const headers = { ...(options.headers || {}) };

    if (options.body !== undefined && !(options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && csrfToken) {
      headers["X-CSRF-Token"] = csrfToken;
    }

    const res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: "same-origin",
      body: options.body !== undefined && typeof options.body !== "string"
        ? JSON.stringify(options.body)
        : options.body,
    });

    const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));

    if (res.status === 401 && typeof onUnauthorized === "function") {
      onUnauthorized();
    }

    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  window.DashboardAPI = {
    setCsrfToken(token) { csrfToken = token || null; },
    onUnauthorized(cb) { onUnauthorized = cb; },
    getPublicStatus: () => request("/api/status"),
    getAuthStatus: () => request("/api/auth/status"),
    setupOwner: (password) => request("/api/auth/setup", { method: "POST", body: { password } }),
    login: (password) => request("/api/auth/login", { method: "POST", body: { password } }),
    logout: () => request("/api/auth/logout", { method: "POST" }),
    changePassword: (currentPassword, newPassword) =>
      request("/api/auth/password", { method: "POST", body: { currentPassword, newPassword } }),
    getSystem: () => request("/api/system"),
    restartBot: () => request("/api/system/restart", { method: "POST" }),
    getConfig: () => request("/api/config"),
    revealSecret: (key) => request("/api/config/reveal", { method: "POST", body: { key } }),
    saveConfig: (updates, syncProvider = false) =>
      request("/api/config", { method: "PUT", body: { updates, syncProvider } }),
    deleteConfig: (key, syncProvider = false) =>
      request(`/api/config/${encodeURIComponent(key)}?syncProvider=${syncProvider}`, { method: "DELETE" }),
    getUpdates: () => request("/api/updates"),
    checkUpdates: () => request("/api/updates/check", { method: "POST" }),
    applyUpdates: () => request("/api/updates/apply", { method: "POST" }),
    getLogs: ({ level = "all", limit = 150, search = "", beforeSeq = "", afterSeq = "" } = {}) => {
      const qs = new URLSearchParams({ level, limit: String(limit), search });
      if (beforeSeq) qs.set("beforeSeq", String(beforeSeq));
      if (afterSeq) qs.set("afterSeq", String(afterSeq));
      return request(`/api/logs?${qs.toString()}`);
    },
    clearLogs: () => request("/api/logs", { method: "DELETE" }),
    getCronJobs: () => request("/api/cron-jobs"),
    addCronJob: (payload) => request("/api/cron-jobs", { method: "POST", body: payload }),
    updateCronJob: (id, payload) =>
      request(`/api/cron-jobs/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
    deleteCronJob: (id) =>
      request(`/api/cron-jobs/${encodeURIComponent(id)}`, { method: "DELETE" }),
    getCronJobHistory: (id) =>
      request(`/api/cron-jobs/${encodeURIComponent(id)}/history`),
  };
})();
