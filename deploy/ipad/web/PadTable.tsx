import {
  useEffect,
  useState,
  useSyncExternalStore,
  type Ref,
  type ComponentType,
} from "react";
import {
  FACILITY_BY_ID,
  RESOURCE_NAMES,
} from "../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Resource,
} from "../../../packages/rules/src/types.ts";
import { uniqueConflict } from "../../../packages/rules/src/unique.ts";

// The window can change shape without the device rotating (Split View and Stage Manager).
const wide = matchMedia(
  "(min-width: 1024px) and (min-height: 690px) and (orientation: landscape)",
);
function listen(refresh: () => void) {
  wide.addEventListener("change", refresh);
  return () => wide.removeEventListener("change", refresh);
}
export const usePadWidth = () =>
  useSyncExternalStore(listen, () => wide.matches);

type EventRow = {
  seq: number;
  text: string;
  round: number;
  actor: string | null;
};
type RailProps = {
  controls: Ref<HTMLDivElement>;
  prompt: Ref<HTMLDivElement>;
  round: number;
  phase: string;
  players: { id: string; name: string }[];
  entries: EventRow[];
  onLog: () => void;
};

// Read the same player-specific log as the journal. No extra queries or hidden state.
export function PadRail({
  controls,
  prompt,
  entries,
  players,
  onLog,
  round,
  phase,
}: RailProps) {
  return (
    <aside className="ipad-tools" aria-label="回合与行动">
      <div className="ipad-progress">
        <span>第 {round} 回合</span>
        <strong>{phase}</strong>
      </div>
      <div className="ipad-dock" ref={controls} />
      <div className="ipad-prompt" ref={prompt} />
      {entries.length > 0 && (
        <button
          type="button"
          className="ipad-events"
          onClick={onLog}
          aria-label="打开最近的拓荒日志"
        >
          <span className="ipad-subtitle">
            最近行动 <span aria-hidden="true">↗︎</span>
          </span>
          {entries
            .slice(-4)
            .reverse()
            .map((row) => (
              <span className="ipad-event" key={row.seq}>
                <b>
                  {players.find((p) => p.id === row.actor)?.name ||
                    "第 " + row.round + " 回合"}
                </b>
                <span>{row.text}</span>
              </span>
            ))}
        </button>
      )}
    </aside>
  );
}

type Offer = {
  instance: string;
  name: string;
  image: string;
  points: number;
  cashCost: number;
};
export function PadMarket({
  offers,
  show,
  all,
}: {
  offers: Offer[];
  show: (instance: string) => void;
  all: () => void;
}) {
  if (!offers.length) return null;
  return (
    <section className="ipad-supply" aria-label="待建设施">
      <button className="ipad-subtitle" type="button" onClick={all}>
        待建设施 <span>全部 {offers.length} 张 ↗︎</span>
      </button>
      <div className="ipad-offers">
        {offers.map((offer) => (
          <button
            type="button"
            key={offer.instance}
            aria-label={`查看待建设施${offer.name}，卡面 ${offer.cashCost} 金券，${offer.points} 分`}
            onClick={() => show(offer.instance)}
          >
            <img src={offer.image} alt="" />
            <span>{offer.name}</span>
            <b>
              {offer.cashCost} 券
              {offer.points !== 0 && (
                <em>
                  {offer.points > 0 ? "+" : ""}
                  {offer.points}分
                </em>
              )}
            </b>
          </button>
        ))}
      </div>
    </section>
  );
}

// Compare printed prices only. Special abilities and placement restrictions
// are applied by the original build action, never inferred from the wallet.
export function PadFacility({
  game,
  instance,
  show,
  lines,
  Token,
}: {
  game: PlayerView;
  instance: string;
  show: (instance: string) => void;
  lines: string[];
  Token: ComponentType<{ type: Resource }>;
}) {
  const card = FACILITY_BY_ID[instance.split("@")[0]];
  const me = game.players.find((player) => player.id === game.me);
  const blocked = me && uniqueConflict(me.built, card.id);
  const offers = game.market;
  const index = offers.indexOf(instance);
  const row = (resource: Resource, price: number) => {
    const owned = me?.wallet[resource];
    const shortage = owned == null ? null : Math.max(price - owned, 0);
    return (
      <tr key={resource}>
        <th scope="row">
          <Token type={resource} />
          {RESOURCE_NAMES[resource]}
        </th>
        <td>{price}</td>
        {owned != null && (
          <>
            <td>{owned}</td>
            <td className={shortage ? "ipad-missing" : "ipad-enough"}>
              {shortage ? "缺 " + shortage : "足够"}
            </td>
          </>
        )}
      </tr>
    );
  };
  const resources = (Object.keys(card.cost) as Resource[]).filter(
    (key) => card.cost[key],
  );
  return (
    <section className="ipad-facility" aria-label="设施造价对照">
      {index < 0 ? (
        <strong>已移出供应区</strong>
      ) : (
        offers.length > 1 && (
          <nav aria-label="浏览待建设施">
            <button
              type="button"
              onClick={() =>
                show(offers[(index + offers.length - 1) % offers.length])
              }
            >
              ‹ 上一张
            </button>
            <span aria-live="polite">
              待建 {index + 1} / {offers.length}
            </span>
            <button
              type="button"
              onClick={() => show(offers[(index + 1) % offers.length])}
            >
              下一张 ›
            </button>
          </nav>
        )
      )}
      <h3>
        设施效果 <span>{card.points} 分</span>
      </h3>
      {lines.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {blocked && (
        <strong className="ipad-missing">你的城市已建有这座唯一设施</strong>
      )}
      <h3>卡面造价</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">资源支付</th>
            <th scope="col">需要</th>
            {me && (
              <>
                <th scope="col">持有</th>
                <th scope="col">对照</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {resources.length ? (
            resources.map((r) => row(r, card.cost[r]!))
          ) : (
            <tr>
              <td colSpan={me ? 4 : 2}>无需资源</td>
            </tr>
          )}
        </tbody>
        <tbody className="ipad-cash">
          <tr>
            <th colSpan={me ? 4 : 2}>或用金券支付</th>
          </tr>
          {row("cash", card.cashCost)}
        </tbody>
      </table>
      <small>按卡面与库存比较，实际费用以建设时为准。</small>
    </section>
  );
}

// Both the settings window and table use the same player and saved preferences.
type PadAudio = typeof import("../../../apps/web/src/audio.ts").gameAudio;
export function PadMusic({ audio }: { audio: PadAudio }) {
  const prefs = useSyncExternalStore(audio.subscribe, audio.snapshot);
  const playback = useSyncExternalStore(audio.subscribe, audio.musicSnapshot);
  const [tracks, setTracks] = useState(audio.musicTracks());
  useEffect(() => {
    let mounted = true;
    void audio.loadMusic().then(() => {
      if (mounted) setTracks(audio.musicTracks());
    });
    return () => {
      mounted = false;
    };
  }, [audio]);
  const track = tracks.find((t) => t.id === prefs.track) ?? tracks[0];
  if (!track) return null;
  const playing = prefs.music && playback === "playing";
  return (
    <nav className="ipad-music" aria-label="棋桌音乐">
      {track.cover && <img src={track.cover} alt="" />}
      <span>
        <small>
          {prefs.muted
            ? "已静音"
            : playing
              ? "正在播放"
              : playback === "error"
                ? "播放受阻"
                : "背景音乐"}
        </small>
        <b title={track.title}>{track.title}</b>
      </span>
      <button
        type="button"
        disabled={prefs.muted}
        aria-label={playing ? "暂停棋桌音乐" : "播放棋桌音乐"}
        onClick={() => {
          if (!playing && prefs.music) {
            void audio.retryMusic();
            return;
          }
          void audio.unlock();
          audio.update({ music: !playing });
        }}
      >
        {playing ? "Ⅱ" : "▶︎"}
      </button>
      <button
        type="button"
        disabled={prefs.muted}
        aria-label="棋桌下一首"
        onClick={() => {
          void audio.unlock();
          audio.stepMusic(1);
        }}
      >
        ▶︎Ⅰ
      </button>
    </nav>
  );
}
