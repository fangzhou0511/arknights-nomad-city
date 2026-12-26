import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
export function sourcePath(card: ModuleDef, path: string) {
  let current: any = card;
  const out: string[] = [];
  for (let key of path.split(".")) {
    if (Array.isArray(current) && /^\d+$/.test(key)) {
      const i = current.map((v, i) => ({ v, i })).filter(({ v }) => !v?.off)[
        Number(key)
      ]?.i;
      if (i === undefined) return;
      key = String(i);
    }
    current = current?.[key];
    out.push(key);
  }
  return current?.do ? out.join(".") : undefined;
}
export function advice(cards: ModuleDef[]) {
  const hints: { at: string; text: string }[] = [];
  function visit(node: any, at: string) {
    if (!node || typeof node !== "object" || node.off) return;
    if (node.do === "while" && String(node.while).trim() === "true")
      hints.push({ at, text: "循环条件始终成立，请确认有退出路径" });
    if (
      node.do === "if" &&
      !node.then?.some((b: any) => !b.off) &&
      !node.else?.some((b: any) => !b.off)
    )
      hints.push({ at, text: "条件两边都没有可执行的效果" });
    if (node.do === "gain" && node.res && Object.keys(node.res).length === 0)
      hints.push({ at, text: "没有填写要获得的资源" });
    for (const [k, v] of Object.entries(node)) visit(v, at + "." + k);
  }
  visit(cards, "cards");
  return hints;
}
