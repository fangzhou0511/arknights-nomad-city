import { useMemo, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import type { TrialScope } from "./bench.ts";
import { linkedCards } from "./dependencies.ts";
import { library } from "../diy.ts";
import { Modal } from "../components/Modal.tsx";
import { checkDraft } from "./draft-file.ts";
import { trialPack } from "./trial-scope.ts";
import "./trial-layout.css";

export function TrialCards({
  pack,
  main,
  onPlay,
  onClose,
}: {
  pack: CardPack;
  main: string;
  onPlay: (scope: TrialScope) => Promise<void>;
  onClose: () => void;
}) {
  const [groups] = useState(() => library());
  const linked = useMemo(() => linkedCards(pack, main), [pack, main]);
  const [cards, setCards] = useState(linked);
  const [extra, choose] = useState<string[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const scope = useMemo(
    () => ({
      cards,
      outside: [
        ...new Set(
          groups.filter((g) => extra.includes(g.name)).flatMap((g) => g.cards),
        ),
      ],
    }),
    [cards, extra, groups],
  );
  const issues = useMemo(() => {
    try {
      const chosen = trialPack(pack, main, scope);
      return checkDraft(chosen)
        .slice(0, 5)
        .map((p) => {
          const match = /^cards\.(\d+)/.exec(p.at);
          const name = match && chosen.cards[Number(match[1])]?.name;
          return (name || "卡包") + " · " + p.text;
        });
    } catch (e) {
      return [e instanceof Error ? e.message : "无法检查选卡"];
    }
  }, [pack, main, scope]);
  const missing = pack.cards.filter(
    (c) => linked.includes(c.id) && !cards.includes(c.id),
  );
  const toggle = (items: string[], id: string) =>
    items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
  return (
    <Modal
      title="联动试玩"
      className="dossier-window mk-window mk-setup"
      paged={false}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="mk-setup-body">
        <fieldset className="mk-trial-list" disabled={busy}>
          <legend>选择草稿内的卡 · 已选 {cards.length} 张</legend>
          <div className="mk-bench-row">
            <button type="button" onClick={() => setCards([main])}>
              仅当前卡
            </button>
            <button type="button" onClick={() => setCards(linked)}>
              带上关联卡
            </button>
            <button
              type="button"
              onClick={() => setCards(pack.cards.map((c) => c.id))}
            >
              整个卡包
            </button>
          </div>
          <small>
            可逐张勾选。关联卡按固定引用推算，动态式子请自行核对。加入牌池的卡仍需满足原本的抽取和触发条件。
          </small>
          {pack.cards.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={cards.includes(c.id)}
                disabled={c.id === main}
                onChange={() => setCards(toggle(cards, c.id))}
              />
              {c.name || c.id}
              {c.id === main
                ? " · 主卡"
                : linked.includes(c.id)
                  ? " · 关联"
                  : ""}
            </label>
          ))}
          {!!groups.length && (
            <details>
              <summary>叠加已安装模组 · {extra.length} 组</summary>
              <small>只影响这次试玩。保存测试会记住所选卡的版本。</small>
              {groups.map((g) => (
                <label key={g.name}>
                  <input
                    type="checkbox"
                    checked={extra.includes(g.name)}
                    onChange={() => choose(toggle(extra, g.name))}
                  />
                  {g.name} · {g.cards.length} 项
                </label>
              ))}
            </details>
          )}
        </fieldset>
        {!!missing.length && (
          <p>
            未选关联卡「{missing.map((c) => c.name).join("」「")}
            」。相关事件或共享状态可能不会触发。
          </p>
        )}
        {issues.map((s, i) => (
          <p key={i} className="mk-bad">
            {s}
          </p>
        ))}
        {!!error && (
          <p role="alert" className="mk-bad">
            {error}
          </p>
        )}
        <button
          className="mk-red"
          type="button"
          disabled={busy || !!issues.length}
          onClick={async () => {
            wait(true);
            fail("");
            try {
              await onPlay(scope);
            } catch (e) {
              fail(e instanceof Error ? e.message : "无法摆局");
            } finally {
              wait(false);
            }
          }}
        >
          {busy ? "准备中…" : "按选卡试玩"}
        </button>
      </div>
    </Modal>
  );
}
