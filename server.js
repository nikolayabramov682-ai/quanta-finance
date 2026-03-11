const http = require('http');
const { WebSocketServer } = require('ws');
const fs   = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

// ── HTTP ──────────────────────────────────────────────────────
const server = http.createServer((req, res) => {
  fs.readFile(path.join(__dirname, 'index.html'), (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(data);
  });
});

// ── STATE ─────────────────────────────────────────────────────
const clients   = new Map(); // ws → { nick, score, level }
const leaderboard = [];       // [{ nick, score, date }] top 50

function updateLeaderboard(nick, score) {
  const existing = leaderboard.findIndex(e => e.nick === nick);
  if (existing >= 0) {
    if (score > leaderboard[existing].score) leaderboard[existing].score = score;
  } else {
    leaderboard.push({ nick, score, date: new Date().toISOString().slice(0,10) });
  }
  leaderboard.sort((a,b) => b.score - a.score);
  if (leaderboard.length > 50) leaderboard.length = 50;
}

function getTopBoard() {
  return leaderboard.slice(0, 15).map((e, i) => ({ ...e, rank: i+1 }));
}

function broadcastLive() {
  // Build live players list
  const live = [];
  clients.forEach(c => { if (c.nick) live.push({ nick: c.nick, score: c.score, level: c.level }); });
  live.sort((a,b) => b.score - a.score);
  const msg = JSON.stringify({ type: 'live', players: live.slice(0, 10) });
  clients.forEach((_, ws) => { if (ws.readyState === 1) ws.send(msg); });
}

// ── WS ────────────────────────────────────────────────────────
const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  clients.set(ws, { nick: null, score: 0, level: 1 });

  // Send current leaderboard + live on connect
  ws.send(JSON.stringify({ type: 'board', top: getTopBoard() }));

  ws.on('message', raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const c = clients.get(ws);

    if (msg.type === 'join') {
      c.nick  = (msg.nick || 'Аноним').slice(0, 20);
      c.score = 0;
      c.level = 1;
      ws.send(JSON.stringify({ type: 'joined', nick: c.nick }));
      broadcastLive();
    }

    if (msg.type === 'score') {
      c.score = msg.score || 0;
      c.level = msg.level || 1;
      broadcastLive();
    }

    if (msg.type === 'gameover') {
      c.score = msg.score || 0;
      if (c.nick && c.score > 0) {
        updateLeaderboard(c.nick, c.score);
        // Broadcast updated board to all
        const boardMsg = JSON.stringify({ type: 'board', top: getTopBoard() });
        clients.forEach((_, w) => { if (w.readyState === 1) w.send(boardMsg); });
      }
      broadcastLive();
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    broadcastLive();
  });
});

// Broadcast live every 2 sec
setInterval(broadcastLive, 2000);

server.listen(PORT, () => console.log(`🐋 Quanta Finance: http://localhost:${PORT}`));
