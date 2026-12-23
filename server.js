const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true }));

io.on("connection", socket => {
  socket.on("join-room", room => {
    room = String(room || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    if (!room) return;
    const existing = io.sockets.adapter.rooms.get(room);
    const peers = existing ? [...existing] : [];
    socket.join(room);
    socket.data.room = room;
    socket.emit("room-joined", { room, peers });
    socket.to(room).emit("peer-joined", { id: socket.id });
  });

  socket.on("sync", data => {
    const room = socket.data.room;
    if (!room || !data || !["play", "pause", "seek"].includes(data.type)) return;
    socket.to(room).emit("sync", {
      type: data.type,
      time: Number.isFinite(Number(data.time)) ? Number(data.time) : 0,
      sentAt: Date.now()
    });
  });

  socket.on("webrtc-signal", payload => {
    const room = socket.data.room;
    if (!room || !payload || !payload.to || !payload.signal) return;
    io.to(payload.to).emit("webrtc-signal", {
      from: socket.id,
      signal: payload.signal
    });
  });

  socket.on("disconnect", () => {
    if (socket.data.room) socket.to(socket.data.room).emit("peer-left", { id: socket.id });
  });
});

const port = process.env.PORT || 3000;
server.listen(port, "0.0.0.0", () => console.log(`Double Cinema listening on ${port}`));
