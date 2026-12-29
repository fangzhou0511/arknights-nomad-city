import { bundledFans } from "../transport.ts";
import { checkSelection } from "../workshop-check.ts";
import { library } from "../diy.ts";
import { useState } from "react";
import {
  FAN_CARDS,
  FAN_CATEGORIES,
  fanCounts,
  fanImage,
  fanReady,
  fanSelection,
  type FanCard,
  type FanCategory,
} from "../../../../packages/shared/fan-cards.ts";
import { isMyPack } from "../card-packs.ts";
import { assetUrl } from "../resource-media.ts";
import { Modal } from "./Modal.tsx";

const HINTS: Record<FanCategory, string> = {
  entrepreneur: "加入可选企业家。选入会自动打开感染者专家规则。",
  company:
    "加入合作企业候选池，自动启用企业扩展。专属干员和设施只跟随所属企业。",
  role: "与罗德岛干员混洗，抽回原来的数量。选入会自动打开企业扩展。",
  facility:
    "与设施牌混洗，抽回原来的数量。标有「需要企业扩展」的设施会自动开启该扩展。",
  pattern: "放进样式池，按规则随机抽取。选入会自动打开企业扩展。",
  scenario:
    "改整局的玩法：地图、规则数值、计分、新阶段、探索事件或授勋。一局只能选一个。",
};

/** Packs met in other people's rooms are borrowed, not one's own to deal. */
const mine = () => FAN_CARDS.filter((c) => !c.pack || isMyPack(c.pack.hash));

/** Lets the host pick which fan-made cards join the next table. */
export function FanCardWindow({
  selected,
  onChange,
  onClose,
}: {
  selected: string[];
  onChange: (ids: string[]) => void;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<FanCategory>("entrepreneur");
  const [viewing, setViewing] = useState<FanCard | null>(null);
  const cards = mine().filter((card) => card.category === category);
  const review = checkSelection([{ name: "", cards: selected }]);
  const current = FAN_CATEGORIES.find((item) => item.id === category)!;
  const ids = cards.map((card) => card.id).filter(fanReady);
  const chosen = ids.filter((id) => selected.includes(id)).length;
  const waiting = cards.length - ids.length;
  const set = (changed: string[], on: boolean) =>
    onChange(
      fanSelection(
        on
          ? [...selected, ...changed]
          : selected.filter((id) => !changed.includes(id)),
      ),
    );
  return (
    <>
      <Modal
        title="应用同人"
        className="dossier-window fan-window"
        paged={false}
        onClose={onClose}
      >
        <div className="fan-tabs" role="group" aria-label="同人卡分类">
          {FAN_CATEGORIES.map((item) => {
            const all = mine().filter(
              (card) => card.category === item.id && fanReady(card.id),
            );
            const count = all.filter((c) => selected.includes(c.id)).length;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === category}
                onClick={() => setCategory(item.id)}
              >
                {item.name}
                <small className={count ? "chosen" : ""}>
                  {count} / {all.length}
                </small>
              </button>
            );
          })}
        </div>
        <div className="fan-toolbar">
          <p>{HINTS[category]}</p>
          <div>
            {category !== "scenario" && (
              <button
                type="button"
                disabled={chosen === ids.length}
                onClick={() => set(ids, true)}
              >
                全选{current.name}
              </button>
            )}
            <button
              type="button"
              disabled={!chosen}
              onClick={() => set(ids, false)}
            >
              清空
            </button>
          </div>
        </div>
        <div
          className={`fan-grid ${category === "pattern" ? "wide" : ""}`}
          key={category}
        >
          {cards.map((card) => {
            const on = selected.includes(card.id);
            const ready = fanReady(card.id);
            return (
              <article key={card.id} className={on ? "chosen" : ""}>
                <button
                  type="button"
                  className="fan-card"
                  disabled={!ready}
                  aria-pressed={on}
                  aria-label={`${card.name}${card.note ? `，${card.note}` : ""}${ready ? "" : "，未实装"}`}
                  onClick={() => set([card.id], !on)}
                >
                  <img
                    src={assetUrl(fanImage(card.images[0].file))}
                    alt=""
                    draggable={false}
                  />
                  <i aria-hidden="true">{on ? "✓" : ""}</i>
                </button>
                <div>
                  <strong>{card.name}</strong>
                  {card.note && <small>{card.note}</small>}
                  {card.replaces && <small>替换「{card.replaces}」</small>}
                  {card.pack && <small>{card.pack.name}</small>}
                  {card.needs === "expansion" && <small>需要企业扩展</small>}
                  {card.needs === "oripathy" && <small>需要感染者扩展</small>}
                  {!ready && <small className="fan-waiting">未实装</small>}
                </div>
                <button
                  type="button"
                  className="fan-view"
                  aria-label={`查看${card.name}大图`}
                  onClick={() => setViewing(card)}
                >
                  {card.images.length > 1
                    ? `看全部 ${card.images.length} 张`
                    : "看大图"}
                </button>
              </article>
            );
          })}
        </div>
        <div className="fan-footer">
          <select
            aria-label="本地模组"
            value=""
            onChange={(e) => {
              const item = library().find((p) => p.name === e.target.value);
              onChange(item?.cards ?? []);
            }}
          >
            <option disabled value="">
              本地模组
            </option>
            <option value=" ">清空选择</option>
            {library().map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
          <p aria-live="polite">
            <strong>
              {selected.length
                ? `已选：${fanCounts(selected).join(" · ")}`
                : bundledFans ? "内置同人卡可直接选用" : "自选卡牌会在建房时安装到本机"}
            </strong>
            {waiting > 0 && (
              <small>本类有 {waiting} 项未实装，仅可查看牌面。</small>
            )}
            {review.notes.map((note) => (
              <small key={note}>{note}</small>
            ))}
          </p>
          <button type="button" className="primary-button" onClick={onClose}>
            选好了
          </button>
        </div>
      </Modal>
      {viewing && (
        <Modal
          title={viewing.name}
          className="dossier-window fan-window fan-viewer"
          paged={false}
          onClose={() => setViewing(null)}
        >
          <div
            className={`fan-sheet ${viewing.category === "pattern" ? "wide" : ""} ${viewing.images.length === 1 ? "single" : ""}`}
          >
            {viewing.images.map((image) => (
              <figure key={image.file}>
                <img src={assetUrl(fanImage(image.file))} alt={image.caption} />
                {viewing.images.length > 1 && (
                  <figcaption>{image.caption}</figcaption>
                )}
              </figure>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
