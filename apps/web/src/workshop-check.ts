import {
  FAN_CARDS,
  fanSelection,
  fanMode,
} from "../../../packages/shared/fan-cards.ts";
import { fanModule } from "../../../packages/rules/src/fan/index.ts";
import { tableShortages } from "../../../packages/rules/src/scenario.ts";
import type { Pack } from "./diy.ts";

/** Look at the raw lists before fanSelection removes repeats and all but the last scenario. */
export function checkSelection(groups: Pick<Pack, "name" | "cards">[]) {
  const from = new Map<string, string[]>();
  for (const p of groups)
    for (const id of p.cards) from.set(id, [...(from.get(id) ?? []), p.name]);
  const ids = [...from.keys()];
  const index = new Map(FAN_CARDS.map((c) => [c.id, c]));
  const label = (id: string) => {
    const card = index.get(id);
    return (
      (from.get(id)?.filter(Boolean).join("、") || card?.pack?.name || "内置") +
      "「" +
      (card?.name ?? id) +
      "」"
    );
  };
  const blocked: string[] = [],
    notes: string[] = [],
    repeats: string[] = [];
  const scenarios = ids.filter((id) => index.get(id)?.category === "scenario");
  if (scenarios.length > 1)
    blocked.push(
      "一局只能用一个剧本，请选一组保留。" + scenarios.map(label).join("、"),
    );
  const replacements = new Map<string, string[]>();
  for (const id of ids) {
    const card = index.get(id);
    if (!card) blocked.push(label(id) + " 未安装或当前版本不支持");
    if (from.get(id)!.length > 1)
      repeats.push(label(id) + " 重复选入，只计一次");
    for (const target of fanModule(id)?.replaces ?? [])
      replacements.set(target, [...(replacements.get(target) ?? []), id]);
  }
  for (const [target, choices] of replacements) {
    if (choices.length < 2) continue;
    // fanContent takes the first claimant in registry order, sorting custom modules by ID.
    const ordered = FAN_CARDS.filter((c) => choices.includes(c.id)).sort(
      (a, b) =>
        a.pack && b.pack
          ? a.id < b.id
            ? -1
            : 1
          : Number(!!a.pack) - Number(!!b.pack),
    );
    const [first, ...rest] = ordered;
    notes.push(
      label(first.id) +
        " 替换「" +
        (first.replaces ?? target) +
        "」，" +
        rest.map((v) => label(v.id)).join("、") +
        " 同样指定了这张卡，将额外加入",
    );
  }
  const final = fanSelection(ids);
  if (scenarios.length === 1) {
    const mode = fanMode(final, {
      expansion: false,
      oripathy: false,
      expert: false,
    });
    for (const why of tableShortages(undefined, { ...mode, fanCards: final }))
      notes.push("建房时请核对人数和扩展，" + why);
  }
  return { blocked, notes, repeats, final };
}
