import { useRef, useState, useLayoutEffect, useEffect } from "react";
import { createPortal } from "react-dom";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { ROLE_BY_ID } from "../../../../packages/rules/src/data.ts";
import { assetUrl } from "../resource-media.ts";
import { roleActivationsForTransition } from "../role-skills.ts";
import { Modal } from "./Modal.tsx";
import "../role-zones.css";

const labels = { removed: "游戏盒", discard: "弃牌区" };
type Zone = keyof typeof labels;
const zones: Zone[] = ["removed", "discard"];
function Box() {
  return (
    <svg viewBox="0 0 100 94" className="return-box" aria-hidden="true">
      <path
        fill="#341f18"
        stroke="#b28951"
        d="M4 53L26 22L97 34L95 70L74 93L4 82Z"
      />
      <path fill="#922e1c" d="M4 63L74 74L96 48L96 62L74 87L4 76Z" />
      <path fill="#170e0b" d="M74 91V63L97 34L95 70Z" opacity=".56" />
      <text
        transform="translate(10,73) skewY(9)"
        fontFamily="Impact, sans-serif"
        fontSize="12"
        fill="#ffe8b9"
      >
        NOMAD CITY
      </text>
      <path fill="#f5d9a0" d="M10 48L72 56L90 34L89 42L73 64L9 54Z" />
      <g className="box-lid">
        <path
          fill="#321d13"
          stroke="#c7944b"
          d="M2 43L98 14L97 26L74 62L2 51Z"
        />
        <g transform="matrix(.45 .07 -.2667 .4667 26 1)">
          <rect width="160" height="90" fill="#321d13" />
          <image
            href={assetUrl("/assets/nomad-table-backdrop.webp")}
            width="160"
            height="90"
            preserveAspectRatio="xMidYMid slice"
          />
          <rect
            width="160"
            height="90"
            fill="none"
            stroke="#d9ac65"
            strokeWidth="2"
          />
        </g>
      </g>
    </svg>
  );
}

function own(v: PlayerView) {
  const seat = v.players.find((p) => p.id === v.me)!;
  return {
    discard: seat.discard,
    removed: [...(seat.boxedAtSetup ?? []), ...seat.removed],
  };
}
export function zoneChanges(before: PlayerView, next: PlayerView) {
  if (
    next.me !== before.me ||
    next.revision <= before.revision ||
    next.round < before.round
  )
    return [];

  const a = own(before),
    b = own(next);
  if (!a || !b) return [];
  return zones.flatMap((zone) =>
    b[zone]
      .filter((id) => !a[zone].includes(id) && ROLE_BY_ID[id])
      .map((id) => ({ zone, id })),
  );
}

function travel(
  root: HTMLElement,
  layer: HTMLElement,
  id: string,
  zone: Zone,
  hand: DOMRect | undefined,
  skill: boolean,
  batchTail: number,
  first: boolean,
) {
  const target = root.querySelector<HTMLElement>(
    '[data-zone="' + zone + '"] .zone-object',
  );
  if (!target?.offsetWidth) return;
  const dest = target.getBoundingClientRect();

  const x = hand?.width
    ? hand.left + hand.width / 2
    : skill
      ? innerWidth / 2 - Math.min(860, innerWidth * 0.95) * 0.35
      : innerWidth * 0.48;
  const y = hand?.height
    ? Math.min(innerHeight - 60, hand.top + 60)
    : innerHeight * (skill ? 0.27 : 0.53);
  const dx = dest.left + dest.width / 2 - x,
    dy = dest.top + dest.height / 2 - y;
  const src = assetUrl(ROLE_BY_ID[id].image);
  const width = Math.min(128, innerHeight * 0.22),
    height = (width * 17) / 12;
  const node = document.createElement("div");
  node.style.cssText =
    "position:absolute;left:" +
    (x - width / 2) +
    "px;top:" +
    (y - height / 2) +
    "px;width:" +
    width +
    "px;height:" +
    height +
    "px";
  const common = { fill: "both" as const, easing: "cubic-bezier(.32,0,.26,1)" };
  const jobs: Animation[] = [];
  if (zone === "discard") {
    node.style.background = 'url("' + src + '") center/cover';
    node.style.borderRadius = "5px";
    node.style.boxShadow = "0 6px 15px #0009,0 0 0 1px #f6d28d";
    jobs.push(
      node.animate(
        [
          { opacity: 0, transform: "scale(.8)" },
          { offset: 0.14, opacity: 1, transform: "translateY(-14px)" },
          {
            offset: 0.55,
            transform:
              "translate(" +
              dx * 0.49 +
              "px," +
              (dy * 0.5 - 64) +
              "px) rotate(-20deg) scale(.83)",
          },
          {
            offset: 0.94,
            opacity: 1,
            transform:
              "translate(" +
              dx +
              "px," +
              dy +
              "px) rotate(8deg) scale(" +
              dest.height / height +
              ")",
          },
          {
            opacity: 0,
            transform:
              "translate(" +
              dx +
              "px," +
              dy +
              "px) scale(" +
              dest.height / height +
              ")",
          },
        ],
        { ...common, duration: 590 },
      ),
    );
  } else {
    // Lift the selected face first, then peel it diagonally into a stream of embers.
    const cols = width < 100 ? 5 : 7;
    const rows = Math.round((cols * height) / width);
    const lift = Math.min(height * 0.42, Math.max(0, y - height * 0.55));
    const arc = Math.min(
      innerHeight * 0.19,
      Math.max(0, (y + dest.top) / 2 - 44),
    );
    node.className = "returning-role";
    jobs.push(
      node.animate(
        [
          { opacity: 0, transform: "translateY(10px) scale(.91)" },
          { opacity: 1, offset: 0.36 },
          { transform: `translateY(-${lift}px)`, opacity: 1 },
        ],
        { ...common, duration: 210 },
      ),
    );
    for (let i = 0; i < rows * cols; i++) {
      const col = i % cols,
        row = Math.floor(i / cols);
      const tile = document.createElement("i");
      const cx = (col + 0.5) / cols - 0.5,
        cy = (row + 0.5) / rows - 0.5;
      const color = ["#ffcf77", "#ffefbf", "#ed823d", "#ffc15b"][i % 4];
      const delay = 200 + (cx + cy + 1) * 94;
      tile.style.cssText = `position:absolute;left:${(col * 100) / cols}%;top:${(row * 100) / rows}%;
        width:calc(${100 / cols}% + .4px);height:calc(${100 / rows}% + .4px);
        background:url("${src}") ${(col * 100) / (cols - 1)}% ${(row * 100) / (rows - 1)}% / ${cols * 100}% ${rows * 100}%;
        --ember:${color};--ignite:${delay}ms`;
      node.append(tile);
      const u = dx - cx * width,
        v = dy + lift - cy * height;
      const scatter = Math.sin(i * 71);
      const duration = 570 + 42 * scatter;
      const point = (t: number, size: number) => {
        const wave = 4 * t * (1 - t);
        const x = u * t + wave * Math.cos(i * 13) * width * 0.46;
        const y = v * t - wave * arc * (1 + scatter * 0.28);
        return `translate(${x}px,${y}px) rotate(${t * (315 + scatter * 135)}deg) scale(${size})`;
      };
      jobs.push(
        tile.animate(
          [
            { transform: point(0, 1) },
            { offset: 0.18, transform: point(0.075, 0.76) },
            { offset: 0.45, transform: point(0.34, 0.35) },
            { offset: 0.72, transform: point(0.74, 0.21), opacity: 1 },
            { transform: point(1, 0.08), opacity: 0 },
          ],
          { duration, delay, easing: "linear", fill: "forwards" },
        ),
      );
    }
  }
  layer.append(node);
  const landing = target.animate(
    [
      { transform: "none" },
      { transform: "translateY(4px) scale(1.07)", filter: "brightness(1.6)" },
      { transform: "none" },
    ],
    { duration: 260, delay: zone === "removed" ? 900 + batchTail : 515 },
  );
  const lid = (first ? target : null)
    ?.querySelector(".box-lid")
    ?.animate(
      [
        { transform: "none" },
        { offset: 0.24, transform: "translate(-2px,-17px) rotate(-7deg)" },
        { offset: 0.78, transform: "translate(-1px,-14px) rotate(-5deg)" },
        { offset: 0.93, transform: "translateY(2px)" },
        { transform: "none" },
      ],
      { duration: 860 + batchTail, delay: 255 },
    );
  Promise.allSettled(jobs.map((a) => a.finished)).then(() => node.remove());
  return () => {
    jobs.forEach((a) => a.cancel());
    landing.cancel();
    lid?.cancel();
    node.remove();
  };
}

export function RoleZones({
  game,
  quiet,
  phone,
  selection,
  onDetail,
}: {
  game: PlayerView;
  quiet: boolean;
  phone: boolean;
  selection: string;
  onDetail: (d: { title: string; image: string; text: string }) => void;
}) {
  const me = own(game);
  const [open, setOpen] = useState<Zone | null>(null);
  const root = useRef<HTMLDivElement>(null),
    layer = useRef<HTMLDivElement>(null),
    previous = useRef(game);
  const pending = useRef(new Set<() => void>());
  const origins = useRef(new Map<string, DOMRect>());
  const skillUntil = useRef(0);
  useLayoutEffect(() => {
    const el = root.current!,
      nav = el.parentElement!,
      table = nav.parentElement!;
    const fit = () => {
      const prompt = table
        .querySelector(".entrepreneur-station .map-prompt")
        ?.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const space =
        (prompt?.height
          ? prompt.top
          : table.getBoundingClientRect().bottom - (phone ? 48 : 100)) -
        rect.top;
      el.dataset.size =
        space < (phone ? 76 : 2 * Math.min(51, nav.offsetWidth * 0.32) + 9) ||
        nav.offsetWidth < (phone ? 88 : 110)
          ? "mini"
          : phone ||
              space < 2 * nav.offsetWidth * 0.43 + 10 ||
              nav.offsetWidth < 141
            ? "small"
            : "full";
    };
    const obs = new ResizeObserver(fit);
    obs.observe(nav);
    const prompt = table.querySelector(".entrepreneur-station .map-prompt");
    if (prompt) obs.observe(prompt);
    obs.observe(table);
    fit();
    return () => obs.disconnect();
  }, [phone, game.oripathy?.expert]);
  useEffect(() => {
    const clear = () => {
      for (const fn of pending.current) fn();
      pending.current.clear();
      skillUntil.current = 0;
      layer.current?.hidePopover?.();
    };
    document.addEventListener("visibilitychange", clear);
    return () => {
      document.removeEventListener("visibilitychange", clear);
      clear();
    };
  }, []);
  useLayoutEffect(() => {
    const last = origins.current;
    if (game !== previous.current) origins.current = new Map();
    root.current
      ?.closest(".table-area")
      ?.querySelectorAll<HTMLElement>("[data-hand-role]")
      .forEach((el) => {
        if (el.classList.contains("is-picked"))
          origins.current.set(el.dataset.handRole!, el.getBoundingClientRect());
      });
    const before = previous.current;
    previous.current = game;
    if (
      quiet ||
      document.hidden ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    if (before === game) return;
    const now = performance.now();
    if (
      roleActivationsForTransition(before, game).some(
        (a) => a.actor === game.me,
      )
    )
      skillUntil.current = now + 1430;
    const wait = Math.max(0, skillUntil.current - now);
    const changes = zoneChanges(before, game);
    const removed = changes.filter((c) => c.zone === "removed").length;
    const stagger = 155;
    changes.forEach(({ id, zone }, index) => {
      const tail = zone === "removed" ? (removed - index - 1) * stagger : 0;
      let stop: (() => void) | undefined;
      const start = setTimeout(
        () => {
          if (
            !root.current ||
            !layer.current ||
            !own(previous.current)[zone].includes(id)
          )
            return;
          layer.current.showPopover?.();
          stop = travel(
            root.current,
            layer.current,
            id,
            zone,
            last.get(id),
            wait > 0,
            tail,
            index === 0,
          );
        },
        wait + index * stagger,
      );
      const end = setTimeout(
        () => {
          stop?.();
          pending.current.delete(cancel);
          if (!pending.current.size) layer.current?.hidePopover?.();
        },
        wait + index * stagger + tail + 1200,
      );
      const cancel = () => {
        clearTimeout(start);
        clearTimeout(end);
        stop?.();
      };
      pending.current.add(cancel);
    });
  }, [game, quiet, selection]);
  return (
    <div className="role-zones" ref={root}>
      {zones.map((zone) => (
        <button
          key={zone}
          data-zone={zone}
          aria-label={labels[zone] + " · " + me[zone].length + " 张"}
          onClick={() => setOpen(zone)}
        >
          <span className="zone-object">
            {zone === "removed" ? (
              <Box />
            ) : me.discard.length ? (
              me.discard
                .slice(-3)
                .map((id, i) => (
                  <img
                    key={id + i}
                    alt=""
                    src={assetUrl(ROLE_BY_ID[id].image)}
                  />
                ))
            ) : (
              <i />
            )}
          </span>
          <span className="zone-description">
            {labels[zone]}
            <b>{me[zone].length.toString().padStart(2, "0")}</b>
            <small>{zone === "removed" ? "已移出本局" : "可回收"}</small>
          </span>
        </button>
      ))}
      {createPortal(
        <div
          className="role-travel"
          ref={layer}
          popover="manual"
          aria-hidden="true"
        />,
        document.body,
      )}
      {open &&
        createPortal(
          <Modal
            className={`zone-dialog zone-count-${Math.min(4, me[open].length)}`}
            title={labels[open] + " · " + me[open].length + " 张"}
            onClose={() => setOpen(null)}
          >
            <div className="zone-caption">
              <span>{open === "removed" ? "已移出本局" : "待回收"}</span>
              <span>{open === "removed" ? "GAME BOX" : "DISCARD"}</span>
            </div>
            <div className="zone-library">
              {me[open].length === 0 ? (
                <span className="zone-empty">暂无角色牌</span>
              ) : (
                me[open].map((id) => {
                  const role = ROLE_BY_ID[id];
                  return (
                    <button
                      key={id}
                      onClick={() =>
                        onDetail({
                          title: role.name,
                          image: role.image,
                          text:
                            "策略：" + role.strategy + "\n计谋：" + role.tactic,
                        })
                      }
                    >
                      <img src={assetUrl(role.image)} alt="" />
                      {role.name}
                    </button>
                  );
                })
              )}
            </div>
          </Modal>,
          root.current?.closest(".playing-table") ?? document.body,
        )}
    </div>
  );
}
