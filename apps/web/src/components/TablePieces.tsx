import { cityModel } from "../seat-art.ts";
import { assetUrl } from "../resource-media.ts";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import { pieceAt } from "../../../../packages/rules/src/fan/pieces.ts";
import { SECURITY_PLAYER_ID } from "../../../../packages/rules/src/oripathy-data.ts";
import type {
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import primePiece from "../art/originium-prime.obj?piece";
import printedNotes from "../art/columbian-notes.svg?no-inline";
import scoreCounter from "../art/score-counter.svg?no-inline";
import scoreMark from "../art/score-mark.svg?no-inline";

type Point = readonly [number, number, number];
type Face = { vertices: Point[]; light: number };
// Shared solid geometry, projected isometrically. Only the seat material changes.
// X/Y form the table plane; Z is height. Footprints remain inside each map site.
function box(
  x: number,
  y: number,
  z: number,
  w: number,
  d: number,
  h: number,
): Face[] {
  return [
    {
      vertices: [
        [x, y, z + h],
        [x + w, y, z + h],
        [x + w, y + d, z + h],
        [x, y + d, z + h],
      ],
      light: 0.24,
    },
    {
      vertices: [
        [x, y + d, z],
        [x + w, y + d, z],
        [x + w, y + d, z + h],
        [x, y + d, z + h],
      ],
      light: -0.2,
    },
    {
      vertices: [
        [x + w, y, z],
        [x + w, y + d, z],
        [x + w, y + d, z + h],
        [x + w, y, z + h],
      ],
      light: -0.4,
    },
  ];
}
const markerFaces = [
  ...box(-6, -6, 0, 12, 12, 3),
  ...box(-5, -5, 3, 10, 10, 2),
  ...box(-4, -4, 5, 8, 8, 7),
  ...box(-5, -5, 12, 10, 10, 2),
];
function tint(hex: string, light: number) {
  return `rgb(${[1, 3, 5]
    .map((start) => {
      const n = parseInt(hex.slice(start, start + 2), 16);
      return Math.round(light > 0 ? n + (255 - n) * light : n * (1 + light));
    })
    .join(",")})`;
}
function points(vertices: Point[]) {
  return vertices
    .map(
      ([x, y, z]) =>
        `${((x - y) * 0.86).toFixed(2)},${((x + y) * 0.43 - z).toFixed(2)}`,
    )
    .join(" ");
}
/** Stonehoove security: ink-black body and a shield, unlike any seat colour. */
export const SECURITY_PIECE_COLOR = "#33383d";
const SHIELD =
  "M0 -18.6 L4.6 -16.7 V-13.3 C4.6 -10.8 2.5 -9.2 0 -8.2 C-2.5 -9.2 -4.6 -10.8 -4.6 -13.3 V-16.7 Z";
export type PieceVariant = "gang" | "security" | "special";
/** How a card pack draws its own kind of influence. */
export type PieceMark = { color: string; sign?: string; neutral?: boolean };
// Separate the two cool seat colours on small, overlapping map pieces.
const influenceColors: Partial<Record<number, string>> = {
  1: "#47bb60",
  2: "#3464df",
};
/** How an influence piece in a map slot looks: its seat colour, a gang,
 * security or a kind of a card pack. */
export function influenceLook(
  game: PlayerView,
  owner: string,
  slot: string,
): { seat: number; variant?: PieceVariant; mark?: PieceMark } {
  const { players } = game;
  const special = game.pieces?.[slot] && pieceAt(game, slot);
  if (special)
    return {
      seat: players.find((p) => p.id === special.by)?.seat ?? 0,
      variant: "special",
      mark: special.piece,
    };
  if (owner === SECURITY_PLAYER_ID) return { seat: -1, variant: "security" };
  return {
    seat: players.find((p) => p.id === owner)?.seat ?? 0,
    variant: players.some((p) => p.oripathy?.gangSlots.includes(slot))
      ? "gang"
      : undefined,
  };
}
export function TablePiece({
  kind,
  seat,
  x = 0,
  y = 0,
  ghost = false,
  variant,
  mark,
}: {
  kind: "city" | "influence";
  seat: number;
  x?: number;
  y?: number;
  ghost?: boolean;
  variant?: PieceVariant;
  mark?: PieceMark;
}) {
  const city = kind === "city";
  const security = variant === "security";
  const coolSeat = !city && !variant ? influenceColors[seat] : undefined;
  const color = mark
    ? mark.color
    : variant === "gang"
      ? "#9663b8"
      : security
        ? SECURITY_PIECE_COLOR
        : (coolSeat ?? PLAYER_COLORS[seat]);
  return (
    <g
      transform={`translate(${x} ${y})`}
      className={`table-piece piece-${kind} ${ghost ? "ghost-piece" : ""}`}
      pointerEvents="none"
      data-seat={security || mark?.neutral ? undefined : seat}
      data-variant={variant}
    >
      <ellipse
        cx="1"
        cy="3"
        rx={city ? 31 : 11}
        ry={city ? 14 : 6}
        fill="#111c1b"
        opacity=".4"
      />
      <g className="piece-model">
        {city && (
          <image
            href={cityModel(seat).src}
            style={cityModel(seat).style}
            x="-40"
            y="-48"
            width="80"
            height="55"
          />
        )}
        {(!city ? markerFaces : []).map((face, i) => (
          <polygon
            key={i}
            points={points(face.vertices)}
            fill={tint(color, face.light)}
            stroke={tint(color, -0.6)}
            strokeWidth=".7"
            strokeLinejoin="round"
          />
        ))}
        {!city && (
          <>
            {(variant === "gang" || (mark && !mark.neutral)) && (
              <path
                d="M-12 -3 L-12 -20 L-4 -24 L-4 -7 Z"
                fill={PLAYER_COLORS[seat]}
                stroke="#fce8b9"
                strokeWidth="1"
              />
            )}
            <path
              d="M-8.6 -14 L0 -18.3 L8.6 -14 L0 -9.7 Z"
              fill={tint(color, security ? 0.45 : 0.65)}
              stroke={security ? tint(color, 0.8) : "#fff3cd"}
              strokeWidth=".65"
            />
            <path
              d="M0 -9.7 V-2.5 M-8.6 -14 V-7 M8.6 -14 V-7"
              fill="none"
              stroke={tint(color, security ? 0.4 : 0.6)}
              strokeWidth=".8"
            />
            <path
              d="M-10.3 0 L0 5.2 L10.3 0"
              fill="none"
              stroke={security ? tint(color, 0.3) : "#d8bf84"}
              strokeWidth="1.2"
            />
          </>
        )}
        {security && !city ? (
          <path
            className="piece-symbol piece-shield"
            d={SHIELD}
            fill="#e8ecef"
            stroke="#0d1013"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
        ) : coolSeat ? (
          <g
            className="piece-symbol"
            fill="#fffdf0"
            stroke="#15232b"
            strokeWidth="1.2"
            strokeLinejoin="round"
          >
            {seat === 1 ? (
              <circle cy="-14" r="3.5" />
            ) : (
              <path d="M0 -18.5 4.6 -10.5 H-4.6 Z" />
            )}
          </g>
        ) : (
          <text
            x="0"
            y={city ? 1 : -10.5}
            className="piece-symbol"
            textAnchor="middle"
            fill="#fff8df"
            fontSize={city ? 12 : 9}
            fontWeight="800"
            stroke="#1a2425"
            strokeWidth="2"
            paintOrder="stroke"
          >
            {mark ? mark.sign : PLAYER_SYMBOLS[seat]}
          </text>
        )}
      </g>
    </g>
  );
}

const walletPieces: Partial<Record<Resource, string>> = {
  prime: primePiece,
  cash: printedNotes,
  score: scoreCounter,
};

/**
 * Where a pattern card prints its score badge (the hexagon in the top-left
 * corner), as fractions of the card: [left, top, right, bottom]. Oripathy
 * cards are scanned at a different scale from the base and expansion cards.
 */
const PATTERN_BADGE = {
  base: [0, 0.025, 0.138, 0.215],
  oripathy: [0, 0.035, 0.118, 0.21],
} as const;
const CARD_ASPECT = { base: 600 / 387, oripathy: 930 / 600 } as const;

/** A pattern card's own printed score badge, cut from the card art. */
export function PatternScoreBadge({
  image,
  width = 44,
}: {
  image: string;
  width?: number;
}) {
  const set = image.includes("/oripathy/") ? "oripathy" : "base";
  const [x0, y0, x1, y1] = PATTERN_BADGE[set];
  const w = x1 - x0,
    h = y1 - y0;
  return (
    <span
      className="pattern-score-badge"
      aria-hidden="true"
      style={{
        width,
        height: Math.round((width * h) / w / CARD_ASPECT[set]),
        backgroundImage: `url(${assetUrl(image)})`,
        backgroundSize: `${100 / w}% ${100 / h}%`,
        backgroundPosition: `${(x0 / (1 - w)) * 100}% ${(y0 / (1 - h)) * 100}%`,
      }}
    />
  );
}

export function ResourceToken({
  type,
  variant = "printed",
}: {
  type: Resource;
  variant?: "printed" | "piece";
}) {
  const piece =
    variant === "piece"
      ? walletPieces[type]
      : type === "score"
        ? scoreMark
        : undefined;
  return (
    <img
      className={`stock-token token-${type}${variant === "piece" && piece ? " wallet-piece" : ""}`}
      src={assetUrl(piece ?? `/assets/resource-${type}.webp`)}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

/** The gold score hexagon with its number inside, as the boards print it. */
export function ScoreHex({
  value,
  label = `${value} 分`,
}: {
  value: number;
  label?: string;
}) {
  return (
    <span className="score-hex" role="img" aria-label={label}>
      <span className="score-hex-rim">
        <span className="score-hex-face">{value}</span>
      </span>
    </span>
  );
}
