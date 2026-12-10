const express = require("express");
const http = require("http");
const path = require("path");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = process.env.PORT || 3000;
const CONTROL_TOKEN = process.env.CONTROL_TOKEN;
if (!CONTROL_TOKEN) {
  console.error("Missing CONTROL_TOKEN environment variable. Set a long random secret before starting.");
  process.exit(1);
}

const app = express();
app.disable("x-powered-by");
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));

app.get("/health", (_req, res) => res.status(200).json({ ok: true, service: "tui-touch-detection" }));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 256 * 1024 });

let controller = null;
let latestSnapshot = {
  type: "snapshot",
  connected: false,
  points: [],
  width: 1,
  height: 1,
  sentAt: Date.now()
};

function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}
function broadcast(data, except = null) {
  const raw = JSON.stringify(data);
  for (const client of wss.clients) {
    if (client !== except && client.readyState === WebSocket.OPEN && client.role === "viewer") {
      client.send(raw);
    }
  }
}

wss.on("connection", (ws) => {
  ws.role = "unverified";
  ws.isAlive = true;

  ws.on("pong", () => { ws.isAlive = true; });

  ws.on("message", (buffer) => {
    let msg;
    try { msg = JSON.parse(buffer.toString()); }
    catch { send(ws, { type: "error", message: "Invalid JSON message." }); return; }

    if (ws.role === "unverified") {
      if (msg.type !== "hello" || !["controller", "viewer"].includes(msg.role)) {
        send(ws, { type: "error", message: "Send a valid hello message first." });
        ws.close(1008, "Authentication required");
        return;
      }
      if (msg.role === "controller") {
        if (typeof msg.token !== "string" || msg.token !== CONTROL_TOKEN) {
          send(ws, { type: "error", message: "Controller token is incorrect." });
          ws.close(1008, "Unauthorized");
          return;
        }
        if (controller && controller.readyState === WebSocket.OPEN) {
          send(ws, { type: "error", message: "Another controller is already connected." });
          ws.close(1013, "Controller already connected");
          return;
        }
        ws.role = "controller";
        controller = ws;
        send(ws, { type: "ready", role: "controller" });
        broadcast({ type: "controller-status", connected: true });
      } else {
        ws.role = "viewer";
        send(ws, { type: "ready", role: "viewer" });
        send(ws, latestSnapshot);
        send(ws, { type: "controller-status", connected: !!(controller && controller.readyState === WebSocket.OPEN) });
      }
      return;
    }

    if (ws.role === "controller" && msg.type === "touch") {
      if (!Array.isArray(msg.points) || msg.points.length > 64) return;
      const width = Math.max(1, Math.min(10000, Number(msg.width) || 1));
      const height = Math.max(1, Math.min(10000, Number(msg.height) || 1));
      const points = msg.points.map(p => ({
        id: String(p.id).slice(0, 40),
        x: Math.max(0, Math.min(1, Number(p.x) || 0)),
        y: Math.max(0, Math.min(1, Number(p.y) || 0))
      }));
      latestSnapshot = {
        type: "snapshot",
        connected: true,
        points,
        width,
        height,
        sentAt: Date.now()
      };
      broadcast(latestSnapshot);
    } else if (ws.role === "controller" && msg.type === "controller-status") {
      broadcast({ type: "controller-status", connected: !!msg.connected });
    }
  });

  ws.on("close", () => {
    if (controller === ws) {
      controller = null;
      latestSnapshot = { ...latestSnapshot, connected: false, points: [], sentAt: Date.now() };
      broadcast({ type: "controller-status", connected: false });
      broadcast(latestSnapshot);
    }
  });

  ws.on("error", () => {});
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30000);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`TUI Touch Detection listening on port ${PORT}`);
});

process.on("SIGTERM", () => {
  clearInterval(heartbeat);
  server.close(() => process.exit(0));
});
