export const normalizeName = (s: string) => s.toLowerCase().replace(/\.exe$/, '').replace(/[^a-z0-9]/g, '');

/** A process name that stands in for the game: one contains the other, both long enough that a short title matches nothing by accident. */
export function looselyMatchesGame(name: string, gameName: string): boolean {
  const n = normalizeName(name);
  const game = normalizeName(gameName);
  return game.length >= 4 && n.length >= 4 && (n.includes(game) || game.includes(n));
}
