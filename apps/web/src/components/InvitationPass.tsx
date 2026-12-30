import { entrepreneurPresentation } from "../entrepreneur.ts";
import { cityModel } from "../seat-art.ts";
import { assetUrl } from "../resource-media.ts";
import { useRef, useState } from "react";
import type { RoomView } from "../network.ts";
import { shareAddress } from "../transport.ts";
import { capacity } from "../../../../packages/shared/lobby.ts";
import {
  BOT_DIFFICULTIES,
  DIFFICULTY_INFO,
  PERSONA_INFO,
  botStyleLabel,
  personasFor,
  type BotProfile,
} from "../../../../packages/rules/src/bot-personas.ts";

/** The company persona is only offered when the game has enterprises. */
const personaChoices = (expansion: boolean) => [
  {
    id: "random" as const,
    name: "随机",
    motto: "风格保密，换路线或终局时揭晓",
  },
  ...personasFor(expansion).map((id) => ({ id, ...PERSONA_INFO[id] })),
];
const DIFFICULTY_CHOICES = [
  ...BOT_DIFFICULTIES.map((id) => ({ id, ...DIFFICULTY_INFO[id] })),
  { id: "random", name: "随机", motto: "终局时揭晓" },
] as const;

export function InvitationPass({
  start = "friends",
  room,
  disabled,
  onAddBot,
  onRemoveBot,
}: {
  /** Which side opens first. */
  start?: "friends" | "bots";
  room: RoomView;
  disabled: boolean;
  onAddBot: (profile: BotProfile) => void;
  onRemoveBot: (id: string) => void;
}) {
  const offline = import.meta.env.MODE === "android";
  const [mode, setMode] = useState<"friends" | "bots">(
    offline ? "bots" : start,
  );
  const [profile, setProfile] = useState<BotProfile>({
    persona: "random",
    difficulty: "normal",
  });
  const choices = personaChoices(!!room.expansion);
  const persona = choices.find((p) => p.id === profile.persona) ?? choices[0];
  const difficulty = DIFFICULTY_CHOICES.find(
    (d) => d.id === profile.difficulty,
  )!;
  const canArrange = room.me === room.hostId && !room.game;
  const arranging = mode === "bots" && canArrange;
  const bots = room.seats.filter((s) => s.bot);
  const address = shareAddress(room.id);
  const field = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState<"idle" | "done" | "manual">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setCopied("done");
    } catch {
      field.current?.focus();
      field.current?.select();
      setCopied("manual");
    }
  };
  return (
    <div className="invitation-pass">
      <div className="invitation-ticket">
        <div className="invitation-pass-heading">
          <span>{room.isPublic ? "PUBLIC" : "PRIVATE"} EXPEDITION / 105</span>
          <span>{arranging ? "人机同行档案" : "好友通行凭证"}</span>
        </div>
        <div className="invitation-pass-code">
          <img src={assetUrl("/assets/city-model-0.svg")} alt="" />
          <div>
            <small>{offline ? "本机对局" : "邀请房间码"}</small>
            <strong>{room.id}</strong>
            <span>
              {room.oripathy
                ? `感染者 · ${room.expert ? "企业家抉择" : "常规玩法"}`
                : room.expansion
                  ? "铸基者 + 企业扩展"
                  : "铸基者 · 基础版"}
            </span>
          </div>
        </div>
        <div className="invitation-seats">
          <span>
            {room.game
              ? "已启程 · 原玩家可返回"
              : room.seats.length === capacity(room)
                ? "本桌已满"
                : `已入座 ${room.seats.length} / ${capacity(room)} · 余 ${capacity(room) - room.seats.length} 席`}
          </span>
          <div aria-hidden="true">
            {Array.from({ length: capacity(room) }, (_, i) => (
              <span key={i} className={room.seats[i] ? "occupied" : ""}>
                {room.seats[i] ? (
                  <img
                    src={assetUrl(entrepreneurPresentation({ seat: i }).avatar)}
                    alt=""
                  />
                ) : (
                  "＋"
                )}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="invitation-controls">
        {!offline && canArrange && (
          <div
            className="invitation-mode-tabs"
            role="group"
            aria-label="邀请同行者方式"
          >
            <button
              aria-pressed={!arranging}
              onClick={() => setMode("friends")}
            >
              邀请朋友 <span>分享通行凭证</span>
            </button>
            <button aria-pressed={arranging} onClick={() => setMode("bots")}>
              人机同行 <span>安排自动席位</span>
            </button>
          </div>
        )}
        {arranging ? (
          <section className="invitation-bots" aria-label="安排人机同行者">
            <p>
              {offline
                ? "移除席位后，可重新选择人机风格与难度。"
                : "人机可与朋友混合入座，自动行动，独立计分。"}
            </p>
            <div className="invitation-bot-list">
              {bots.map((bot) => {
                const index = room.seats.findIndex((s) => s.id === bot.id);
                return (
                  <div className="invitation-bot-seat" key={bot.id}>
                    <img
                      src={assetUrl(
                        entrepreneurPresentation({ seat: index }).avatar,
                      )}
                      alt=""
                    />
                    <div>
                      <strong>{bot.name}</strong>
                      <small>
                        第 {index + 1} 席 · {botStyleLabel(bot.botStyle)}
                      </small>
                    </div>
                    <button
                      disabled={disabled}
                      onClick={() => onRemoveBot(bot.id)}
                      aria-label={`移除${bot.name}`}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
            <fieldset className="invitation-bot-style">
              <legend>风格</legend>
              <div role="radiogroup" aria-label="人机风格">
                {choices.map((p) => (
                  <button
                    key={p.id}
                    role="radio"
                    aria-checked={profile.persona === p.id}
                    onClick={() => setProfile({ ...profile, persona: p.id })}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <small>{persona.motto}</small>
            </fieldset>
            <fieldset className="invitation-bot-style">
              <legend>难度</legend>
              <div role="radiogroup" aria-label="人机难度">
                {DIFFICULTY_CHOICES.map((d) => (
                  <button
                    key={d.id}
                    role="radio"
                    aria-checked={profile.difficulty === d.id}
                    onClick={() => setProfile({ ...profile, difficulty: d.id })}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
              <small>{difficulty.motto}</small>
            </fieldset>
            <button
              className="invitation-add-bot"
              disabled={disabled || room.seats.length >= capacity(room)}
              onClick={() => onAddBot(profile)}
            >
              <img
                {...cityModel(Math.min(room.seats.length, capacity(room) - 1))}
                alt=""
              />
              <span>
                <strong>
                  {room.seats.length >= capacity(room)
                    ? "本桌已满"
                    : "＋ 添加人机"}
                </strong>
                <small>
                  {room.seats.length >= capacity(room)
                    ? "移除一位人机后可重新安排"
                    : `余 ${capacity(room) - room.seats.length} 席 · 自动操作自己的城市`}
                </small>
              </span>
            </button>
          </section>
        ) : (
          <>
            <p>
              {room.game
                ? "开局后锁定席位，原玩家可用原浏览器打开地址继续。"
                : "把通行凭证分享给朋友。输入房间码，或打开下方地址，即可加入。"}
            </p>
            <label htmlFor="invitation-address">邀请地址</label>
            <input
              ref={field}
              id="invitation-address"
              className="invite-url"
              readOnly
              value={address}
              onFocus={(e) => e.target.select()}
            />
            <button className="primary-button full" onClick={() => void copy()}>
              {copied === "done" ? "已复制邀请地址 ✓" : "复制邀请地址"}
              <span aria-hidden="true">↗</span>
            </button>
            <p className="invitation-copy-status" role="status">
              {copied === "done"
                ? "地址已复制，可以发送给同行的朋友。"
                : copied === "manual"
                  ? "地址已选中，请按 Ctrl+C 复制。"
                  : "也可直接把上方六位房间码发给朋友。"}
            </p>
            <small className="invitation-network-note">
              局域网朋友请使用房主电脑的局域网 IP 地址访问游戏。
            </small>
          </>
        )}
      </div>
    </div>
  );
}
