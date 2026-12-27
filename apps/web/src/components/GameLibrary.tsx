import { useState } from "react";
import { createPortal } from "react-dom";
import { entrepreneurPresentation } from "../entrepreneur.ts";
import { assetUrl, optionalAssetUrl } from "../resource-media.ts";
import { Modal } from "./Modal.tsx";
import { isFinished, progress, type OwnGame } from "./MyGames.tsx";

/** Set before a game is opened: go straight to its save slots. */
export const OPEN_SAVES = "nomad:open-saves";
/** Rows shown at once; more are a click away. */
const PAGE = 20;

const time = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
const mode = (game: OwnGame) =>
  [
    game.oripathy ? "感染者" : game.expansion ? "企业扩展" : "基础版",
    game.oripathy && game.expert ? "企业家" : "",
  ].filter(Boolean);

export function Face({ game }: { game: OwnGame }) {
  if (!game.entrepreneur)
    return (
      <span className="library-face" aria-hidden="true">
        ◇
      </span>
    );
  const art = entrepreneurPresentation({
    seat: 0,
    oripathy: { entrepreneur: game.entrepreneur },
  });
  return (
    <span className="library-face" title={art.name}>
      {art.silhouette ? (
        <svg
          viewBox="520 80 560 560"
          preserveAspectRatio="xMidYMin slice"
          aria-label={art.name}
        >
          <image href={assetUrl(art.avatar)} width="1200" height="1700" />
        </svg>
      ) : (
        <img
          src={optionalAssetUrl(art.avatar, art.fallback)}
          alt={art.name}
          loading="lazy"
          draggable={false}
        />
      )}
    </span>
  );
}

/** All games in one window: go on with one, load a save, or look back at one. */
export function GameLibrary({
  games,
  onOpen,
  onClose,
}: {
  games: OwnGame[];
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const finished = games.filter(isFinished);
  const open = games.filter((game) => !isFinished(game));
  // Whatever there is to see first; the player's own choice after that.
  const [over, setOver] = useState(!open.length);
  const [limit, setLimit] = useState(PAGE);
  const list = over ? finished : open;
  const openSaves = (id: string) => {
    sessionStorage.setItem(OPEN_SAVES, id);
    onOpen(id);
  };
  // Out of the permit it is opened from, whose buttons are drawn its own way.
  return createPortal(
    <Modal
      title="我的对局"
      className="dossier-window library-window"
      paged={false}
      onClose={onClose}
    >
      <div className="game-library">
        <div className="library-tabs" role="tablist" aria-label="对局分类">
          {[false, true].map((tab) => (
            <button
              key={String(tab)}
              type="button"
              role="tab"
              aria-selected={over === tab}
              onClick={() => {
                setOver(tab);
                setLimit(PAGE);
              }}
            >
              {tab ? "历史对局" : "没打完"}{" "}
              <b>{(tab ? finished : open).length}</b>
            </button>
          ))}
          <small>
            {import.meta.env.MODE === "android"
              ? "对局自动保存在本机"
              : "只列出这个浏览器坐过的席位"}
          </small>
        </div>
        {!list.length && (
          <p className="library-empty">
            {over ? "还没有打完的对局。" : "没有打到一半的对局。"}
          </p>
        )}
        <ul aria-label={over ? "历史对局" : "没打完的对局"}>
          {list.slice(0, limit).map((game) => (
            <li key={game.id}>
              <Face game={game} />
              <div className="library-facts">
                <strong>
                  {over ? time(game.updatedAt) : progress(game)}
                  {mode(game).map((name) => (
                    <em key={name}>{name}</em>
                  ))}
                </strong>
                {game.scores.length ? (
                  <ol aria-label="终局得分">
                    {game.scores.map((s, i) => (
                      <li key={i} data-mine={s.mine || undefined}>
                        {s.rank}. {s.name} <b>{s.total}</b>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <small>
                    {time(game.updatedAt)} ·{" "}
                    {game.seats.map((s) => s.name).join("、")}
                  </small>
                )}
                <small>房间 {game.id}</small>
              </div>
              <div className="library-actions">
                {game.saves > 0 && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => openSaves(game.id)}
                  >
                    存档 {game.saves}
                  </button>
                )}
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => onOpen(game.id)}
                >
                  {over ? "回看" : game.ended ? "打开" : "继续"}
                </button>
              </div>
            </li>
          ))}
        </ul>
        {list.length > limit && (
          <button
            type="button"
            className="subtle-button"
            onClick={() => setLimit((n) => n + PAGE)}
          >
            再显示一些（还有 {list.length - limit} 局）
          </button>
        )}
      </div>
    </Modal>,
    document.querySelector(".app-shell") ?? document.body,
  );
}
