function securityHeaders(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none';"
  );
  next();
}

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 100, message = "Too many requests. Please try again later." } = {}) {
  const buckets = new Map();

  return (req, res, next) => {
    const ip =
      String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown")
        .split(",")[0]
        .trim();
    const now = Date.now();
    let entry = buckets.get(ip);

    if (!entry || now - entry.start > windowMs) {
      entry = { count: 0, start: now };
      buckets.set(ip, entry);
    }

    entry.count += 1;

    if (buckets.size > 2000) {
      for (const [key, val] of buckets.entries()) {
        if (now - val.start > windowMs) buckets.delete(key);
      }
    }

    if (entry.count > max) {
      return res.status(429).json({ ok: false, error: message });
    }

    next();
  };
}

function maskSecret(val) {
  if (val === undefined || val === null) return "";
  const str = String(val);
  if (!str) return "";
  if (str.length <= 6) return "••••••";
  return `${str.slice(0, 3)}••••••${str.slice(-3)}`;
}

function isMutatingMethod(method) {
  return ["POST", "PUT", "PATCH", "DELETE"].includes(String(method || "").toUpperCase());
}

function csrfProtection(req, res, next) {
  if (!isMutatingMethod(req.method)) return next();

  // Login and initial setup are exempted from token-in-session requirement,
  // but still enforce JSON content-type or same-origin header when present.
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host !== host) {
        return res.status(403).json({ ok: false, error: "CSRF validation failed: cross-origin request rejected." });
      }
    } catch {
      return res.status(403).json({ ok: false, error: "CSRF validation failed: invalid Origin." });
    }
  }

  if (req.path === "/auth/login" || req.path === "/auth/setup" || req.path === "/api/auth/login" || req.path === "/api/auth/setup") {
    return next();
  }

  // Let unauthenticated requests reach route-level requireAuth (401)
  if (!req.authSession) {
    return next();
  }

  const headerToken = req.headers["x-csrf-token"];
  const expectedToken = req.authSession.csrfToken;
  if (!expectedToken || !headerToken || headerToken !== expectedToken) {
    return res.status(403).json({ ok: false, error: "CSRF token missing or invalid." });
  }

  next();
}

module.exports = {
  securityHeaders,
  createRateLimiter,
  maskSecret,
  csrfProtection,
};
