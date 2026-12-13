export const CHAT_LIMIT = 120;
export const CHAT_HISTORY = 40;
export const CHAT_WINDOW_MS = 5000;
export type ChatLine = {
  id: string;
  playerId: string;
  name: string;
  text: string;
  at: number;
};

/** Only accepted lines count. Two messages in a burst lock the seat from the second. */
export function chatCooldown(
  lines: readonly ChatLine[],
  playerId: string,
  now: number,
) {
  let last: number | undefined;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.playerId !== playerId) continue;
    if (last !== undefined)
      return last - line.at < CHAT_WINDOW_MS ? last + CHAT_WINDOW_MS - now : 0;
    if (now - line.at >= CHAT_WINDOW_MS) return 0;
    last = line.at;
  }
  return 0;
}
