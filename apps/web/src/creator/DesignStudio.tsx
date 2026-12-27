import { useEffect, useMemo, useRef, useState } from "react";
import { FACE_THEMES } from "../../../../packages/rules/src/mods/faces.ts";
import {
  resolveDesign,
  designColors,
  type Design,
} from "../../../../packages/rules/src/mods/design.ts";
import { checkDraft } from "../../../../packages/rules/src/mods/draft.ts";
import { LIMITS } from "../../../../packages/rules/src/mods/pack.ts";
import { Modal } from "../components/Modal.tsx";
import { Cutter, useEditing, type Cut } from "./fields.tsx";
import { at, put } from "./model.ts";
import { openPicture, cutAgain } from "./pictures.ts";
import { needs, sidesOf, addressOf, type Side } from "./face/card.ts";
import { prepare } from "./face/kit.ts";
import { paint, lookOf } from "./face/draw.ts";
import { assetUses, collectMedia, imageKey } from "./design-assets.ts";
import "./design-studio.css";

function Sample({ side, whole }: { side?: Side; whole?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, show] = useState("");
  useEffect(() => {
    let open = true;
    show("");
    if (!side || whole) return;
    const delay = window.setTimeout(() => {
      void prepare(needs(side))
        .then(() => {
          if (!open || !ref.current) return;
          const result = paint(side.painting, 0.36);
          const node = ref.current;
          node.width = result.width;
          node.height = result.height;
          node.getContext("2d")?.drawImage(result, 0, 0);
          if (lookOf(result)?.tight.length) show("文字偏紧，请核对字号");
        })
        .catch(() => open && show("该面暂不能绘制，请检查素材与牌面"));
    }, 90);
    return () => {
      open = false;
      clearTimeout(delay);
    };
  }, [side, whole]);
  if (!side) return <small>当前模块没有可绘制的牌面</small>;
  return (
    <figure>
      {whole ? (
        <img src={whole} alt={side.label} />
      ) : (
        <canvas ref={ref} aria-label={side.label} />
      )}
      <figcaption>
        {whole ? "使用整张图片，保留原图" : note || "绘制预览 · 与导出共用模板"}
      </figcaption>
    </figure>
  );
}

const colors = {
  ink: "文字",
  accent: "强调",
  background: "背景",
  border: "边线",
};
export default function DesignStudio({ close }: { close: () => void }) {
  const { pack, base, change } = useEditing();
  const start = useRef(pack);
  const [draft, stage] = useState(pack);
  const [card, pickCard] = useState(Number(base.split(".")[1]) || 0);
  const [index, pickSide] = useState(0);
  const [scope, select] = useState<"包" | "本面" | "素材">("包");
  const [cut, open] = useState<{
    value: Cut;
    field: "icon" | "backdrop";
    slot: string;
  }>();
  const [query, search] = useState("");
  const [selected, choose] = useState("");
  const [to, replace] = useState("");
  const [message, note] = useState("");
  const [confirm, review] = useState(false);
  const [checked, mark] = useState<string[]>([]);
  const def = draft.cards[card];
  const sides = useMemo(() => (def ? sidesOf(draft, def) : []), [draft, def]);
  const side = sides[index] ?? sides[0];
  const path = side ? "cards." + card + "." + side.path + ".face.design" : "";
  const target = scope === "本面" && path ? path : "design";
  const current: Design = at(draft, target) ?? {};
  const active: Design =
    resolveDesign(target === "design" ? undefined : draft.design, current) ??
    {};
  const used = useMemo(() => assetUses(draft), [draft]);
  const keys = useMemo(
    () => [...new Set([...used.keys(), ...Object.keys(draft.images)])],
    [used, draft.images],
  );
  const shown = keys.filter((k) => k.includes(query));
  const item = shown.includes(selected) ? selected : shown[0];
  const refs = used.get(item) ?? [];
  const diff = useMemo(() => collectMedia(draft, used), [draft, used]);
  const invalid = useMemo(
    () =>
      checkDraft(draft).filter(
        (p) =>
          p.at.includes("design") ||
          p.at === "images" ||
          p.at.startsWith("images.") ||
          p.at === "",
      ),
    [draft],
  );
  const count = useMemo(
    () =>
      draft.cards.reduce(
        (total, d) => total + sidesOf(draft, d).filter((s) => !s.whole).length,
        0,
      ),
    [draft],
  );
  const update = (patch: Partial<Design>) => {
    let next = draft;
    for (const [k, v] of Object.entries(patch))
      next = put(next, target + "." + k, v);
    stage(next);
    review(false);
  };
  const affected = draft.cards
    .filter((c, i) => c !== start.current.cards[i])
    .map((c) => c.name);
  const catalog = useMemo(
    () =>
      draft.cards.flatMap((d, i) => {
        const seen = new Set<string>();
        return sidesOf(draft, d).flatMap((s) => {
          const p = "cards." + i + "." + s.path + ".face.design";
          if (seen.has(p) || s.whole) return [];
          seen.add(p);
          return [
            {
              path: p,
              name: d.name + " · " + s.label + (s.half ? "（双面）" : ""),
            },
          ];
        });
      }),
    [draft],
  );
  useEffect(() => review(false), [draft]);
  const changed = draft !== start.current;
  const finish = () => {
    if (pack !== start.current) return note("草稿已变更，请重新打开。");
    if (!changed || invalid.length) return;
    if (!confirm) {
      review(true);
      return;
    }
    change(draft, "应用素材与主题", "素材与主题已更新");
    close();
  };
  const missing = keys.filter((k) => !Object.hasOwn(draft.images, k));
  const currentSide =
    side && side.whole ? addressOf(draft.images, side.whole) : undefined;
  return (
    <Modal
      className="dossier-window mk-window mk-design"
      title="素材与主题"
      paged={false}
      onClose={close}
    >
      <div className="mk-setup-body">
        <div className="md-tools">
          {(["包", "本面", "素材"] as const).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={scope === k}
              disabled={k === "本面" && !path}
              onClick={() => {
                select(k);
                review(false);
                note("");
              }}
            >
              {k === "包" ? "全包主题" : k === "本面" ? "单卡覆盖" : "图片管理"}
            </button>
          ))}
          <small>
            {Object.keys(draft.images).length} / {LIMITS.images} 张 ·{" "}
            {missing.length} 张缺失
          </small>
        </div>
        <div className="md-columns">
          <aside>
            <select
              aria-label="预览模块"
              value={card}
              onChange={(e) => {
                pickCard(+e.target.value);
                pickSide(0);
              }}
            >
              {draft.cards.map((v, i) => (
                <option key={i} value={i}>
                  {i + 1} · {v.name}
                </option>
              ))}
            </select>
            {!!sides.length && (
              <select
                aria-label="牌面"
                value={index}
                onChange={(e) => pickSide(+e.target.value)}
              >
                {sides.map((s, i) => (
                  <option value={i} key={i}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
            <Sample side={side} whole={currentSide} />
            <small>
              双面抉择共用主题，单独的图层字色、固定背景与指定星级优先。预设牌面保留原有文字对比和装饰字体。
            </small>
          </aside>
          {scope !== "素材" ? (
            <section key={target}>
              <div className="md-tools">
                <strong>
                  {scope === "包" ? "所有自动绘制的牌面" : side?.label}
                </strong>
                <button
                  type="button"
                  onClick={() => stage(put(draft, target, undefined))}
                >
                  {scope === "包" ? "还原默认" : "跟随全包"}
                </button>
                {scope === "本面" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={!!current.independent}
                      onChange={(e) =>
                        update({ independent: e.target.checked || undefined })
                      }
                    />
                    不继承全包
                  </label>
                )}
              </div>
              <div className="md-swatches">
                {Object.entries(FACE_THEMES).map(([k, v]) => (
                  <button
                    type="button"
                    key={k}
                    style={{
                      background: v.background,
                      color: v.ink,
                      borderColor: v.border,
                    }}
                    aria-pressed={current.theme === k}
                    onClick={() =>
                      update({
                        theme: k as Design["theme"],
                        background: undefined,
                        ink: undefined,
                        border: undefined,
                        accent: undefined,
                      })
                    }
                  >
                    <b style={{ color: v.accent }}>◆ </b>
                    {v.label}
                  </button>
                ))}
              </div>
              <div className="md-fields">
                {designColors.map((k) => (
                  <label key={k}>
                    {colors[k]}
                    <input
                      type="color"
                      value={active[k] ?? FACE_THEMES.slate[k]}
                      onChange={(e) => update({ [k]: e.target.value })}
                    />
                  </label>
                ))}
                <label>
                  正文字体
                  <select
                    value={current.font ?? ""}
                    onChange={(e) =>
                      update({
                        font: (e.target.value || undefined) as Design["font"],
                      })
                    }
                  >
                    <option value="">自动</option>
                    <option value="sans">黑体</option>
                    <option value="serif">宋体</option>
                    <option value="mono">等宽</option>
                  </select>
                </label>
                <label>
                  边框
                  <select
                    value={current.frame ?? ""}
                    onChange={(e) =>
                      update({
                        frame: (e.target.value || undefined) as Design["frame"],
                      })
                    }
                  >
                    <option value="">自动</option>
                    <option value="line">单线</option>
                    <option value="double">双线</option>
                    <option value="none">无</option>
                  </select>
                </label>
                <label>
                  稀有度
                  <select
                    value={current.rarity ?? ""}
                    onChange={(e) =>
                      update({
                        rarity:
                          e.target.value === ""
                            ? undefined
                            : Number(e.target.value),
                      })
                    }
                  >
                    <option value="">自动</option>
                    {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} 星
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {(["icon", "backdrop"] as const).map((field) => {
                const src =
                  active[field] && addressOf(draft.images, active[field]);
                const label = field === "icon" ? "角标" : "背景图";
                return (
                  <div className="md-tools" key={field}>
                    {src && <img className="md-mini" src={src} alt={label} />}
                    <label>
                      {label}
                      <select
                        value={current[field] ?? ""}
                        onChange={(e) =>
                          update({ [field]: e.target.value || undefined })
                        }
                      >
                        <option value="">自动</option>
                        {Object.keys(draft.images).map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      导入并裁剪
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file)
                            void openPicture(file)
                              .then((picture) =>
                                open({
                                  value: { picture },
                                  field,
                                  slot: target,
                                }),
                              )
                              .catch(() => note("图片无法读取"));
                        }}
                      />
                    </label>
                    {src && src.startsWith("data:image/") && (
                      <button
                        type="button"
                        onClick={() =>
                          void cutAgain(src)
                            .then((value) =>
                              open({ value, field, slot: target }),
                            )
                            .catch(() => note("无法打开原图"))
                        }
                      >
                        重新裁剪
                      </button>
                    )}
                  </div>
                );
              })}

              {scope === "本面" && (
                <details>
                  <summary>
                    把本卡设置复制到其他牌面 · 已选 {checked.length}
                  </summary>
                  <small>会覆盖勾选项的单卡主题，不修改文字及版式。</small>
                  <div className="md-tools">
                    <button
                      type="button"
                      onClick={() =>
                        mark(
                          catalog
                            .filter((c) => c.path !== path)
                            .map((c) => c.path),
                        )
                      }
                    >
                      全选
                    </button>
                    <button type="button" onClick={() => mark([])}>
                      清空
                    </button>
                    <button
                      type="button"
                      disabled={!checked.length}
                      onClick={() => {
                        let next = draft;
                        for (const p of checked)
                          if (p !== path)
                            next = put(
                              next,
                              p,
                              at(draft, target) ? { ...current } : undefined,
                            );
                        stage(next);
                        mark([]);
                        note("已在预览副本更新选中的主题");
                      }}
                    >
                      更新预览
                    </button>
                  </div>
                  <div className="md-rows">
                    {catalog
                      .filter((c) => c.path !== path)
                      .map((c) => (
                        <label key={c.path}>
                          <input
                            type="checkbox"
                            checked={checked.includes(c.path)}
                            onChange={(e) =>
                              mark(
                                e.target.checked
                                  ? [...checked, c.path]
                                  : checked.filter((v) => v !== c.path),
                              )
                            }
                          />
                          {c.name}
                        </label>
                      ))}
                  </div>
                </details>
              )}
            </section>
          ) : (
            <section>
              <div className="md-tools">
                <input
                  type="search"
                  aria-label="图片名"
                  placeholder="查找图片"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                <button
                  type="button"
                  disabled={!diff.freed}
                  onClick={() => {
                    stage(diff.pack);
                    note("已在预览中合并 " + diff.freed + " 张相同的图片");
                  }}
                >
                  合并相同图片 · {diff.freed}
                </button>
              </div>
              <div className="md-images">
                {shown.map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={item === k}
                    onClick={() => {
                      choose(k);
                      replace("");
                    }}
                  >
                    {draft.images[k] ? (
                      <img src={draft.images[k]} alt="" loading="lazy" />
                    ) : (
                      <strong>缺图</strong>
                    )}
                    {k} · {used.get(k)?.length ?? 0} 处
                  </button>
                ))}
              </div>
              {item && (
                <>
                  <strong>
                    {item} · {refs.length} 处固定引用
                  </strong>
                  <div className="md-rows">
                    {refs.map((p) => (
                      <small key={p}>{p}</small>
                    ))}
                  </div>
                  <div className="md-tools">
                    <select
                      aria-label="替换图片"
                      value={to}
                      onChange={(e) => replace(e.target.value)}
                    >
                      <option value="">替换为…</option>
                      {Object.keys(draft.images)
                        .filter((k) => k !== item)
                        .map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={
                        !refs.length ||
                        !to ||
                        !Object.hasOwn(draft.images, to) ||
                        item === to
                      }
                      onClick={() => {
                        stage(refs.reduce((acc, p) => put(acc, p, to), draft));
                        note(
                          "已在预览中替换 " +
                            refs.length +
                            " 处 " +
                            item +
                            " → " +
                            to,
                        );
                        replace("");
                      }}
                    >
                      预览替换 {refs.length} 处
                    </button>
                  </div>
                </>
              )}
              <small>
                只改已知图片位置。动态公式与草稿库保持原样，仍有引用的图片不会删除。
              </small>
            </section>
          )}
        </div>
        <footer>
          {invalid.length > 0 && (
            <small role="alert">
              {invalid[0].at} · {invalid[0].text}
            </small>
          )}
          {message && <small role="status">{message}</small>}
          {confirm && (
            <p>
              全包主题
              {start.current.design === draft.design
                ? "不变"
                : "已修改，作用于 " + count + " 个自动牌面"}
              。单独修改的模块 {affected.length} 个。
              {affected.slice(0, 10).join("、")}
              {affected.length > 10 ? "…" : ""} 图片净变化{" "}
              {Object.keys(draft.images).length -
                Object.keys(pack.images).length}{" "}
              张。
            </p>
          )}
          <div className="md-tools">
            <button type="button" onClick={close}>
              取消
            </button>
            <button
              type="button"
              disabled={!changed}
              onClick={() => {
                stage(start.current);
                note("");
                mark([]);
              }}
            >
              还原全部预览
            </button>
            <button
              type="button"
              disabled={!changed || !!invalid.length}
              onClick={finish}
            >
              {confirm ? "确认应用 · 可撤销" : "查看改动"}
            </button>
          </div>
        </footer>
        {cut && (
          <Cutter
            cut={cut.value}
            shape={cut.field === "icon" ? "logo" : "scene"}
            size={cut.field === "icon" ? [280, 280] : [960, 1040]}
            onClose={() => open(undefined)}
            onDone={(data) => {
              const key = imageKey(draft.images, data);
              const next = {
                ...draft,
                images: { ...draft.images, [key]: data },
              };
              stage(put(next, cut.slot + "." + cut.field, key));
              open(undefined);
            }}
          />
        )}
      </div>
    </Modal>
  );
}
