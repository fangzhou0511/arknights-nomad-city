import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Keep the original action composer, legal-action checks and final confirmation.
// The rail only selects the same option as a tap inside that dialog.
export function adaptTableActions(work) {
  const src = join(work, "apps/web/src");
  function patch(name, edits) {
    const file = join(src, name);
    let source = readFileSync(file, "utf8");
    for (const [from, to] of edits) {
      if (source.split(from).length !== 2)
        throw Error("iPad 行动入口已变动 " + name + " " + from.slice(0, 40));
      source = source.replace(from, () => to);
    }
    writeFileSync(file, source);
  }
  // A touch that opens the detail dialog blurs the card. An old mouse
  // timeout must not retract the hand after the user returns from it.
  patch("components/RoleHand.tsx", [
    [
      "  const scheduleFold = () => {",
      `  const scheduleFold = () => {
    if (picking && matchMedia("(pointer: coarse)").matches) return;`,
    ],
  ]);
  patch("GameRoom.tsx", [
    [
      "            <RoutePanel\n",
      "            <RoutePanel\n              renderPanel={wideTable && !training && !reviewing ? (el)=>toPad(el, padPrompt) : undefined}\n",
    ],
    [
      "                    {!waiting && endTurn && !onlyEnd && (",
      `                    {wideTable && !waiting && !training && !decision && !reviewing && !room.ended && game.phase === "actions" && (
                      <div className="ipad-orders">
                        {game.actions.filter(option=>option.command.type==="main" || option.command.type==="end").map(option=>{
                          const end = option.command.type==="end";
                          const name = end ? "结束本轮" : option.label.split(" · ")[0];
                          return <button key={option.id} type="button" disabled={net.busy||net.status!=="online"}
                            aria-label={"快捷"+name} aria-haspopup="dialog" className={end ? "ipad-end" : undefined}
                            onClick={() => {setTarget("");openAction();action(option)}}>
                            {name}
                          </button>;
                        })}
                      </div>
                    )}
                    {!waiting && endTurn && !onlyEnd && (`,
    ],
    [
      '                          "打开窗口 ↗"',
      '                          wideTable ? "全部行动 ↗︎" : "打开窗口 ↗"',
    ],
    [
      '                          "打开手牌 ↗"',
      '                          wideTable && handOpen ? "收起手牌" : "打开手牌 ↗︎"',
    ],
    [
      '                          if (decision?.kind === "initial-node" && confirm) {',
      '                          if (wideTable && choosingHand && handOpen) {setHandOpen(false);return;}\n                          if (decision?.kind === "initial-node" && confirm) {',
    ],
  ]);
  // Portal just the rendered panel. Keep the hook owning the route mounted
  // when the player resizes the window with a selection in progress.
  patch("components/MapRoutes.tsx", [
    [
      "export function RoutePanel({",
      "export function RoutePanel({\n  renderPanel = panel => panel,",
    ],
    [
      "  onChoose: (id: string) => void;",
      "  onChoose: (id: string) => void;\n  renderPanel?: (panel: React.ReactElement) => React.ReactElement;",
    ],
    [
      '  return (\n    <section\n      className="route-panel"',
      '  return renderPanel(\n    <section\n      className="route-panel"',
    ],
  ]);
}
