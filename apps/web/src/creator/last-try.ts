/** What happened when a draft was last tried, to tell an AI about it. */
export type LastTry = { card: string; lines: string[]; troubles: string[] };
export const lastTry = new Map<string, LastTry>();
