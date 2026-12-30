import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Relocate the rendered status in the temporary iPad tree, leaving the
// component mounted. A resize must not restart the timer or announce twice.
export function adaptTurnCue(work) {
  function edit(name, changes) {
    const file = join(work, "apps/web/src", name);
    let code = readFileSync(file, "utf8");
    for (const [from, to] of changes) {
      if (code.split(from).length !== 2)
        throw Error(
          "iPad 回合提示位置已变动 " + name + " " + from.slice(0, 48),
        );
      code = code.replace(from, () => to);
    }
    writeFileSync(file, code);
  }
  edit("PadTable.tsx", [
    [
      "type RailProps = {",
      "type RailProps = {\n  progress: Ref<HTMLDivElement>;",
    ],
    ["export function PadRail({", "export function PadRail({\n  progress,"],
    [
      '<div className="ipad-progress">',
      '<div className="ipad-progress" ref={progress}>',
    ],
  ]);
  edit("GameRoom.tsx", [
    [
      "  const [padDock, setPadDock]",
      "  const [padProgress, setPadProgress] = useState<HTMLDivElement | null>(null);\n  const [padDock, setPadDock]",
    ],
    [
      "<PadRail controls={setPadDock}",
      "<PadRail progress={setPadProgress} controls={setPadDock}",
    ],
    [
      "<TurnAnnouncement game={game} />",
      `<TurnAnnouncement game={game} renderCue={wideTable && !training
       ? cue => padProgress && createPortal(cue,padProgress)
       : undefined} />`,
    ],
  ]);
  edit("components/TableMotion.tsx", [
    [
      "export function TurnAnnouncement({ game }: { game: PlayerView }) {",
      `export function TurnAnnouncement({ game, renderCue }: {
      game: PlayerView;
      renderCue?: (cue: ReactNode) => ReactNode;
    }) {`,
    ],
    [
      'return (\n    <div\n      className="turn-announcement"',
      'const present = renderCue ?? ((cue: ReactNode) => cue);\n  return present(\n    <div\n      className="turn-announcement"',
    ],
    [
      "第 {game.round} 回合\n        {game.stage",
      `第 {game.round} 回合
        {renderCue && game.parallel
          ? <> · 已确认 {game.parallel.ready.length}/{game.parallel.participants.length}</>
          : game.stage`,
    ],
  ]);
}
