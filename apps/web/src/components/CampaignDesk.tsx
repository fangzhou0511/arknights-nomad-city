import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  applyCommand,
  projectView,
} from "../../../../packages/rules/src/engine.ts";
import {
  strategyChoice,
  type StrategyBook,
} from "../../../../packages/rules/src/mods/strategy.ts";
import { chooseBotCommand } from "../../../../packages/rules/src/bot.ts";
import type { Command } from "../../../../packages/rules/src/types.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import { packsOf } from "../../../../packages/rules/src/mods/register.ts";
import { cardPackOf, type Pack } from "../diy.ts";
import {
  begin,
  compatible,
  fresh,
  migrate,
  outcome,
  persist,
  profiles,
  settle,
  type Edition,
  type Profile,
} from "../campaign-local.ts";
import { isPhone } from "../display-mode.ts";
import GameRoom from "../GameRoom.tsx";
import { Modal } from "./Modal.tsx";
import { ask } from "./Ask.tsx";
import "./campaign.css";

const message = (e: unknown) =>
  e instanceof Error ? e.message : "本机档案读写失败";
function describe(t: Profile["chapters"][number]) {
  const { wallet, roles, statuses, choices } = t.carry;
  return (
    [
      ...Object.entries(wallet).map(
        ([k, v]) => RESOURCE_NAMES[k as keyof typeof RESOURCE_NAMES] + " +" + v,
      ),
      ...roles,
      ...statuses.map(([k, v]) => k + " ×" + v),
      ...choices.map(([k, v]) => k + " = " + v),
    ].join(" · ") || "无继承"
  );
}
export default function CampaignDesk({
  packs,
  close,
}: {
  packs: Pack[];
  close: () => void;
}) {
  const editions = useMemo(
    () =>
      packs.flatMap((p): Edition[] => {
        const pack = cardPackOf(p),
          hash = packsOf(p.cards)[0];
        return hash && pack?.campaign ? [{ hash, pack, c: pack.campaign }] : [];
      }),
    [packs],
  );
  const [archives, update] = useState<Profile[]>([]);
  const [name, rename] = useState("");
  const [chosen, select] = useState("");
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [error, report] = useState("");
  const [playing, play] = useState(false);
  const [preview, plan] = useState<ReturnType<typeof migrate>>();
  const p = archives.find((a) => a.id === chosen);
  const ed = editions.find(
    (v) => p && v.hash === p.hash && v.c.id === p.campaign,
  );
  const reload = () =>
    profiles()
      .then(update)
      .catch((e) => report(message(e)));
  useEffect(() => {
    void reload();
  }, []);
  const save = useCallback(async (next: () => Profile, enter = false) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    report("");
    try {
      const saved = await persist(next());
      update((list) => [saved, ...list.filter((a) => a.id !== saved.id)]);
      select(saved.id);
      plan(undefined);
      if (enter) play(true);
    } catch (e) {
      report(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  const result = p && ed ? outcome(ed, p) : undefined;
  const resume = p?.run && compatible(p.run.game);
  function back() {
    if (lock.current) return;
    report("");
    if (preview) plan(undefined);
    else if (p) {
      select("");
      void reload();
    } else close();
  }
  if (playing && p?.run && ed)
    return (
      <CampaignTable
        p={p}
        ed={ed}
        busy={busy}
        error={error}
        report={report}
        save={save}
        exit={() => {
          if (!lock.current) {
            play(false);
            report("");
          }
        }}
      />
    );
  return (
    <Modal
      className="dossier-window wm-sheet"
      title={preview ? "迁移预览" : p ? "战役 · " + p.name : "本地战役档案"}
      onClose={close}
      onBack={back}
      paged={false}
      beforeClose={async () => !lock.current}
    >
      <section className="campaign-desk" aria-busy={busy}>
        {error && <p role="alert">{error}</p>}
        {preview ? (
          <>
            <p>
              迁移只复制可识别的章节解锁、白名单和历史记录。原档和当前对局仍可在原版本中打开。
            </p>
            {preview.lines.map((s, i) => (
              <p key={i}>{s}</p>
            ))}
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(() => preview.profile)}
            >
              确认另存为新档
            </button>
          </>
        ) : !p ? (
          <>
            <h3>从已安装的战役开始</h3>
            <p>
              每个档案代表一名本机玩家。首席由你操作，其余由人机操作。战役只启用选定卡包中的剧本和同包非剧本卡，独立于当前工坊勾选。
            </p>
            {editions.length ? (
              <>
                <label>
                  新玩家名{" "}
                  <input
                    value={name}
                    onChange={(e) => rename(e.target.value)}
                    maxLength={18}
                    placeholder="独立存档名称"
                  />
                </label>
                {editions.map((v) => (
                  <article key={v.hash}>
                    <h4>
                      {v.c.name} · {v.c.chapters.length} 章
                    </h4>
                    <small>
                      {v.pack.name} · {v.hash}
                    </small>
                    <button
                      type="button"
                      disabled={busy || !name.trim()}
                      onClick={() => void save(() => fresh(v, name.trim()))}
                    >
                      新建档案
                    </button>
                  </article>
                ))}
              </>
            ) : (
              <p>
                还没有已安装的战役。在创作台设置战役章节后，导出并安装完整卡包。
              </p>
            )}
            <h3>玩家档案 · {archives.length}</h3>
            {archives.map((a) => (
              <article key={a.id}>
                <h4>
                  {a.name} · {a.campaign}
                </h4>
                <small>
                  {a.hash} · {a.chapters.length} 章已解锁 · {a.id.slice(-6)}
                </small>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => select(a.id)}
                >
                  查看档案
                </button>
              </article>
            ))}
          </>
        ) : (
          <>
            <h3>
              {ed?.c.name ?? p.campaign} · {p.name}
            </h3>
            <small>
              卡包版本 {p.hash} · 存档修订 {p.rev}
            </small>
            {!ed && (
              <p role="alert">
                缺少原版本，请重新安装对应卡包，或迁移到下列兼容战役。原存档仍保留。
              </p>
            )}
            {p.run && !resume && (
              <p role="alert">局内规则版本不同，不能续局。可按章节设置重试。</p>
            )}
            {p.run && ed && (
              <article>
                <h4>
                  {p.run.chapter} · 第 {p.run.game.round} 回合 · 第{" "}
                  {p.run.attempt} 次
                </h4>
                {p.run.resolved ? (
                  <p>{p.run.resolved}</p>
                ) : result ? (
                  <>
                    <p>
                      {result.won ? "获胜" : "失败"} ·
                      选择一条结算路线。已解锁章节保留首次入口快照。
                    </p>
                    {result.options.length ? (
                      result.options.map((v, i) => (
                        <button
                          type="button"
                          key={i}
                          disabled={busy}
                          onClick={() => void save(() => settle(p, ed, i))}
                        >
                          {v.label} → {v.to ?? v.ending}
                        </button>
                      ))
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void save(() => settle(p, ed, -1))}
                      >
                        未达成下一章条件 · 记录结算
                      </button>
                    )}
                  </>
                ) : null}
                {resume && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => play(true)}
                  >
                    {p.run.game.phase === "finished" ? "查看终局" : "继续对局"}
                  </button>
                )}
              </article>
            )}
            {ed &&
              ed.c.chapters.map((d, i) => {
                const t = p.chapters.find((v) => v.id === d.id);
                const card = ed.pack.cards.find((k) => k.id === d.scenario);
                const locked =
                  p.run && !p.run.resolved && p.run.chapter !== d.id;
                return (
                  <article key={d.id}>
                    <h4>
                      {i + 1} · {d.title} · {t ? "已解锁" : "未解锁"}
                    </h4>
                    <small>
                      {card?.name} ·{" "}
                      {card?.scenario?.maps?.find((m) =>
                        m.seats.includes(d.seats),
                      )?.name ?? "默认地图"}{" "}
                      · {d.seats} 人
                    </small>
                    {t && (
                      <>
                        <p>入口快照 · {describe(t)}</p>
                        {locked ? (
                          <small>请先结算正在进行的章节</small>
                        ) : t.attempts && !d.retry ? (
                          <small>本章不能重试</small>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !!result}
                            onClick={async () => {
                              if (
                                t.attempts &&
                                !(await ask({
                                  title: "重试「" + d.title + "」？",
                                  text: "从首次解锁快照开始。本档局内进度将被覆盖，已有解锁保留。",
                                  yes: "重试",
                                }))
                              )
                                return;
                              await save(() => begin(p, ed, d.id), true);
                            }}
                          >
                            {t.attempts ? "从入口重试" : "开始本章"}
                          </button>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            {editions
              .filter((v) => v.c.id === p.campaign && v.hash !== p.hash)
              .map((v) => (
                <button
                  type="button"
                  key={v.hash}
                  disabled={busy}
                  onClick={() => plan(migrate(p, v))}
                >
                  预览迁移至 {v.pack.name} · {v.hash}
                </button>
              ))}
            {!!p.log.length && (
              <details>
                <summary>结算与迁移记录 · {p.log.length}</summary>
                {[...p.log].reverse().map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
              </details>
            )}
          </>
        )}
      </section>
    </Modal>
  );
}

function CampaignTable({
  p,
  ed,
  busy,
  error,
  save,
  exit,
  report,
}: {
  p: Profile;
  ed: Edition;
  busy: boolean;
  error: string;
  save: (next: () => Profile) => Promise<void>;
  exit: () => void;
  report: (s: string) => void;
}) {
  const run = p.run!,
    game = run.game,
    hero = game.players[0].id;
  const [manual, control] = useState<string>();
  const id = manual ?? hero;
  const view = useMemo(() => projectView(game, id), [game, id]);
  const finished = game.phase === "finished";
  const entry = p.chapters.find((v) => v.id === run.chapter);
  const strategy = ed.pack.cards.find(
    (v) => v.id === entry?.scenario,
  )?.strategy;
  const [strategyOn, setStrategyOn] = useState(false);
  const [reason, explain] = useState("");
  const book = useRef<StrategyBook>(new Map());
  const act = useCallback(
    (actor: string, command: Command) =>
      void save(() => ({
        ...p,
        run: { ...run, game: applyCommand(game, actor, command) },
      })),
    [p, run, game, save],
  );
  useLayoutEffect(() => {
    const root = document.getElementById("root");
    const before = root?.inert;
    if (root) root.inert = true;
    return () => {
      if (root) root.inert = !!before;
    };
  }, []);
  useEffect(() => {
    if (finished || busy || error) return;
    if (manual) {
      if (!view.actions.length) control(undefined);
      return;
    }
    if (view.actions.length) return;
    const timer = window.setTimeout(() => {
      try {
        for (const bot of game.players.slice(1)) {
          const v = projectView(game, bot.id);
          if (!v.actions.length) continue;
          const choice =
            strategyOn && strategy
              ? strategyChoice(
                  v,
                  strategy,
                  entry?.seed ?? 1,
                  book.current,
                  game.script,
                )
              : undefined;
          if (strategyOn)
            explain(
              v.decision?.private
                ? "私密选择，已隐藏依据"
                : (choice?.reason ?? "使用默认人机"),
            );
          const cmd = choice?.command ?? chooseBotCommand(v);
          if (cmd) act(bot.id, cmd);
          else control(bot.id);
          return;
        }
      } catch (e) {
        report(message(e));
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [
    act,
    game,
    finished,
    busy,
    error,
    manual,
    report,
    view,
    strategyOn,
    strategy,
    entry?.seed,
  ]);
  const phone = isPhone();
  const chapter = ed.c.chapters.find((d) => d.id === run.chapter)!;
  const standby = error
    ? game.players.slice(1).find((v) => projectView(game, v.id).actions.length)
        ?.id
    : undefined;
  const panel = (
    <aside className="campaign-bar">
      <strong>{chapter.title}</strong> ·{" "}
      {busy
        ? "正在保存"
        : error
          ? "操作未保存"
          : manual
            ? "代管人机"
            : "已保存"}
      {strategy && !finished && (
        <details className="campaign-strategy">
          <summary>人机 · {strategyOn ? "自定" : "默认"}</summary>
          <div>
            <label>
              <input
                type="checkbox"
                checked={strategyOn}
                onChange={(e) => {
                  book.current.clear();
                  explain("");
                  setStrategyOn(e.target.checked);
                }}
              />{" "}
              本章人机行为
            </label>
            {strategyOn && reason && <small aria-live="polite">{reason}</small>}
          </div>
        </details>
      )}
      {manual ? (
        <button type="button" onClick={() => control(undefined)}>
          交还人机
        </button>
      ) : standby ? (
        <button
          type="button"
          onClick={() => {
            report("");
            control(standby);
          }}
        >
          代管卡住的人机
        </button>
      ) : null}
      <button type="button" className="mk-leave" disabled={busy} onClick={exit}>
        {finished && !run.resolved ? "选择结算路线" : "返回档案"}
      </button>
    </aside>
  );
  return createPortal(
    <div
      className={
        "app-shell playing-table campaign-table" +
        (phone ? " phone-layout" : "")
      }
    >
      <GameRoom
        campaign
        training={panel}
        key={id}
        phone={phone}
        onBack={exit}
        net={{
          room: {
            id: "LOCAL",
            hostId: hero,
            me: id,
            revision: game.revision,
            expansion: game.expansion,
            oripathy: !!game.oripathy,
            expert: !!game.oripathy?.expert,
            phase: game.phase,
            rulesVersion: game.rulesVersion,
            seats: game.players.map((t) => ({
              id: t.id,
              name: t.name,
              ready: true,
              connected: true,
              ...(t.id === id ? {} : { bot: true as const }),
            })),
            game: view,
          },
          status: "online",
          busy,
          error,
          clearError: () => report(""),
          claims: [],
          chat: [],
          chatUntil: 0,
          sendChat: () => false,
          decideClaim: () => {},
          review: null,
          requestReview: () => {},
          closeReview: () => {},
          send: (kind: string, data: Record<string, unknown> = {}) => {
            if (kind === "command" && !finished)
              act(id, data.command as Command);
          },
        }}
      />
    </div>,
    document.body,
  );
}
