// Plays a match with three bots against `npx wrangler dev --port 8787 --var ALLOW_TEST_ENGINE:1`.
// Takes about 70 s, because it waits for the computer to take over a dropped seat.
// Clear .wrangler/state first: the daily cap test expects no matches started today.
const base = 'ws://localhost:8787';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function bot(path, label) {
  const ws = new WebSocket(base + path);
  const inbox = [];
  const waiters = [];
  ws.onmessage = (e) => { if (e.data === 'pong') return; const m = JSON.parse(e.data); inbox.push(m); waiters.forEach((w) => w()); };
  const closed = new Promise((r) => { ws.onclose = (e) => r(e.code); });
  const opened = new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); opened.catch(() => {});
  return {
    ws, inbox, closed, opened, label,
    send: (m) => ws.send(JSON.stringify(m)),
    async wait(pred, ms = 5000) {
      const end = Date.now() + ms;
      while (Date.now() < end) { const hit = [...inbox].reverse().find(pred); if (hit) return hit; await new Promise((r) => { waiters.push(r); setTimeout(r, 100); }); }
      throw new Error(`${label}: timed out`);
    },
  };
}
const ok = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) process.exitCode = 1; };
const ids = { a: 'host-aaaaaaaa', b: 'bob-bbbbbbbb', c: 'cia-cccccccc' };

// Lobby
const la = bot('/api/lobby', 'A'), lb = bot('/api/lobby', 'B'), lc = bot('/api/lobby', 'C');
await Promise.all([la.opened, lb.opened, lc.opened]);
la.send({ t: 'hello', id: ids.a, name: 'Stefan' }); lb.send({ t: 'hello', id: ids.b, name: 'Bo' }); lc.send({ t: 'hello', id: ids.c, name: 'Cia<script>' });
const pres = await la.wait((m) => m.t === 'presence' && m.players.length === 3);
ok(pres.players.some((p) => p.name === 'Ciascript'), 'presence lists three, names cleaned');
la.send({ t: 'create-room', seats: 4, engine: 'count' });
const created = await la.wait((m) => m.t === 'room-created');
const code = created.code;
ok(/^[A-HJ-NP-Z2-9]{4}$/.test(code), 'room created ' + code);
la.send({ t: 'invite', to: ids.b, code });
const inv = await lb.wait((m) => m.t === 'invite');
ok(inv.code === code && inv.from.name === 'Stefan', 'invite reaches Bo');

// Room
const ra = bot(`/api/room/${code}?id=${ids.a}&name=Stefan`, 'RA');
await ra.opened;
let st = await ra.wait((m) => m.t === 'room');
ok(st.you === 0 && st.phase === 'lobby', 'host sits in seat 0');
ra.send({ t: 'seat', index: 1, kind: 'cpu' }); ra.send({ t: 'seat', index: 2, kind: 'cpu' }); ra.send({ t: 'seat', index: 3, kind: 'cpu' });
await ra.wait((m) => m.t === 'room' && m.seats[3].kind === 'cpu');
const late = bot(`/api/room/${code}?id=${ids.b}&name=Bo`, 'early');
ok(await late.opened.then(() => false, () => true), 'joining is refused when computers have every seat');
ra.send({ t: 'seat', index: 1, kind: 'open' }); ra.send({ t: 'seat', index: 2, kind: 'open' });
await ra.wait((m) => m.t === 'room' && m.seats[2].kind === 'open');
const rb = bot(`/api/room/${code}?id=${ids.b}&name=Bo`, 'RB'), rc = bot(`/api/room/${code}?id=${ids.c}&name=Cia`, 'RC');
await Promise.all([rb.opened, rc.opened]);
await ra.wait((m) => m.t === 'room' && m.seats[1].kind === 'human' && m.seats[2].kind === 'human');
rb.send({ t: 'start' });
ok((await rb.wait((m) => m.t === 'error')).text.includes('värden'), 'only host can start');
ra.send({ t: 'start' });
st = await ra.wait((m) => m.t === 'room' && m.phase === 'playing');
ok(st.turn === 0 && st.turnDeadline > Date.now(), 'match starts on host turn with a clock');
rb.send({ t: 'move', action: { add: 2 } });
ok((await rb.wait((m) => m.t === 'error' && m.text.includes('tur'))), 'Bo cannot move on host turn');
ra.send({ t: 'move', action: { add: 3 } }); ra.send({ t: 'move', action: { add: 1 } }); ra.send({ t: 'done' });
st = await rb.wait((m) => m.t === 'room' && m.turn === 1);
ok(st.game.scores[0] === 4, 'host made both moves before the turn passed');
rb.send({ t: 'move', action: { add: 2 } }); rb.send({ t: 'done' });
st = await rc.wait((m) => m.t === 'room' && m.turn === 2);
ok(st.game.scores[1] === 2, 'Bo moved on his turn');
const t0 = Date.now();
rc.ws.close();
console.log('Cia dropped on her turn, waiting for the computer to take over…');
st = await ra.wait((m) => m.t === 'room' && m.turn === 0 && m.round === 2, 75000);
ok(st.game.scores[2] === 1 && st.game.scores[3] === 1, `computer played Cia and seat 4 after ${Math.round((Date.now() - t0) / 1000)} s`);
ok(st.seats[2].connected === false, 'Cia shows as disconnected');
const rc2 = bot(`/api/room/${code}?id=${ids.c}&name=Cia`, 'RC2');
st = await rc2.wait((m) => m.t === 'room');
ok(st.you === 2, 'Cia gets her seat back');

// Flood guard
const flood = bot('/api/lobby', 'flood'); await flood.opened;
for (let i = 0; i < 60; i++) flood.send({ t: 'status', room: null });
ok((await flood.closed) === 4008, 'flooding socket is closed');

// Daily cap
let refused = null;
for (let i = 0; i < 25 && !refused; i++) {
  la.send({ t: 'create-room', seats: 2, engine: 'count' });
  const m = await la.wait((x) => (x.t === 'room-created' && !la.inbox.slice(0, -1).includes(x)) || x.t === 'room-refused');
  la.inbox.length = 0;
  if (m.t === 'room-refused') refused = i;
  await sleep(150);
}
const usage = await (await fetch('http://localhost:8787/api/usage')).json();
ok(refused === usage.gamesPerDay - 1 && usage.gamesStarted === usage.gamesPerDay, `daily cap stops at ${usage.gamesPerDay} (refused at try ${refused + 1}, usage ${usage.gamesStarted})`);
process.exit();
