/** Room codes: four characters without look-alikes such as 0/O and 1/I. */
export const ROOM_CODE = /^[A-HJ-NP-Z2-9]{4}$/;
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join('');
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
}

/** A short, safe display name. */
export function cleanName(raw: unknown): string {
  return Array.from(String(raw ?? '')).filter((char) => char >= ' ' && char !== '<' && char !== '>').join('').trim().slice(0, 20) || 'Fyrvaktare';
}

/** A player id the client made up and keeps in localStorage. */
export function cleanId(raw: unknown): string | null {
  const id = String(raw ?? '');
  return /^[A-Za-z0-9_-]{8,40}$/.test(id) ? id : null;
}
