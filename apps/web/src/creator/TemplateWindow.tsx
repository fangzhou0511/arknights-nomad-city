/** Choosing an official card to begin with; the whole card is taken over. */
import { useMemo, useState } from "react";
import { ask } from "../components/Ask.tsx";
import { Modal } from "../components/Modal.tsx";
import { assetUrl } from "../resource-media.ts";
import type { FaceKind } from "./face/card.ts";
import { useEditing } from "./fields.tsx";
import { textOf } from "./ImportWindow.tsx";
import {
  fromTemplate,
  partFromTemplate,
  partWouldLose,
  templatesOf,
  usedAt,
  wouldLose,
} from "./templates.ts";

/** `path` for a card that only comes with the open one. */
export function TemplateButton({ path }: { path?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        选择模板
      </button>
      {open && <TemplateWindow path={path} onClose={() => setOpen(false)} />}
    </>
  );
}
function TemplateWindow({
  path,
  onClose,
}: {
  path?: string;
  onClose: () => void;
}) {
  const { def, set, say, pack } = useEditing();
  const kind = !path
    ? def.kind
    : path.startsWith("roles.")
      ? "role"
      : "facility";
  const face = (kind === "entrepreneur" ? "expert" : kind) as FaceKind;
  const all = useMemo(() => templatesOf(kind), [kind]);
  const used = usedAt(def, path);
  const [chosen, setChosen] = useState(used ?? all[0]);
  const [query, setQuery] = useState("");
  const shown = all.filter((t) =>
    `${t.name} ${t.shows}`.includes(query.trim()),
  );
  // What the search leaves out is not what will be taken.
  const picked = shown.includes(chosen) ? chosen : (shown[0] ?? chosen);
  const text = textOf({ template: picked }, face).replaceAll("**", "");
  async function take() {
    const lost = path ? partWouldLose(pack, def, path) : wouldLose(pack, def);
    if (
      lost &&
      !(await ask({
        title: `换成「${picked.name}」的模板？`,
        text: "这张卡现在的牌面和效果会被替换，可以撤销。",
        yes: "换成模板",
      }))
    )
      return;
    set(
      "",
      path
        ? partFromTemplate(pack, def, path, picked.id)
        : fromTemplate(pack, def, picked.id),
    );
    say(
      `已换成「${picked.name}」的模板，${kind === "entrepreneur" ? "点抉择牌看每一面的积木" : "点效果看每一块积木"}`,
    );
    onClose();
  }
  return (
    <Modal
      title="选择模板"
      className="dossier-window mk-window mk-add mk-import"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-import-body">
        <div className="mk-import-list">
          {all.length > 14 && (
            <input
              type="search"
              aria-label="搜索模板"
              placeholder={kind === "facility" ? "搜索名字或颜色" : "搜索名字"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          )}
          <div
            className={`mk-cards k-${face}`}
            role="group"
            aria-label="官方模板"
          >
            {shown.map((t) => (
              <button
                type="button"
                key={t.id}
                aria-label={`模板：${t.name}（${t.shows}）`}
                aria-pressed={t === picked}
                onClick={() => setChosen(t)}
              >
                <img src={assetUrl(t.printed)} alt="" loading="lazy" />
                {t.name}
                <small>{t.shows}</small>
              </button>
            ))}
            {!shown.length && <p>没有找到。</p>}
          </div>
        </div>
        <div className="mk-import-side mk-template-side">
          <h3>{picked.name}</h3>
          <button type="button" className="mk-red" onClick={() => void take()}>
            用这个模板
          </button>
          <small>
            整张搬过来：牌面、文字和每一块积木都能改。
            {used === picked && "这张卡就是从它改来的。"}
          </small>
          <img src={assetUrl(picked.printed)} alt={`${picked.name}的牌面`} />
          {text && <p>{text}</p>}
        </div>
      </div>
    </Modal>
  );
}
