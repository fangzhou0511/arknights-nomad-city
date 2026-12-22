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
        <g transform="matrix(.83 .13 -.46 .54 26 1)">
          <rect
            width="86"
            height="79"
            rx="3"
            fill="#e59b3e"
            stroke="#ffc566"
            strokeWidth="2"
          />
          <circle cx="56" cy="30" r="20" fill="#b93219" />
          <path fill="#a75626" d="M0 40L14 28L24 45L50 51L86 20V79H0Z" />
          <path
            fill="#321e14"
            d="M0 63L18 59L8 44H18V31H25V17H28V37H32V9H37V26H45V19H49V32H56V22H60V39H73V32H79V48L67 60L85 56V79H0Z"
          />
          <path
            stroke="#fbbd54"
            strokeWidth="2"
            d="M18 51H68M25 55H55M32 43H36M39 43H43M46 43H50"
          />
          <rect
            x="3"
            y="3"
            width="80"
            height="73"
            fill="none"
            stroke="#efc378"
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
    for (let i = 0; i < 70; i++) {
      const col = i % 7,
        row = Math.floor(i / 7),
        tile = document.createElement("i");
      tile.style.cssText =
        "position:absolute;width:14.45%;height:10.2%;left:" +
        (col * 100) / 7 +
        "%;top:" +
        row * 10 +
        "%;background:url('" +
        src +
        "') " +
        (col * 100) / 6 +
        "% " +
        (row * 100) / 9 +
        "%/700% 1000%";
      node.append(tile);
      const u = dx + ((3 - col) * width) / 7,
        v = dy + ((4.5 - row) * height) / 10;
      jobs.push(
        tile.animate(
          [
            { opacity: 0 },
            { opacity: 1, offset: 0.12 },
            { offset: 0.28, transform: "none", filter: "none" },
            {
              offset: 0.62,
              transform:
                "translate(" +
                (u * 0.42 + Math.sin(i * 55) * 76) +
                "px," +
                (v * 0.42 - 74 + Math.cos(i * 32) * 88) +
                "px) scale(.34) rotate(145deg)",
              filter:
                "brightness(0) invert(91%) sepia(20%) saturate(900%) hue-rotate(115deg)",
              backgroundColor: "#7fece1",
              boxShadow: "0 0 15px #83fff5",
              opacity: 1,
            },
            {
              transform: "translate(" + u + "px," + v + "px) scale(.1)",
              opacity: 0,
            },
          ],
          { ...common, duration: 660 + row * 13 + col * 8 },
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
    { duration: 260, delay: zone === "removed" ? 650 : 515 },
  );
  const lid = target
    .querySelector(".box-lid")
    ?.animate(
      [
        { transform: "none" },
        { transform: "translateY(-8px)" },
        { transform: "none" },
      ],
      { duration: 570, delay: 320 },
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
  onDetail,
}: {
  game: PlayerView;
  quiet: boolean;
  phone: boolean;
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
    origins.current = new Map();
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
    const now = performance.now();
    if (
      roleActivationsForTransition(before, game).some(
        (a) => a.actor === game.me,
      )
    )
      skillUntil.current = now + 1430;
    const wait = Math.max(0, skillUntil.current - now);
    zoneChanges(before, game).forEach(({ id, zone }, index) => {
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
          );
        },
        wait + index * 105,
      );
      const end = setTimeout(
        () => {
          pending.current.delete(cancel);
          if (!pending.current.size) layer.current?.hidePopover?.();
        },
        wait + index * 105 + 960,
      );
      const cancel = () => {
        clearTimeout(start);
        clearTimeout(end);
        stop?.();
      };
      pending.current.add(cancel);
    });
  }, [game, quiet]);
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
            title={labels[open] + " · " + me[open].length + " 张"}
            onClose={() => setOpen(null)}
          >
            <div className="zone-library">
              {me[open].length === 0
                ? "暂无角色牌"
                : me[open].map((id) => {
                    const role = ROLE_BY_ID[id];
                    return (
                      <button
                        key={id}
                        onClick={() =>
                          onDetail({
                            title: role.name,
                            image: role.image,
                            text:
                              "策略：" +
                              role.strategy +
                              "\n计谋：" +
                              role.tactic,
                          })
                        }
                      >
                        <img src={assetUrl(role.image)} alt="" />
                        {role.name}
                      </button>
                    );
                  })}
            </div>
          </Modal>,
          document.body,
        )}
    </div>
  );
}
