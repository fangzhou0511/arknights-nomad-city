/**
 * Shows an AI how its cards look. Only a browser can draw them, so the desk
 * asks the open creator: one request always waits there and is answered as
 * soon as an AI wants to see a card, even while the window lies behind others.
 */
import { useEffect } from "react";
import { desk, deskThere } from "./ai-link.ts";
import { sideOf, sidesOf, needs, type Side } from "./face/card.ts";
import { lookOf, paint } from "./face/draw.ts";
import { prepare } from "./face/kit.ts";
import { unsaid } from "./follow-words.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";

export type SentFace = {
  key: string;
  label: string;
  notes: string[];
  /** JPEG as a data URL; none where the author has a whole picture. */
  image?: string;
};
const MOST = 40;
/** Wide enough to read every word. */
const WIDTH = 720;

function notesOf(pack: CardPack, card: number, side: Side, el: HTMLElement) {
  const look = lookOf(el as HTMLCanvasElement);
  const notes = (look?.tight ?? []).map(({ words, cut }) =>
    cut
      ? `「${words}…」放不下，后面的印不出来`
      : `「${words}…」字缩得很小，看不清`,
  );
  const half = side.half && sideOf(side.path, side.half);
  if (half)
    for (const skill of unsaid(pack.cards[card], half))
      notes.push(`牌面文字里没有提到技能「${skill.name}」`);
  if (half && look?.places && look.places.paper < 480)
    notes.push("文字太多，白纸顶到了头像下面");
  return notes;
}
export async function facesOf(pack: CardPack): Promise<SentFace[]> {
  const out: SentFace[] = [];
  const used = new Set<string>();
  for (const [i, def] of pack.cards.entries())
    for (const side of sidesOf(pack, def)) {
      if (out.length >= MOST) return out;
      const plain = side.key.replace(/[^\w-]+/g, "-") || "card";
      let key = plain;
      for (let n = 2; used.has(key); n++) key = `${plain}-${n}`;
      used.add(key);
      const label = side.half ? `${def.name} · ${side.label} 面` : side.label;
      if (side.whole) {
        out.push({ key, label, notes: ["用的是整张图片，face 不起作用"] });
        continue;
      }
      await prepare(needs(side));
      let el = paint(side.painting, 0.1);
      el = paint(side.painting, (0.1 * WIDTH) / el.width);
      out.push({
        key,
        label,
        notes: notesOf(pack, i, side, el),
        image: el.toDataURL("image/jpeg", 0.86),
      });
    }
  return out;
}

export function useFaceDesk(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const stop = new AbortController();
    const rest = (ms: number) => new Promise((done) => setTimeout(done, ms));
    void (async () => {
      if (!(await deskThere())) return;
      while (!stop.signal.aborted)
        try {
          for (const id of await desk.wanted(stop.signal)) {
            const { rev, pack } = await desk.get(id);
            let faces: SentFace[] = [];
            let error: string | undefined;
            try {
              faces = await facesOf(pack);
            } catch (e) {
              error = e instanceof Error ? e.message : "画不出来";
            }
            await desk.show(id, { rev, faces, error });
          }
        } catch {
          // Closed, or the game is starting again.
          if (!stop.signal.aborted) await rest(4000);
        }
    })();
    return () => stop.abort();
  }, [on]);
}
