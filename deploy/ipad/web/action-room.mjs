import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Keep the same game options, explanation, card viewer and confirmation path.
// The illustration column takes the preview so nothing moves under a finger.
export function adaptActionRoom(work) {
  const path = join(work, "apps/web/src/components/ActionComposer.tsx");
  let source =
    'import { usePadWidth } from "../PadTable.tsx";\n' +
    readFileSync(path, "utf8");
  function replace(before, after) {
    if (source.split(before).length !== 2)
      throw Error("iPad 行动安排适配位置已变动 " + before.slice(0, 44));
    source = source.replace(before, () => after);
  }
  replace(
    "  const atHelm = !decision && !hideOptions;",
    `  const atHelm = !decision && !hideOptions;
  const padWide = usePadWidth() && !phone;
  const padHelm = padWide && atHelm;`,
  );
  replace(
    '<div className="helm-monitor" aria-hidden="true" />',
    `{padHelm ? (
            <div className="ipad-action-preview" key={selected?.id}>
              {role ? (
                <button className="ipad-role-art" type="button"
                  aria-label={"放大角色牌" + role.name}
                  onClick={() => onDetail({
                    title: role.name, image: role.image,
                    text: "策略：" + role.strategy + "\\n计谋：" + role.tactic
                  })}>
                  <img src={assetUrl(role.image)} alt={role.name} />
                  <span>查看完整牌面 ↗︎</span>
                </button>
              ) : (
                <div className="helm-monitor" aria-hidden="true" />
              )}
              {explanation}
            </div>
          ) : (
            <div className="helm-monitor" aria-hidden="true" />
          )}`,
  );
  replace("{!phone && explanation}", "{!phone && !padHelm && explanation}");
  replace(
    '"点击棋盘高亮位置，再确认落子。"',
    'padWide && decision?.kind === "initial-node" ? "点选下方的资源点，再确认落子。" : "点击棋盘高亮位置，再确认落子。"',
  );
  replace(
    '{selected ? "已选 · 等你确认" : "等待你选牌或落子"}',
    '{selected ? "已选 · 等你确认" : padHelm ? "等待选择行动" : "等待你选牌或落子"}',
  );
  replace(
    "        data-skill-resources={resources?.kind}",
    `        data-ipad-start={padWide && decision?.kind === "initial-node" || undefined}
        data-skill-resources={resources?.kind}`,
  );
  replace(
    "                        data-art={o?.image}",
    `                        data-ipad-full={padHelm && section.items.length % 2 === 1 &&
                          section.items.at(-1) === a && !paired || undefined}
                        data-art={o?.image}`,
  );
  replace(
    "                          ) : phone &&\n                            atHelm &&",
    `                          ) : padHelm && a.command.type === "main" && notes.length ? (
                            <span className="ipad-action-label"><b>{title}</b><small>{notes.join(" · ")}</small></span>
                          ) : phone &&
                            atHelm &&`,
  );
  writeFileSync(path, source);

  // Only enrich a complete, already visible pair of skill texts. A partial
  // reveal, custom description or related card keeps its original viewer.
  const room = join(work, "apps/web/src/GameRoom.tsx");
  source =
    'import { ROLE_TITLES as padTitles } from "../../../packages/shared/role-titles.ts";\n' +
    readFileSync(room, "utf8");
  replace(
    "          const compactDetail =",
    `          const padRole = wideTable && !detail.related?.length && !hasAnyLadder &&
            Object.values(ROLE_BY_ID).find(r => padTitles[r.id] && r.image === detail.image &&
              r.name === detail.title && detail.text === "策略：" + r.strategy + "\\n计谋：" + r.tactic);
          const compactDetail =`,
  );
  replace(
    "      detailLines.map((line, i) => (",
    `      padRole ? (
        <section className="ipad-role-sheet" aria-label="角色能力">
          <header><strong>{padRole.name}</strong><span>{padTitles[padRole.id][0]}</span></header>
          <section>
            <h3><span>策略</span>{padTitles[padRole.id][1]}</h3>
            <p>{padRole.strategy}</p>
          </section>
          <section>
            <h3><span>计谋</span>{padTitles[padRole.id][2]}</h3>
            <p>{padRole.tactic}</p>
          </section>
        </section>
      ) : detailLines.map((line, i) => (`,
  );
  writeFileSync(room, source);
}
