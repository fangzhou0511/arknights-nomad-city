import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Apply only in the temporary iPad tree after adaptLayout. Keep score math,
// winner/tie handling, teams and review commands in the original components.
export function adaptResults(work) {
  const src = join(work, "apps/web/src");
  const file = join(src, "GameRoom.tsx");
  let code = readFileSync(file, "utf8");
  function edit(from, to) {
    if (code.split(from).length !== 2)
      throw Error("iPad 结算组件已变动 " + from.slice(0, 60));
    code = code.replace(from, () => to);
  }
  // A negative sequence is the separate save-preview flow.
  edit(
    "padWidth && !phone && !reviewing && (!training || !campaign);",
    `padWidth && !phone && (!review || review.seq >= 0) && (!training || !campaign);
  const padResult = wideTable && !reviewing && game?.phase === "finished" && !!game.finalScores.length;
  const ResultRow = padResult ? "button" : "div";`,
  );
  edit(
    "data-ipad-wide={wideTable || undefined}",
    "data-ipad-wide={wideTable || undefined} data-ipad-result={padResult || undefined}",
  );
  edit(
    '<nav className="map-dock" aria-label="地图旁操作">',
    `<nav className="map-dock" aria-label="地图旁操作">
              {padResult && <button className="ipad-score-open" aria-haspopup="dialog"
                onClick={()=>setScorePlayer(game.players.find(p=>p.id===game.me)?.id ?? game.finalScores[0].playerId)}>
                <strong>详细结算</strong><small>查看各席得分</small>
              </button>}`,
  );
  edit(
    `<ResultHeading game={game} />
                  {game.finalScores.map((s) => (
                    <div key={s.playerId}>`,
    `<ResultHeading game={game} />
                  {padResult && <p className="ipad-score-key">点按总分查看明细。下方资源和席位显示对局分。</p>}
                  {game.finalScores.map((s) => (
                    <ResultRow key={s.playerId}
                      className={padResult ? "ipad-score-row" : undefined}
                      aria-haspopup={padResult ? "dialog" : undefined}
                      onClick={padResult ? ()=>setScorePlayer(s.playerId) : undefined}>`,
  );
  edit(
    "<b>{s.total} 分</b>",
    '<b>{padResult ? "总分 " : ""}{s.total}{padResult ? " ›" : " 分"}</b>',
  );
  edit(
    `</small>
                    </div>
                  ))}
                </div>
              )}
            </PhonePages>`,
    `</small>
                    </ResultRow>
                  ))}
                </div>
              )}
            </PhonePages>`,
  );
  writeFileSync(file, code);
  // Match the existing detailed end-of-game line items for scenario packs.
  const detail = join(src, "components/ScoreDetail.tsx");
  const source = readFileSync(detail, "utf8");
  const extended = source.replace(
    '["终局 · 企业家", sum(Object.values(final.expert ?? {}))],',
    `["终局 · 企业家", sum(Object.values(final.expert ?? {}))],
      ...(final.script ? [["终局 · 剧本", sum(Object.values(final.script))] as const] : []),`,
  );
  if (extended === source) throw Error("计分来源结构已变更");
  writeFileSync(detail, extended);
}
