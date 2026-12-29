import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { reading, rivalMode } from "../phone/rival-mode.ts";
import { isNextStep } from "../phone/live-step.ts";
import {
  ROLE_BY_ID,
  RESOURCE_NAMES,
  FACILITY_BY_ID,
  PLAYER_COLORS,
} from "../../../../packages/rules/src/data.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { specialMarkers } from "../entrepreneur-markers.ts";
import { shortRegion, siteLayout } from "../board-layout.ts";
import { assetUrl } from "../resource-media.ts";
import {
  rivalNews,
  tellRivals,
  type RivalDeed,
  type RivalNews,
  type RivalStory,
} from "../rival-deeds.ts";

/** A change and the update it came with, to play its motion once. */
type Change = { value: number; at: number };
type Fresh = {
  score?: Change;
  markers?: Change;
  facility?: { id: string; at: number };
};

type Recent = {
  round: number;
  lap: number;
  actor: string;
  event: string;
  impact?: string;
  site?: string;
};
function latest(
  before: PlayerView,
  game: PlayerView,
  news: RivalNews,
): Recent | undefined {
  const me = game.me;
  if (
    !me ||
    before.phase !== "actions" ||
    before.round !== game.round ||
    before.players[before.active]?.id === me
  )
    return;
  const deed =
    news.deeds.find((d) => d.player === before.players[before.active]?.id) ??
    news.deeds.find((d) => d.words.length || d.score);
  const theirs = news.sites.filter((s) => s.by !== me);
  const site = theirs.find((s) => s.end !== "from") ?? theirs[0];
  const actorId = site?.by ?? deed?.player;
  const event =
    (actorId === deed?.player && deed?.words.at(-1)) ||
    (site && site.change && site.change !== "路"
      ? "影响力 " + site.change + " · " + site.id
      : "") ||
    (deed?.score ? "分数 " + (deed.score > 0 ? "+" : "") + deed.score : "");
  const actor = game.players.find((p) => p.id === actorId)?.name;
  const standing = (r: NonNullable<PlayerView["regionStandings"]>[number]) =>
    r.winner === me
      ? "领先"
      : r.leaders.includes(me)
        ? "并列"
        : r.winner
          ? "落后"
          : "未决";
  for (const r of game.regionStandings ?? []) {
    const was = before.regionStandings?.find((x) => x.region === r.region);
    if (
      !was ||
      (!was.leaders.includes(me) && !r.leaders.includes(me)) ||
      standing(was) === standing(r)
    )
      continue;
    const point = news.sites.find((x) => r.sites.includes(x.id));
    return {
      round: game.round,
      lap: before.lap,
      actor: actor ?? "局势变化",
      event: event || "区域影响力变化",
      impact:
        shortRegion(game, r.region) + " " + standing(was) + "→" + standing(r),
      site: point?.id,
    };
  }
  if (!actor || !event) return;
  return { round: game.round, lap: before.lap, actor, event, site: site?.id };
}
export type RivalFeed = {
  recent?: Recent;
  history: Recent[];
  stories: Record<string, RivalStory>;
  /** Just happened: numbers to float, a card to show. Gone after a moment. */
  fresh: Record<string, Fresh>;
  sites: { key: number; list: RivalNews["sites"] };
  /** The computer players are set to fast: numbers only, nothing to watch. */
  brief: boolean;
  /** Something is open over the map: light nothing there, now or afterwards. */
  coverMap: (covered: boolean) => void;
};

const NONE: RivalFeed = {
  history: [],
  stories: {},
  fresh: {},
  sites: { key: 0, list: [] },
  brief: false,
  coverMap: () => {},
};
/**
 * Who a region counts for, in a word. Long names are cut: this stands on the
 * map, and the panel beside it has the full one.
 */
const holder = (
  game: PlayerView,
  r: NonNullable<PlayerView["regionStandings"]>[number],
) => {
  if (!r.winner) return r.leaders.length > 1 ? "并列" : "无人";
  if (r.winner === game.me) return "你";
  // Bots differ only in the number at the end, so that part must stay.
  const name = (
    game.players.find((p) => p.id === r.winner)?.name ?? "对手"
  ).replace(/^人机\S*\s*(?=\d+$)/, "人机");
  return name.length > 5 ? name.slice(0, 4) + "…" : name;
};
/** At most this many places: one step of one player, not a history. */
const STEP_SITES = 4;
const FRESH_MS = 2600;
const CARD_MS = 1500;
/** The next step must not wipe out a number still on its way up. */
const freshen = (
  old: Fresh | undefined,
  deed: RivalDeed,
  at: number,
  brief: boolean,
): Fresh => {
  // Steps too quick to follow one by one are shown as their sum.
  const change = (was: Change | undefined, n: number) =>
    n ? { value: n + (brief ? (was?.value ?? 0) : 0), at } : was;
  return {
    score: change(old?.score, deed.score),
    markers: change(old?.markers, deed.markers),
    facility: deed.facility ? { id: deed.facility, at } : old?.facility,
  };
};
const still = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Follows the live table and tells what the others just did. It only looks:
 * nothing waits for it, so the computer players go on at their own pace.
 */
export function useRivalNews(
  game: PlayerView | null | undefined,
  on: boolean,
): RivalFeed {
  const queue = useRef<Array<{ actor: string; text: string; image?: string }>>(
    [],
  );
  const timer = useRef(0);
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = 0;
    queue.current = [];
    document.querySelector(".rival-scene")?.remove();
  }, []);
  useEffect(() => {
    document.addEventListener("visibilitychange", clear);
    document.addEventListener("pointerdown", clear, true);
    return () => {
      clear();
      document.removeEventListener("visibilitychange", clear);
      document.removeEventListener("pointerdown", clear, true);
    };
  }, [clear]);
  const play = () => {
    document.querySelector(".rival-scene")?.remove();
    timer.current = 0;
    if (reading() || covered.current || rivalMode() !== "watch") return clear();
    const item = queue.current.shift();
    if (!item) return;
    const scene = document.createElement("div");
    scene.className = "rival-scene";
    scene.setAttribute("aria-hidden", "true");
    if (item.image) {
      const img = new Image();
      img.src = assetUrl(item.image);
      img.alt = "";
      scene.append(img);
    }
    const content = document.createElement("span"),
      actor = document.createElement("b");
    actor.textContent = item.actor;
    content.append(actor, item.text);
    scene.append(content);
    document.body.append(scene);
    timer.current = window.setTimeout(play, 590);
  };
  const previous = useRef(game);
  const timers = useRef<Record<string, number>>({});
  const [feed, setFeed] = useState(NONE);
  const covered = useRef(false);
  const coverMap = useCallback((now: boolean) => {
    covered.current = now;
    if (now) clear();
    // What was lit is over: uncovering the map must not light it again.
    if (now)
      setFeed((old) =>
        old.sites.list.length ? { ...old, sites: NONE.sites } : old,
      );
  }, []);
  useEffect(() => {
    const before = previous.current;
    previous.current = game;
    if (!on || !game || !before) {
      clear();
      setFeed(NONE);
      return;
    }
    if (before === game) return;
    if (
      game.actions.length ||
      game.phase !== "actions" ||
      game.round !== before.round
    )
      clear();
    if (!isNextStep(before, game)) {
      clear();
      setFeed(NONE);
      return;
    }
    const news = rivalNews(before, game);
    if (game.round !== before.round) setFeed(NONE);
    if (!news.deeds.length && !news.sites.length) return;
    const key = game.revision;
    const quiet =
      still() ||
      document.hidden ||
      document.documentElement.classList.contains("still");
    const brief = rivalMode() === "fast";
    if (
      !brief &&
      !quiet &&
      !reading() &&
      !covered.current &&
      !game.actions.length &&
      game.phase === "actions" &&
      before.round === game.round &&
      rivalMode() === "watch"
    ) {
      const order = game.log
        .filter((e) => e.seq > (before.log.at(-1)?.seq ?? -1))
        .map((e) => e.actor);
      for (const deed of [...news.deeds].sort(
        (a, b) =>
          (order.indexOf(a.player) === -1
            ? Infinity
            : order.indexOf(a.player)) -
          (order.indexOf(b.player) === -1 ? Infinity : order.indexOf(b.player)),
      )) {
        const p = game.players.find((p) => p.id === deed.player),
          old = before.players.find((p) => p.id === deed.player);
        if (!p || !old || p.id === game.me) continue;
        const role = p.played?.[old.played?.length ?? 0]?.role;
        const image = deed.facility
          ? FACILITY_BY_ID[deed.facility]?.image
          : role
            ? ROLE_BY_ID[role]?.image
            : undefined;
        const delta = Object.entries(deed.goods).map(
          ([k, v]) =>
            RESOURCE_NAMES[k as keyof typeof RESOURCE_NAMES] +
            (v > 0 ? "+" : "") +
            v,
        );
        if (deed.score)
          delta.push("分数" + (deed.score > 0 ? "+" : "") + deed.score);
        const text = [...deed.words, ...delta].join(" · ");
        if (!text) continue;
        const list = queue.current;
        if (list.length >= 2) {
          const first = list.shift()!;
          list[0] = {
            actor: first.actor + " / " + list[0].actor,
            text: "连续行动 · 详见记录",
          };
        }
        list.push({ actor: p.name, text, image });
      }
      if (!timer.current) play();
    }
    const others = news.sites
      .filter((s) => s.by !== game.me)
      .map((s) => {
        const region = game.regionStandings?.find((r) =>
          r.sites.includes(s.id),
        );
        const prev = before.regionStandings?.find(
          (r) => r.region === region?.region,
        );
        return {
          ...s,
          region:
            region &&
            prev &&
            (prev.winner !== region.winner ||
              prev.leaders.join() !== region.leaders.join()) &&
            holder(before, prev) !== holder(game, region)
              ? `${shortRegion(game, region.region)} ${holder(before, prev)}→${holder(game, region)}`
              : undefined,
        };
      });
    const flash =
      others.length > 0 &&
      !brief &&
      !reading() &&
      !game.actions.length &&
      !covered.current &&
      !document.hidden &&
      before.phase === "actions" &&
      before.round === game.round;
    const update = latest(before, game, news);
    setFeed((old) => {
      const history = old.history.filter((h) => h.round === game.round);
      if (update) {
        const last = history[0];
        if (
          brief &&
          last &&
          last.actor === update.actor &&
          last.lap === update.lap
        ) {
          history[0] = {
            ...update,
            event: [
              ...new Set([last.event.split(" / ").at(-1), update.event]),
            ].join(" / "),
            impact: update.impact ?? last.impact,
            site: update.site ?? last.site,
          };
        } else history.unshift(update);
      }
      // Only the newest step: older places would read as one big change.
      const list = others
        .filter((s) => s.by === others.at(-1)!.by)
        .slice(-STEP_SITES);
      return {
        history: history.slice(0, 3),
        recent: history[0],
        stories: tellRivals(old.stories, before, news.deeds),
        fresh:
          quiet || brief || reading() || covered.current
            ? {}
            : {
                ...old.fresh,
                ...Object.fromEntries(
                  news.deeds.map((deed) => [
                    deed.player,
                    freshen(old.fresh[deed.player], deed, key, brief),
                  ]),
                ),
              },
        sites: flash
          ? { key, list }
          : brief || game.actions.length
            ? NONE.sites
            : old.sites,
        brief,
        coverMap: old.coverMap,
      };
    });
    const later = (name: string, clear: (old: RivalFeed) => RivalFeed) => {
      clearTimeout(timers.current[name]);
      timers.current[name] = window.setTimeout(() => setFeed(clear), FRESH_MS);
    };
    for (const { player } of quiet ? [] : news.deeds)
      later(player, (old) => {
        const { [player]: _, ...fresh } = old.fresh;
        return { ...old, fresh };
      });
    if (flash) later("map", (old) => ({ ...old, sites: NONE.sites }));
  }, [game, on]);
  useEffect(
    () => () => Object.values(timers.current).forEach((t) => clearTimeout(t)),
    [],
  );
  return useMemo(() => ({ ...feed, coverMap }), [feed, coverMap]);
}

/** A number on its way up beside the counter it changed. */
export function RivalFloat({ change }: { change?: Change }) {
  if (!change?.value) return null;
  const { value, at } = change;
  return (
    <em
      className={`rival-float ${value > 0 ? "is-gain" : "is-loss"}`}
      key={at}
      aria-hidden="true"
    >
      {value > 0 ? "+" : "−"}
      {Math.abs(value)}
    </em>
  );
}

/** The last things a rival did: the newest first, what led to it after. */
export function RivalDeedLine({ story }: { story?: RivalStory }) {
  if (!story)
    return (
      <span className="rival-deed">
        <small>还没有新动作</small>
      </span>
    );
  const [last, ...earlier] = story.entries.map((e) => e.text).reverse();
  return (
    <span className="rival-deed">
      <strong key={story.entries.length + last}>{last}</strong>
      {earlier.length > 0 && <small>{earlier.join(" · ")}</small>}
    </span>
  );
}

/** Two letters are enough beside the portrait they belong to. */
const SHORT_MARKS: Record<string, string> = {
  帮派影响力: "帮派",
  私人图纸: "图纸",
  收集标记: "收集",
};
/**
 * The counts an entrepreneur keeps, as the table shows them to everybody:
 * gang influence left, 声望, blueprints. Only the plain numbers; what needs a
 * sentence stays in the player's own window.
 */
export const rivalMarks = (
  player: PlayerView["players"][number],
  game: PlayerView,
) =>
  specialMarkers(player, game).flatMap(({ label, value }) => {
    const [count] = value.split(" · ");
    if (!/^(剩 )?\d+(\/\d+)?$/.test(count)) return [];
    const name = SHORT_MARKS[label] ?? (label.replace(/影响力$/, "") || label);
    return [count.startsWith("剩") ? name + count : `${name} ${count}`];
  });

/** Cards in hand, markers left, and what this entrepreneur counts. */
export function RivalStats({
  player,
  game,
}: {
  player: PlayerView["players"][number];
  game: PlayerView;
}) {
  const marks = rivalMarks(player, game);
  return (
    <span className={`rival-stats ${marks.length ? "has-marks" : ""}`}>
      <small className="rival-hand">手牌 {player.handCount}</small>
      <small className="rival-markers">标记 {player.availableMarkers}</small>
      {marks.map((m) => (
        <small key={m} className="rival-mark">
          {m}
        </small>
      ))}
    </span>
  );
}

/** The card just built, beside its builder for a moment. */
export function RivalBuild({ feed, id }: { feed: RivalFeed; id: string }) {
  const built = feed.fresh[id]?.facility;
  const image = built && FACILITY_BY_ID[built.id]?.image;
  // A later step of the same turn must not cut the picture short.
  const [shown, setShown] = useState<{ at: number; image: string } | null>(
    null,
  );
  useEffect(() => {
    if (!built || !image || feed.brief || rivalMode() !== "watch") {
      setShown(null);
      return;
    }
    setShown({ at: built.at, image });
    const timer = setTimeout(() => setShown(null), CARD_MS);
    return () => clearTimeout(timer);
  }, [built?.at]);
  if (!shown) return null;
  return (
    <img
      className="rival-build"
      key={shown.at}
      src={assetUrl(shown.image)}
      alt=""
      aria-hidden="true"
    />
  );
}

/**
 * Lights what a rival changed in their newest step. A move shows both its ends
 * in the mover's colour, dashed where it began; a region that now counts for
 * somebody else says so in words, since colour alone would not.
 */
export function RivalSites({
  game,
  sites,
  bounds,
}: {
  game: PlayerView;
  sites: RivalFeed["sites"];
  bounds: { x: number; w: number };
}) {
  const told = new Set<string>();
  return (
    <g className="rival-sites" aria-hidden="true" pointerEvents="none">
      {sites.list.map(({ id, by, change, region, end }) => {
        const { frame } = siteLayout(game, id);
        const left = end === "from" || (!end && change?.startsWith("−"));
        const middle = frame.x + frame.w / 2;
        const note = region && !told.has(region) ? region : "";
        if (note) told.add(note);
        // Kept on the map: the words are wider than the place they are about.
        const reach = 11 * note.length;
        const noteAt = Math.max(
          bounds.x + reach,
          Math.min(bounds.x + bounds.w - reach, middle),
        );
        const seat = game.players.find((p) => p.id === by)?.seat ?? 0;
        return (
          <g key={`${sites.key}:${id}`} data-end={end}>
            <rect
              strokeDasharray={left ? "10 6" : undefined}
              x={frame.x - 6}
              y={frame.y - 6}
              width={frame.w + 12}
              height={frame.h + 12}
              rx="7"
              style={{ stroke: PLAYER_COLORS[seat] } as CSSProperties}
            />
            <text
              x={middle}
              y={frame.y + 11}
              textAnchor="middle"
              fontSize="23"
              fontWeight="900"
              stroke="#231f19"
              strokeWidth="6"
              paintOrder="stroke"
              fill={left ? "#ffab91" : "#fff3b1"}
            >
              {end === "from" ? "起" : end === "to" ? "终" : (change ?? "城")}
            </text>
            {note && (
              <text
                className="rival-region"
                x={noteAt}
                y={frame.y + frame.h + 24}
                textAnchor="middle"
                fontSize="20"
                fontWeight="800"
                stroke="#231f19"
                strokeWidth="6"
                paintOrder="stroke"
                fill="#fff"
              >
                {note}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
