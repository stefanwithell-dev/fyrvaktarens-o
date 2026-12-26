import type { Env } from './env';
import { ROOM_CODE } from '../src/app/online/room-core';
import { json } from './util';
export { Lobby } from './lobby';
export { GameRoom } from './room';

/**
 * Runs only for /api/* (see run_worker_first in wrangler.json). Every other request is a
 * static file and never reaches this code, so page loads stay free.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] !== 'api') return env.ASSETS.fetch(request);

    if (parts[1] === 'usage' && parts.length === 2) return lobby(env).fetch(request);

    if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'WebSocket krävs.' }, 426);

    if (parts[1] === 'lobby' && parts.length === 2) return lobby(env).fetch(request);

    if (parts[1] === 'room' && parts.length === 3) {
      const code = parts[2].toUpperCase();
      if (!ROOM_CODE.test(code)) return json({ error: 'Okänd kod.' }, 404);
      return env.ROOM.get(env.ROOM.idFromName(code)).fetch(request);
    }
    return json({ error: 'Finns inte.' }, 404);
  },
} satisfies ExportedHandler<Env>;

function lobby(env: Env): DurableObjectStub {
  return env.LOBBY.get(env.LOBBY.idFromName('main'));
}
