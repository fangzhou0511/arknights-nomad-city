import { preference } from "../phone/rival-mode.ts";
import { useState } from "react";
import { getHaptics, setHaptics } from "../haptics.ts";

type Choice = { motion: string; screen: string };
/** Only the packaged app sets this: how much moves, and when the screen may sleep. */
export const displayChoices = () =>
  (
    window as {
      nomadDisplay?: {
        get: () => Choice;
        set: (next: Partial<Choice>) => void;
      };
    }
  ).nomadDisplay;

const ROWS: {
  key: keyof Choice;
  name: string;
  options: [value: string, label: string, note: string][];
}[] = [
  {
    key: "motion",
    name: "动画",
    options: [
      [
        "full",
        "完整",
        "全部播放。30 秒没碰屏幕，飘动的装饰先停住，一碰就继续。",
      ],
      [
        "calm",
        "简化",
        "飘动的装饰不动，窗口和提示只明暗一次、不移动；移动城市、出牌照常播放。",
      ],
      ["off", "关", "什么都不动，最省电。对手做了什么，看右边那一栏的文字。"],
    ],
  },
  {
    key: "screen",
    name: "屏幕",
    options: [
      [
        "auto",
        "自动熄",
        "5 分钟没人碰、人机也没在走，就按手机自己的时间熄屏。",
      ],
      ["on", "一直亮", "开着游戏就不熄屏，比较费电。"],
    ],
  },
];

export function DisplaySettings() {
  const local = displayChoices()!;
  const [now, setNow] = useState(local.get);
  const [mode, setMode] = useState(preference);
  const [vibe, setVibe] = useState(getHaptics);
  return (
    <div className="display-settings">
      {ROWS.map(({ key, name, options }) => (
        <section key={key} aria-label={name}>
          <strong>{name}</strong>
          <div role="group" aria-label={name}>
            {options.map(([value, label]) => (
              <button
                key={value}
                aria-pressed={now[key] === value}
                onClick={() => {
                  local.set({ [key]: value });
                  setNow(local.get());
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p>{options.find(([value]) => value === now[key])?.[2]}</p>
        </section>
      ))}
      <section aria-label="人机演出">
        <strong>人机演出</strong>
        <div role="group" aria-label="人机演出">
          {[
            ["fast", "快速"],
            ["standard", "标准"],
            ["watch", "观赏"],
          ].map(([id, label]) => (
            <button
              key={id}
              aria-pressed={mode === id}
              onClick={() => {
                localStorage.setItem("nomad:rival-show", id);
                setMode(id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <p>
          快速看摘要，标准看移动，观赏加公开牌和收支。人机速度快或动画简化、关闭时仅看摘要。
        </p>
      </section>
      <section aria-label="震动">
        <strong>震动</strong>
        <div role="group" aria-label="震动">
          <button
            aria-pressed={vibe}
            onClick={() => {
              setHaptics(true);
              setVibe(true);
            }}
          >
            开
          </button>
          <button
            aria-pressed={!vibe}
            onClick={() => {
              setHaptics(false);
              setVibe(false);
            }}
          >
            关
          </button>
        </div>
        <p>
          {vibe
            ? "确认落子轻震 10ms，轮到你行动轻震 20ms。"
            : "已关闭触感震动，不打扰也更省电。"}
        </p>
      </section>
    </div>
  );
}
