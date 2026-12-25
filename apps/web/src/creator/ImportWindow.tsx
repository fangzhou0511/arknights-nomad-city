/** Choosing an official card whose skills and text a card should have. */
import { useMemo, useState } from "react";
import type { CardTemplate } from "../../../../packages/shared/card-templates.ts";
import { Modal } from "../components/Modal.tsx";
import { assetUrl } from "../resource-media.ts";
import { sideName, SIDES, type SideOf } from "./dilemma.ts";
import { sideOf, type FaceKind } from "./face/card.ts";
import { Tick, useEditing } from "./fields.tsx";
import {
  caveatOf,
  comesWith,
  importCard,
  importExpert,
  importSide,
  needsOf,
} from "./import-face.ts";
import { at, put } from "./model.ts";
import { printedSide, templatesOf } from "./templates.ts";
import { textPath } from "./follow-words.ts";

type Choice = { template: CardTemplate; from?: SideOf };
const keyOf = ({ template, from }: Choice) =>
  `${template.id}${from ? `.${from.round}${from.half}` : ""}`;
export const textOf = (
  { template: { card }, from }: Choice,
  kind: FaceKind,
) => {
  if (from) return String(at(card, textPath(from)) ?? "");
  const role = card.roles?.[0];
  return kind === "role"
    ? `策略：${role!.strategyText}\n计谋：${role!.tacticText}`
    : kind === "company"
      ? card.company!.text
      : kind === "pattern"
        ? [card.patterns![0].description, card.patterns![0].specialText]
            .filter(Boolean)
            .join("\n")
        : kind === "facility"
          ? (card.facilities![0].text ?? "没有效果")
          : (card.note ?? "");
};

export function ImportWindow({
  kind,
  path,
  half,
  onClose,
}: {
  kind: FaceKind;
  path: string;
  half?: "a" | "b";
  onClose: () => void;
}) {
  const { pack, def, base, change } = useEditing();
  const to = sideOf(path, half);
  const templates = useMemo(
    () =>
      templatesOf(
        kind === "dilemma" || kind === "expert"
          ? "entrepreneur"
          : (kind as "role"),
      ),
    [kind],
  );
  const [who, setWho] = useState(
    () => templates.find((t) => t.id === "martin") ?? templates[0],
  );
  const [query, setQuery] = useState("");
  const [story, setStory] = useState(false);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const offers: Choice[] = to
    ? SIDES.map((from) => ({ template: who, from }))
    : templates
        .filter((t) => t.name.includes(query.trim()))
        .map((template) => ({ template }));
  const [chosen, setPicked] = useState<Choice>(() =>
    to ? { template: who, from: to } : offers[0],
  );
  const picked = offers.some((v) => keyOf(v) === keyOf(chosen))
    ? chosen
    : (offers[0] ?? chosen);
  const needs = picked.from ? needsOf(def, picked.template, picked.from) : [];
  const brought = picked.from
    ? comesWith(def, picked.template.card, picked.from)
    : [];
  const caveat = picked.from && caveatOf(picked.template, picked.from);
  const name = picked.from
    ? `${picked.template.name} ${sideName(picked.from)}`
    : picked.template.name;
  function done() {
    const next =
      to && picked.from
        ? importSide(def, to, picked.template, picked.from, {
            story,
            needs: new Set(
              needs
                .filter((v) => !v.have && !left.has(v.key))
                .map((v) => v.key),
            ),
          })
        : kind === "expert"
          ? importExpert(def, picked.template)
          : importCard(def, path, picked.template);
    change(put(pack, base, next), "导入牌面", `已导入「${name}」的技能和文字`);
    onClose();
  }
  return (
    <Modal
      title={`导入牌面${to ? ` · 放到${sideName(to)}` : ""}`}
      className="dossier-window mk-window mk-add mk-import"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-import-body">
        <div className="mk-import-list">
          {to ? (
            <div className="mk-seg" role="group" aria-label="哪位企业家">
              {templates.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  aria-pressed={who === t}
                  onClick={() => {
                    setWho(t);
                    setPicked({ template: t, from: picked.from });
                    setLeft(new Set());
                  }}
                >
                  {t.name.split("·")[0]}
                </button>
              ))}
            </div>
          ) : (
            templates.length > 14 && (
              <input
                type="search"
                aria-label="搜索名字"
                placeholder="搜索名字"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            )
          )}
          <div className={`mk-cards k-${kind}`}>
            {offers.map((v) => (
              <button
                type="button"
                key={keyOf(v)}
                aria-pressed={keyOf(v) === keyOf(picked)}
                onClick={() => {
                  setPicked(v);
                  setLeft(new Set());
                }}
              >
                <img
                  src={assetUrl(printedSide(v.template, v.from))}
                  alt=""
                  loading="lazy"
                />
                {v.from ? sideName(v.from) : v.template.name}
              </button>
            ))}
          </div>
        </div>
        <div className="mk-import-side">
          <h3>{name}</h3>
          <p>{textOf(picked, kind).replaceAll("**", "")}</p>
          {(needs.length > 0 || brought.length > 0) && (
            <div role="group" aria-label="还需要这些">
              <b>还需要这些</b>
              {needs.map((v) =>
                v.have ? (
                  <span key={v.key} className="good">
                    ✓ {v.label}（你的企业家已经有）
                  </span>
                ) : (
                  <Tick
                    key={v.key}
                    label={`一起导入：${v.label}（${v.why}）`}
                    value={!left.has(v.key)}
                    onChange={(on) => {
                      const next = new Set(left);
                      if (on) next.delete(v.key);
                      else next.add(v.key);
                      setLeft(next);
                    }}
                  />
                ),
              )}
              {brought.map((v) => (
                <span key={v}>会带来特殊影响力「{v}」</span>
              ))}
              {needs.some((v) => !v.have && left.has(v.key)) && (
                <em className="mk-bad">没勾的不会带来，相关技能可能用不了。</em>
              )}
            </div>
          )}
          {caveat && <small>{caveat}</small>}
          {to && (
            <Tick
              label="故事框文字也导入"
              value={story}
              onChange={(v) => setStory(!!v)}
            />
          )}
          <small>
            {to
              ? "会换掉这一面现在的技能和牌面文字；名字、牌面颜色和头像不变。可以撤销。"
              : "会换掉这张牌现在的效果和文字；名字、颜色、造价和图片不变。可以撤销。"}
          </small>
          <button type="button" className="mk-red" onClick={done}>
            导入
          </button>
        </div>
      </div>
    </Modal>
  );
}
