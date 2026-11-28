const mongoose = require("mongoose");

function healthHandler(req, res) {
  const dbConnected = Boolean(mongoose.connection && mongoose.connection.readyState === 1);
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.status(200).json({
    status: "healthy",
    timestamp: Date.now(),
    uptime: Math.floor(process.uptime()),
    database: dbConnected ? "connected" : "disconnected",
  });
}

module.exports = healthHandler;
