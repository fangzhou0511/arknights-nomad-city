import { useState } from "react";
import type { ZoneDef } from "../../../../packages/rules/src/mods/library.ts";
import type { Block } from "../../../../packages/rules/src/mods/blocks.ts";
import { at, put, slotsOf } from "./model.ts";
import { followWords } from "./follow-words.ts";
import { useEditing } from "./fields.tsx";
import { ask } from "../components/Ask.tsx";

const recipes = ["倒计时状态", "技能冷却", "每回合次数", "进度条"] as const;
type Recipe = (typeof recipes)[number];
const valid = (s: string) =>
  /^[\p{L}\p{N}_-]{1,24}$/u.test(s) && s !== "__proto__";

/** Generates ordinary editable if/variable blocks, so undo restores both the definition and skill. */
export function StatusBuilder() {
  const { def, base, change, pack, set, say } = useEditing();
  const [kind, pick] = useState<Recipe>("倒计时状态");
  const [name, rename] = useState("");
  const [raw, type] = useState("2");
  const [target, select] = useState("");
  const [shared, share] = useState(false);
  const [event, write] = useState("");
  const slots = slotsOf(def).filter((s) => Array.isArray(at(def, s.path)));
  const path = slots.find((s) => s.path === target)?.path ?? slots[0]?.path;
  const id = name.trim() || kind;
  const cap = Number(raw);
  const countdown = kind === "倒计时状态" || kind === "技能冷却";
  const wrap = kind === "每回合次数" || kind === "技能冷却";
  const ready =
    valid(id) &&
    !Object.hasOwn(def.zones ?? {}, id) &&
    Number.isInteger(cap) &&
    cap > 0 &&
    cap <= 999;
  const compatible = new Map<string, ZoneDef>();
  for (const c of pack.cards)
    for (const [k, z] of Object.entries(c.zones ?? {}))
      if (z.variable?.shared && !Object.hasOwn(def.zones ?? {}, k))
        compatible.set(k, z);
  const add = async () => {
    if (!ready || !path) return;
    const current: Block[] = at(def, path);
    if (wrap && !current.length)
      return say("先给这个技能添加积木，再设置发动限制");
    const z: ZoneDef = {
      label: id.slice(0, 16),
      start: 0,
      variable: {
        type: "int",
        scope: "player",
        life: kind === "每回合次数" ? "round" : "game",
        min: 0,
        max: cap,
        ...(countdown ? { countdown: true } : { meter: true }),
        ...(shared ? { shared: true } : {}),
      },
    };
    const tick: Block = {
      do: "variable",
      name: id,
      op: "set",
      to: countdown ? String(cap) : "min(old + 1, " + cap + ")",
    };
    const gate: Block = {
      do: "if",
      if: "note('" + id + "') < " + (countdown ? 1 : cap),
      then: [tick, ...current],
    };
    if (
      wrap &&
      !(await ask({
        title: "给整个技能加限制？",
        text: "在进入技能时先记一次，再执行原有积木。若需要支付成功后才计入，可以在编辑器中移动记录积木。",
        yes: "应用限制",
      }))
    )
      return;
    const next = put(
      { ...def, zones: { ...def.zones, [id]: z } },
      path,
      wrap ? [gate] : [...current, tick],
    );
    change(
      put(pack, base, followWords(def, next)),
      "设置" + kind,
      "已生成可编辑的积木和变量「" + id + "」",
    );
    rename("");
  };
  const key = event.trim();
  const listening = def.listen ?? [];
  const toggle = (s: string) => {
    const next = listening.includes(s)
      ? listening.filter((k) => k !== s)
      : [...listening, s];
    if (next.length > 16) return say("一张卡最多监听 16 个事件");
    set("listen", next.length ? next : undefined);
  };
  const createEvent = () => {
    if (
      !valid(key) ||
      listening.length >= 16 ||
      Object.hasOwn(def.parts ?? {}, key)
    )
      return;
    set("", {
      ...def,
      parts: { ...def.parts, [key]: [] },
      listen: [...new Set([...listening, key])],
    });
    write("");
    say("已监听「" + key + "」，请到写好的段落里添加响应积木");
  };
  return (
    <details className="wide mk-status-maker">
      <summary>状态、冷却和跨卡联动</summary>
      <div style={{ display: "grid", gap: 8, minWidth: 0 }}>
        <label>
          机制{" "}
          <select value={kind} onChange={(e) => pick(e.target.value as Recipe)}>
            {recipes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          变量编号{" "}
          <input
            placeholder={kind}
            value={name}
            maxLength={24}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <label>
          {countdown ? "回合数（含当前回合）" : "上限"}{" "}
          <input
            type="number"
            value={raw}
            min={1}
            max={999}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <label>
          技能{" "}
          <select
            style={{ maxWidth: "100%" }}
            value={path ?? ""}
            onChange={(e) => select(e.target.value)}
          >
            {slots.map((s) => (
              <option key={s.path} value={s.path}>
                {s.group} · {s.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={shared}
            onChange={(e) => share(e.target.checked)}
          />{" "}
          允许同包其他卡绑定这份公开变量
        </label>
        <small>
          {kind === "倒计时状态"
            ? "末尾写入持续时间，每过一回合自动减一。在别的技能里用记录值大于零判断状态生效。"
            : kind === "进度条"
              ? "在末尾加一，达到上限后保持。"
              : kind === "技能冷却"
                ? "仅在冷却为零时进入技能，冷却每回合减一。"
                : "同一玩家每回合达到上限后跳过整个技能，下回合清零。"}
        </small>
        {!ready && (
          <small>
            请用未占用的编号（文字、数字、下划线或短横线）和 1～999 的整数。
          </small>
        )}
        {!path && <small>请先添加技能或段落。</small>}
        <button
          type="button"
          disabled={!ready || !path}
          onClick={() => void add()}
        >
          生成{kind}
        </button>
        {Array.from(compatible, ([k, z]) => (
          <button
            type="button"
            key={k}
            onClick={() =>
              set("zones", { ...def.zones, [k]: structuredClone(z) })
            }
          >
            绑定同包变量「{k}」
          </button>
        ))}
        <b>自定义事件</b>
        <small>
          用「发出自定义事件」通知同包已启用的卡，以发送者的玩家身份执行同名段落。段落可用
          param 读取整数参数。接收时只可继续派发已在「事件与触发器」里声明的事件，最多 4 层。单卡试玩只会通知本卡。
        </small>
        {Array.from(new Set([...Object.keys(def.parts ?? {}), ...listening]))
          .filter((s) => valid(s) || listening.includes(s))
          .map((s) => (
            <label key={s}>
              <input
                type="checkbox"
                checked={listening.includes(s)}
                onChange={() => toggle(s)}
              />{" "}
              监听「{s}」
            </label>
          ))}
        <input
          aria-label="新事件名称"
          placeholder="例如 科研完成"
          maxLength={24}
          value={event}
          onChange={(e) => write(e.target.value)}
        />
        <button
          type="button"
          disabled={
            !valid(key) ||
            Object.hasOwn(def.parts ?? {}, key) ||
            listening.length >= 16
          }
          onClick={createEvent}
        >
          创建同名段落并监听
        </button>
      </div>
    </details>
  );
}
