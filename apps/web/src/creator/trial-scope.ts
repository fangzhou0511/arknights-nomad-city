import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { moduleId } from "../../../../packages/rules/src/mods/register.ts";
import type { TrialScope } from "./bench.ts";
import { library } from "../diy.ts";
import { checkSelection } from "../workshop-check.ts";
import { usePack } from "../card-packs.ts";
import { finishDraft } from "./draft-file.ts";

export function trialPack(pack: CardPack, main: string, scope?: TrialScope) {
  const ids = new Set(scope?.cards ?? [main]);
  if (!ids.has(main)) throw Error("选卡中缺少要试玩的卡");
  const cards = pack.cards.filter((c) => ids.has(c.id));
  if (cards.length !== ids.size)
    throw Error("已选卡中有卡被删除或改过编号，请重新选卡");
  // A trial can omit the chapters and dependencies of the full campaign.
  const { campaign: _campaign, ...standalone } = pack;
  return { ...standalone, cards };
}

export function prepareTrial(
  ready: CardPack,
  main: string,
  scope?: TrialScope,
) {
  const def = ready.cards.find((c) => c.id === main);
  if (!def) throw Error("找不到要试玩的卡");
  const outside = scope?.outside ?? [];
  if (outside.length) {
    const have = new Set(library().flatMap((g) => g.cards));
    if (outside.some((id) => !have.has(id)))
      throw Error("试玩所用的外部模组已卸载或版本改变，请装回原版或重新选卡");
  }
  const hash = usePack(ready);
  const own = ready.cards.map((c) => moduleId(hash, c.id));
  const checked = checkSelection([
    { name: "草稿", cards: own },
    { name: "已安装模组", cards: outside },
  ]);
  if (checked.blocked.length) throw Error(checked.blocked.join("。"));
  return { def, hash, scope, notes: [...checked.notes, ...checked.repeats] };
}

export async function trialSubject(
  pack: CardPack,
  main: string,
  scope?: TrialScope,
) {
  return prepareTrial(
    await finishDraft(trialPack(pack, main, scope)),
    main,
    scope,
  );
}
