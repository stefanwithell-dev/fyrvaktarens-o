// Plays the start of a real duel against `npx wrangler dev --port 8787`: one person, one computer.
// Clear .wrangler/state first if online-bots.mjs already spent today's cap.
const base = 'ws://localhost:8787';
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
function bot(path) {
  const ws = new WebSocket(base + path);
  const inbox = [];
  ws.onmessage = (e) => { if (e.data !== 'pong') inbox.push(JSON.parse(e.data)); };
  const opened = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  return {
    opened, inbox, send: (m) => ws.send(JSON.stringify(m)),
    async wait(pred, ms = 5000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { const hit = [...inbox].reverse().find(pred); if (hit) return hit; await new Promise((r) => setTimeout(r, 50)); }
      throw new Error('timed out');
    },
  };
}
const id = 'duel-host-1234';
const lobby = bot('/api/lobby'); await lobby.opened;
lobby.send({ t: 'hello', id, name: 'Stefan' });
lobby.send({ t: 'create-room', seats: 2 });
const { code } = await lobby.wait((m) => m.t === 'room-created');
ok(!!code, `duel room ${code} created with the real rules`);
const room = bot(`/api/room/${code}?id=${id}&name=Stefan`); await room.opened;
await room.wait((m) => m.t === 'room');
room.send({ t: 'start' });
let st = await room.wait((m) => m.t === 'room' && m.phase === 'playing');
const me = st.game.duel.players.player;
ok(st.game.duel.layout === 'duel' && me.hand.length === 5, 'duel island dealt, five cards in hand');
ok(st.game.duel.players.cpu.hand.length === 0 && st.game.handCounts.cpu === 5, "the computer's cards are hidden");
ok(!JSON.stringify(st).includes('"rng"'), 'dice generator never reaches the phone');
room.send({ t: 'move', action: { type: 'research', tech: 'nonsense' } });
ok(!!(await room.wait((m) => m.t === 'error')), 'a bad move is refused');
// Try each card next to my own buildings until one may be built there.
const mine = st.game.duel.grid.flat().filter((tile) => tile.owner === 'player');
const spots = [...new Set(mine.flatMap((tile) => [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dr, dc]) => `${tile.row + dr},${tile.column + dc}`)))];
let built = null;
for (const spot of spots) {
  const [row, column] = spot.split(',').map(Number);
  for (let card = 0; card < 5 && !built; card++) {
    const seen = room.inbox.length;
    room.send({ t: 'move', action: { type: 'build', row, column, card } });
    await new Promise((r) => setTimeout(r, 300));
    built = room.inbox.slice(seen).find((m) => m.t === 'room' && m.game?.duel.grid[row][column].owner === 'player') ?? null;
  }
  if (built) break;
}
ok(built && built.game.duel.players.player.actionsRemaining === 2, 'a building went up and one action was spent');
room.send({ t: 'done' });
st = await room.wait((m) => m.t === 'room' && m.round === 2);
ok(st.turn === 0 && st.game.duel.cycleStep === 2 && st.game.duel.cpuLog.length > 0, 'computer played its turn, next round is mine');
console.log(`state sent to the phone: ${Math.round(JSON.stringify(st).length / 1024)} kB`);
process.exit();
