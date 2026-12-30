import { fileURLToPath } from "node:url";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The compact touch hand and the large fan have different tap targets.
// Change only the temporary source tree, after applying the phone patches.
export function adaptLayout(work) {
  padTable(work);
  const main = join(work, "apps/web/src/main.tsx");
  const source = readFileSync(main, "utf8");
  const withQuickStart = source.replace(
    "display.phone ? (setup) => void enter(false, setup) : undefined",
    "(setup) => void enter(false, setup)",
  );
  if (source === withQuickStart) throw Error("没有找到快速人机开局入口");
  writeFileSync(main, withQuickStart);
  const quick = join(work, "apps/web/src/components/QuickStart.tsx");
  writeFileSync(quick, readFileSync(quick, "utf8").replace("（在右边选）", ""));
  // Instructions must also work when a player resizes mid-lesson.
  const lessons = join(work, "apps/web/src/practice-meta.ts");
  let tips = readFileSync(lessons, "utf8");
  for (const [before, after] of [
    [
      "点左下角「角色手牌」展开，点一张牌的下半张选中，再点「确认盖放」。",
      "展开「角色手牌」，点选一张牌，再点「确认盖放」。",
    ],
    [
      "点上半张是看大图：左右滑换牌，往下拉关掉。盖放前可以随便换。",
      "盖放前可以换牌。窄窗口里，点牌面下半部选中，上半部看大图。",
    ],
    [
      "点地图上的一个「＋」，右下角出现预览，再点「放置」。",
      "点地图上的「＋」，查看落点和花费，再确认放置。",
    ],
    [
      "看不清就双指捏合放大地图，点「全图」还原。点别处可以改选。",
      "选错时，点另一个高亮位置可以改选。",
    ],
    ["点左下「安排角色能力」", "点「安排角色能力」"],
    [
      "按住「城邦工业区」拖到右边的城市格，选付款方式，再点「确认选择」。",
      "选「城邦工业区」和城市空格，选择付款方式，再确认建设。",
    ],
    [
      "绿底金框的那格是落点。放错了，按住格子里的牌拖到别的格。",
      "设施的位置会影响相邻的城市样式，付款前可以重新选择。",
    ],
  ]) {
    if (!tips.includes(before)) throw Error("iPad 演习提示已变动 " + before);
    tips = tips.replace(before, after);
  }
  writeFileSync(lessons, tips);
  const path = join(work, "apps/web/src/components/RoleHand.tsx");
  const original = readFileSync(path, "utf8");
  const hint = '"点上半张看大图 · 点下半张预选，再确认盖放。"';
  const changed = original
    .replace(hint, "touch ? " + hint + ' : "点选角色牌可预览，确认后盖放。"')
    .replace(
      '? touch\n              ? "点击收起 ▾"',
      '? touch || matchMedia("(pointer: coarse)").matches\n              ? "点击收起 ▾"',
    );
  if (
    !changed.includes("点选角色牌可预览") ||
    !changed.includes('touch || matchMedia("(pointer: coarse)")')
  )
    throw new Error("iPad 手牌操作提示与共用界面不匹配");
  writeFileSync(path, changed);

  // Keep the host's plan shortcut in the same touch menu as the other actions.
  const entry = join(work, "apps/web/src/components/ExpeditionEntry.tsx");
  const before = readFileSync(entry, "utf8");
  const after = before.replace(
    /<\/nav>\s*\{onTogether && <button className="plan66" (onClick=.+?)>开局方案<\/button>\}/,
    '{onTogether && document.documentElement.dataset.ipadHost && <button className="shortcut-plan" aria-label="开局方案" $1>开局方案<i>›</i></button>}</nav>',
  );
  if (before === after) throw Error("未找到开局方案按钮");
  writeFileSync(entry, after);
}

// Mount the original controls in a persistent rail, leaving hit testing and
// all placement/confirmation logic inside GameRoom.
function padTable(work) {
  const src = join(work, "apps/web/src");
  copyFileSync(
    fileURLToPath(new URL("./PadTable.tsx", import.meta.url)),
    join(src, "PadTable.tsx"),
  );
  const path = join(src, "GameRoom.tsx");
  let code = readFileSync(path, "utf8");
  function replace(before, after) {
    if (code.split(before).length !== 2)
      throw Error("iPad 棋桌适配位置已变动 " + before.slice(0, 40));
    code = code.replace(before, () => after);
  }
  code =
    'import {gameAudio as padAudio} from "./audio.ts";\nimport {PadRail, PadMarket, PadFacility, PadMusic, usePadWidth} from "./PadTable.tsx";\nimport { facilityDetail as padDetail } from "./components/HubsLeft.tsx";\nimport { ResourceToken as PadToken } from "./components/TablePieces.tsx";\nimport { FACILITY_BY_ID as padCards } from "../../../packages/rules/src/data.ts";\n' +
    code;
  replace(
    "  const narrowDesk = !phone && !training && boardMargin < 162;",
    `  const padWidth = usePadWidth();
  const wideTable = padWidth && !phone && !reviewing && (!training || !campaign);
  const [padDock, setPadDock] = useState<HTMLDivElement | null>(null);
  const [padPrompt, setPadPrompt] = useState<HTMLDivElement | null>(null);
  const toPad = (el: React.ReactElement, target: HTMLDivElement | null) =>
    wideTable && target ? createPortal(el, target) : el;
  const narrowDesk = wideTable || (!phone && !training && boardMargin < 162);`,
  );
  replace(
    "{!(phone && campaign) && training}",
    "{!(phone && campaign) && training && toPad(<>{training}</>,padPrompt)}",
  );
  replace(
    "data-tools-rail={narrowDesk || undefined}",
    "data-tools-rail={narrowDesk || undefined} data-ipad-wide={wideTable || undefined}",
  );
  replace(
    '          <section\n            className="table-area"',
    `          {wideTable && <PadRail controls={setPadDock} prompt={setPadPrompt}
            round={game.round} phase={phaseNames[game.phase]} players={game.players}
            entries={game.log} onLog={()=>setJournalOpen(true)} />}
          <section
            className="table-area"`,
  );
  // WebKit can retain the initial 650px board's intrinsic height when
  // ResizeObserver has already expanded its width inside the new grid.
  replace(
    "width: `${boardSide * zoom}px`,",
    "width: `${boardSide * zoom}px`, height: wideTable ? boardSide * zoom * mapBounds(game).h / mapBounds(game).w : undefined,",
  );
  replace(
    "            {!phone && <BoardEdgeHints game={game} />}",
    "            {wideTable && <PadMusic audio={padAudio} />}\n            {!phone && <BoardEdgeHints game={game} />}",
  );
  replace(
    '            <nav className="map-dock"',
    '            {toPad(<nav className="map-dock"',
  );
  replace(
    '            </nav>\n          </section>\n          <aside\n            className="game-sidebar"',
    '            </nav>, padDock)}\n          </section>\n          <aside\n            className="game-sidebar"',
  );
  replace(
    "                  <div\n                    className={`map-prompt ",
    "                  toPad(<div\n                    className={`map-prompt ",
  );
  replace(
    "                  </div>\n                )}\n            </ActiveEntrepreneur>",
    "                  </div>,padPrompt)\n                )}\n            </ActiveEntrepreneur>",
  );
  replace(
    "const [detail, setDetail] = useState<CardDetail | null>(null);",
    `const [detail, setDetail] = useState<(CardDetail & {padOffer?:string}) | null>(null);
  function showPadOffer(instance:string) {
    if(!game || !game.market.includes(instance)) return;
    const card=padCards[instance.split("@")[0]];
    setDetail({title:card.name,image:card.image,text:padDetail(game,card.id), padOffer:instance});
  }`,
  );
  replace(
    "{detailLines.map((line, i) => (",
    `{detail.padOffer && game ?
      <PadFacility game={game} instance={detail.padOffer} lines={detailLines} show={showPadOffer} Token={PadToken}/> :
      detailLines.map((line, i) => (`,
  );
  replace(
    "              {/* The live game: stepping into a review is not a change to report. */}",
    `              {wideTable && <PadMarket
                offers={game.market.map(instance=>{
                  const card=padCards[instance.split("@")[0]];
                  return {instance,name:card.name,image:assetUrl(card.image),points:card.points,cashCost:card.cashCost};
                })}
                all={()=>setDrawer("supply")}
                show={showPadOffer} />}`,
  );
  writeFileSync(path, code);
}
