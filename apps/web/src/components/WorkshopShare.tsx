import { useMemo, useState } from "react";
import { Modal } from "./Modal.tsx";
import { bundleText, requirements, capabilities } from "../workshop-bundle.ts";
import { checkSelection } from "../workshop-check.ts";
import type { Pack, Preset } from "../diy.ts";
import { saveFile } from "../creator/save-file.ts";
import {
  packHash,
  type CardPack,
} from "../../../../packages/rules/src/mods/pack.ts";
import { scenarioNotes } from "../../../../packages/rules/src/mods/compile.ts";
import { ruleDifferences } from "../../../../packages/rules/src/scenario.ts";
import "../workshop-share.css";

export function Review({ groups }: { groups: Pack[] }) {
  const { blocked, notes, repeats } = checkSelection(groups);
  if (!blocked.length && !notes.length && !repeats.length) return null;
  return (
    <details className="wm-review" open={!!blocked.length}>
      <summary>
        {blocked.length ? "剧本或选卡冲突" : "选卡提醒"} ·{" "}
        {blocked.length + notes.length + repeats.length} 项
      </summary>
      {[...blocked, ...notes, ...repeats].map((v, i) => (
        <p key={i}>{v}</p>
      ))}
    </details>
  );
}
export function ShareWindow({
  initial,
  groups,
  close,
}: {
  initial: Preset;
  groups: Pack[];
  close: () => void;
}) {
  const [info, edit] = useState(initial);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [status, report] = useState("");
  const deps = useMemo(
    () =>
      requirements(groups).map(({ name, hash, pack }) => ({
        name,
        hash,
        size: Math.ceil(
          new TextEncoder().encode(JSON.stringify(pack)).length / 1024,
        ),
        features: capabilities(pack),
      })),
    [groups],
  );
  return (
    <Modal
      title="分享整合包"
      className="dossier-window wm-sheet"
      paged={false}
      onClose={close}
    >
      <section className="wm-presets wm-share">
        <p>
          整合包会带上预设和选卡清单，导入时按内容编号核对。不会带上草稿、试玩测试和房间资料。
        </p>
        <p>
          <b>选中 {groups.length} 组</b>　{groups.map((v) => v.name).join("、")}
        </p>
        <Review groups={groups} />
        {(["name", "version", "tags", "changes"] as const).map((field, i) => (
          <label key={field}>
            {["预设名称", "版本", "标签", "更新说明"][i]}
            <input
              value={info[field] ?? ""}
              maxLength={[24, 24, 64, 300][i]}
              placeholder={i ? "选填" : "整合包的名字"}
              onChange={(e) => edit({ ...info, [field]: e.target.value })}
            />
          </label>
        ))}
        {deps.length > 0 && (
          <>
            <h3>随包分享</h3>
            <p>
              默认只列依赖，朋友要另行安装。勾选会附上整个卡包，包括图片、音效和未选的卡。请仅勾选你有权分发的内容。
            </p>
            {deps.map(({ hash, name, size, features }) => (
              <label key={hash}>
                <input
                  type="checkbox"
                  checked={allowed.includes(hash)}
                  onChange={(e) =>
                    setAllowed(
                      e.target.checked
                        ? [...allowed, hash]
                        : allowed.filter((v) => v !== hash),
                    )
                  }
                />
                <span>
                  {name} · {size} KiB
                  <small>
                    {hash}　{features.join("、")}
                  </small>
                </span>
              </label>
            ))}
          </>
        )}
        <button
          onClick={() => {
            try {
              const text = bundleText(info, groups, allowed);
              report(saveFile(info.name + "-整合包.json", text));
            } catch (e) {
              report(e instanceof Error ? e.message : "导出失败");
            }
          }}
        >
          导出整合包
        </button>
        <p role="status">{status}</p>
      </section>
    </Modal>
  );
}
export function PackNotes({
  pack,
  save,
  copy,
}: {
  pack: CardPack;
  save: () => void;
  copy: () => Promise<void>;
}) {
  const [working, set] = useState(false);
  const [error, fail] = useState("");
  return (
    <section className="wm-pack-info">
      <p>
        内容编号 {packHash(pack)} · {Object.keys(pack.images).length} 张图片 ·{" "}
        {Object.keys(pack.sounds ?? {}).length} 段音效
      </p>
      {capabilities(pack).length > 0 && (
        <p>需要支持 {capabilities(pack).join("、")}</p>
      )}
      {pack.cards.map(
        (v) =>
          v.scenario && (
            <details key={v.id} open>
              <summary>{v.name} · 剧本规则</summary>
              {ruleDifferences(v.scenario.rules).map(
                ({ label, from, to }, i) => (
                  <p key={i}>
                    {label}　{from} → {to}
                  </p>
                ),
              )}
              {scenarioNotes(v.scenario).map(({ title, name, text }, i) => (
                <p key={i}>
                  {title} · {name}　{text}
                </p>
              ))}
              {v.scenario.events && (
                <p>
                  探索事件　
                  {v.scenario.events.cards.map((c) => c.name).join("、")}
                </p>
              )}
              {v.scenario.awards && (
                <p>
                  授勋　{v.scenario.awards.cards.map((c) => c.name).join("、")}
                </p>
              )}
            </details>
          ),
      )}
      <button onClick={save}>导出当前版本</button>
      <button
        disabled={working}
        onClick={async () => {
          set(true);
          try {
            await copy();
          } catch (e) {
            fail(e instanceof Error ? e.message : "草稿没有存下来");
          } finally {
            set(false);
          }
        }}
      >
        另存草稿去试玩
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
