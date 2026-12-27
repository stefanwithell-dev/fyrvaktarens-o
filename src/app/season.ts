/** December, January and February, as Date counts months. */
const WINTER_MONTHS = [11, 0, 1];

/**
 * True when the game should wear its winter look, by the date on the player's own device.
 * `?tema=vinter` and `?tema=vanligt` in the address show either look at any time of the year.
 */
export function isWinter(date = new Date(), query = typeof location === 'undefined' ? '' : location.search): boolean {
  const wanted = new URLSearchParams(query).get('tema');
  if (wanted === 'vinter') return true;
  if (wanted === 'vanligt') return false;
  return WINTER_MONTHS.includes(date.getMonth());
}
