import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Change the city inspector in the temporary iPad build only. The grid and
// old claims stay in the original component so cell numbers cannot diverge.
export function adaptCity(work) {
  const src = join(work, "apps/web/src");
  copyFileSync(
    new URL("./PadCity.tsx", import.meta.url),
    join(src, "PadCity.tsx"),
  );
  const room = join(src, "GameRoom.tsx");
  let code =
    'import {PadCitySession,PadPatternCaption} from "./PadCity.tsx";\n' +
    readFileSync(room, "utf8");
  function edit(from, to) {
    if (code.split(from).length !== 2)
      throw Error("iPad 城市面板已变更 " + from.slice(0, 52));
    code = code.replace(from, () => to);
  }
  edit(
    "{cityPlayer && game && (",
    "{cityPlayer && game && (<PadCitySession playerId={cityPlayer}>",
  );
  edit(
    "        </Modal>\n      )}\n    </NumberTimeline.Provider>",
    "        </Modal></PadCitySession>\n      )}\n    </NumberTimeline.Provider>",
  );
  edit(
    "{detail.sourceLabel && (",
    `{padWidth && cityPlayer && <PadPatternCaption image={detail.image} title={detail.title} />}
                    {detail.sourceLabel && (`,
  );
  writeFileSync(room, code);
  const file = join(src, "components/CityPanel.tsx");
  code =
    'import {usePadCity,cellNumbers} from "../PadCity.tsx";\n' +
    readFileSync(file, "utf8");
  edit(
    "  const claimCells = new Set(",
    `  const pad=usePadCity(game,p,()=>setClaimFocus(null),onDetail);
  const claimCells = new Set(`,
  );
  edit(
    'className="city-overview"',
    'className="city-overview" data-ipad-city={pad.enabled || undefined}',
  );
  edit(
    "data-cell={index}",
    "data-cell={index} data-plan-cell={pad.mark(index)}",
  );
  edit(
    '${facility?.used ? " · 已用于样式" : ""}',
    '${facility?.used ? " · 已用于样式" : ""}${pad.mark(index)==="gap"?" · 待补格":pad.mark(index)?" · 当前组合":""}',
  );
  edit(
    "data ? showCard(data.id) : setInspected(index)",
    `{
      if (!pad.enabled && data) return showCard(data.id);
      if (pad.enabled) {
        pad.close();
        setClaimFocus(null);
      }
      setInspected(index);
    }`,
  );
  edit(
    'aria-label="建筑详情"\n        >',
    `aria-label={pad.active?"样式组合":"建筑详情"}>
          {pad.header}
          {pad.panel ?? <>`,
  );
  edit(
    '<div className="building-preview-heading">',
    `<div className="building-preview-heading">
            {pad.enabled && claimFocus!==null && claimCells.has(inspected) && (
              <strong>{PATTERN_BY_ID[p.claims[claimFocus].patternId].name} · {cellNumbers([...claimCells])}</strong>
            )}`,
  );
  edit("移到其他格位即可查看下一座建筑。", "点其他格位切换设施，点牌面放大。");
  edit(
    "        </section>\n      </div>\n      {p.claims.length",
    `          </>}
        </section>
      </div>
      {p.claims.length`,
  );
  edit(
    "setClaimFocus(on ? null : i);",
    `pad.close();
      setClaimFocus(on ? null : i);
      if (pad.enabled && !on) {
        const first=c.cells?.find(n=>p.built[n]?.used);
        if (first!==undefined) setInspected(Number(first));
      }`,
  );
  edit(
    '<span className="claim-uses">',
    `{pad.enabled && !!c.cells?.length && <small>{cellNumbers(c.cells)}</small>}
                      <span className="claim-uses">`,
  );
  edit(
    "                    查看组合条件",
    '                    {pad.enabled ? "看牌面" : "查看组合条件"}',
  );
  edit(
    '                  </button>\n                  <button\n                    className="secondary-button"',
    `                    {pad.enabled && p.claims.length <= 2 && <span className="ipad-claim-effect">{card.description}</span>}
                  </button>
                  <button
                    className="secondary-button"`,
  );
  writeFileSync(file, code);
}
