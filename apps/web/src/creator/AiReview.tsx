import { useMemo, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { problemsOf } from "../../../../packages/shared/ai-cards.ts";
import { Modal } from "../components/Modal.tsx";
import { aiChoices } from "./ai-choices.ts";

type Props = {
  pack: CardPack;
  answer: CardPack;
  cardId?: string;
  selected?: readonly string[];
  onPack: (pack: CardPack) => void;
  onClose: () => void;
};

/** Share the same approval path for pasted answers and changes sent from the desk. */
export function AiReview(props: Props) {
  const bad = useMemo(() => problemsOf(props.answer), [props.answer]);
  const duplicate =
    new Set(props.pack.cards.map((c) => c.id)).size !== props.pack.cards.length;
  return (
    <Modal
      title="核对改动"
      className="dossier-window mk-window mk-ai"
      paged={false}
      onClose={props.onClose}
    >
      <div className="mk-ai-body" style={{ overflowWrap: "anywhere" }}>
        {duplicate ? (
          <p role="alert">原稿中有重复的卡牌编号，请先检查原稿。</p>
        ) : bad.length ? (
          <div role="alert">
            收到的内容没有通过检查。请修正后重新发送。
            {bad.slice(0, 8).map((p, i) => (
              <p key={i}>
                {p.at} · {p.text}
              </p>
            ))}
          </div>
        ) : (
          <Choices {...props} />
        )}
      </div>
    </Modal>
  );
}

function Choices({ pack, answer, cardId, selected, onPack, onClose }: Props) {
  // Fix the list for this review. Never apply old selections to a revised draft.
  const [start] = useState(() => ({
    pack,
    answer,
    ...aiChoices(pack, answer, cardId, selected),
  }));
  const { rows, merge, limited } = start;
  const choose = (which: "all" | "card" | "picked" | "none") =>
    new Set(
      rows.flatMap((row, index) =>
        which === "all" ||
        (which === "card" && row.card) ||
        (which === "picked" && row.selected)
          ? [index]
          : [],
      ),
    );
  const [checked, setChecked] = useState(() =>
    choose(limited ? "picked" : "all"),
  );
  const [page, setPage] = useState(0);
  const result = useMemo(() => {
    const next = merge(checked);
    return { next, issues: checked.size ? problemsOf(next) : [] };
  }, [checked, merge]);
  if (start.pack !== pack || start.answer !== answer)
    return <p role="alert">草稿或回复已变化，请关闭后重新核对。</p>;
  if (!rows.length) return <p>这份回复和原稿内容相同。</p>;
  const perPage = 20;
  return (
    <>
      <p>
        共 {rows.length} 项，已选 {checked.size}{" "}
        项。未勾选的部分保留原样，确认后仍可撤销。
      </p>
      {limited && (
        <small>
          最初只勾选了能按原位置核对的积木。增删、换序和牌面文字需另行确认。
        </small>
      )}
      <div className="mk-ai-row">
        <button type="button" onClick={() => setChecked(choose("all"))}>
          全选
        </button>
        <button type="button" onClick={() => setChecked(choose("none"))}>
          清空选择
        </button>
        {cardId && (
          <button type="button" onClick={() => setChecked(choose("card"))}>
            只选当前卡
          </button>
        )}
        {limited && (
          <button type="button" onClick={() => setChecked(choose("picked"))}>
            只选指定积木
          </button>
        )}
      </div>
      {rows
        .slice(page * perPage, (page + 1) * perPage)
        .map(({ name, before, after, selected }, i) => {
          const n = page * perPage + i;
          return (
            <section
              key={n}
              style={{
                borderTop: "1px solid #baab94",
                paddingTop: "0.6em",
                minWidth: 0,
              }}
            >
              <label className="mk-tick">
                <input
                  type="checkbox"
                  checked={checked.has(n)}
                  onChange={(e) => {
                    const next = new Set(checked);
                    if (e.target.checked) next.add(n);
                    else next.delete(n);
                    setChecked(next);
                  }}
                />
                <b>
                  {name}
                  {selected ? " · 已指定" : ""}
                </b>
              </label>
              <div
                style={{
                  maxHeight: "12em",
                  overflow: "auto",
                  whiteSpace: "pre-wrap",
                }}
              >
                <div>原来　{before}</div>
                <div>改为　{after}</div>
              </div>
            </section>
          );
        })}
      {rows.length > perPage && (
        <div className="mk-ai-row">
          <button
            type="button"
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </button>
          第 {page + 1} / {Math.ceil(rows.length / perPage)} 页
          <button
            type="button"
            disabled={(page + 1) * perPage >= rows.length}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
      {!!result.issues.length && (
        <div className="mk-ai-wrong" role="alert">
          <b>
            合并后有 {result.issues.length}{" "}
            处问题。请核对关联的积木、变量和素材。
          </b>
          {result.issues.slice(0, 8).map((p, i) => (
            <p key={i}>
              {p.at} · {p.text}
            </p>
          ))}
        </div>
      )}
      <div className="mk-ai-row">
        <button type="button" onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className="mk-red"
          disabled={!checked.size || !!result.issues.length}
          onClick={() => onPack(result.next)}
        >
          应用选中的改动
        </button>
      </div>
    </>
  );
}
