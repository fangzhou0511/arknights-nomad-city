import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A read-only card reference, separate from the actual payment choices.
// Do not compute a price here: effects and discounts can change the quote.
export function adaptBuildSummary(work) {
  const path = join(work, "apps/web/src/components/ActionComposer.tsx");
  let source = readFileSync(path, "utf8");
  function insert(before, extra) {
    if (source.split(before).length !== 2)
      throw Error("iPad 建设摘要适配位置已变动 " + before.slice(0, 44));
    source = source.replace(before, () => extra + before);
  }
  insert(
    '  const placedImage = instance && FACILITY_BY_ID[instance.split("@")[0]]?.image;',
    `  const padCard = !phone && !special && cards.length <= 3 && cards.includes(instance)
    ? FACILITY_BY_ID[instance.split("@")[0]]
    : undefined;
`,
  );
  insert(
    '        <div className="build-steps" data-preview={preview ? "" : undefined}>',
    `        {padCard && (
          <div className="ipad-build-space">
            <section key={instance} className="ipad-build-summary" aria-label="所选设施摘要" aria-live="polite">
              <header>
                <strong>{padCard.name}</strong>
                <span>卡面价 {padCard.cashCost} 金券</span>
                <b>{padCard.points > 0 ? "+" : ""}{padCard.points} 分</b>
              </header>
              <div className="ipad-build-description">
                <div className="ipad-build-materials">
                  卡面用料
                  {RESOURCES.filter(r => padCard.cost[r]).map(r => (
                    <span key={r}>
                      <ResourceToken type={r} /> {padCard.cost[r]} {RESOURCE_NAMES[r]}
                    </span>
                  ))}
                </div>
                <p>{facilityDetail(game, padCard.id)}</p>
              </div>
            </section>
          </div>
        )}
`,
  );
  writeFileSync(path, source);
}
