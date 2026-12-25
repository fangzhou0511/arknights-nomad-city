/** The official cards a pack may put its own version in the place of. */
import {
  BASE_ROLES,
  ENTERPRISE_IMAGES,
  ENTERPRISE_NAMES,
  ENTERPRISES,
  FACILITIES,
  OPERATIVES,
  PATTERNS,
} from "../data.ts";
import { isFanId } from "../fan/index.ts";
import {
  ENTREPRENEURS,
  oripathyArt,
  ORIPATHY_OPERATIVES,
} from "../oripathy-data.ts";
import type { ModuleDef } from "./compile.ts";

export type Replaceable = {
  id: string;
  name: string;
  image: string;
  /** What has to be on for the official card to be in the game. */
  needs: "expansion" | "oripathy" | "expert" | null;
  /** Effects tied to the official card itself, which cannot be kept. */
  fixed?: string[];
};
/** Tactics that stay in play and are looked up by the official card's id. */
const TIED_TACTICS = [
  "passenger",
  "dorothy",
  "mudrock",
  "closure",
  "o-lin",
  "o-ceobe",
  "o-swire",
  "o-gavial",
  "o-jessica",
  "o-muelsyse",
];
/** Facilities whose printed rule is not an entry effect. */
const TIED_FACILITIES = ["industrial", "o-settlement"];

const from = (v: {
  oripathy?: boolean;
  expansion?: boolean;
}): Replaceable["needs"] =>
  v.oripathy ? "oripathy" : v.expansion ? "expansion" : null;
/** A scenario changes the table, so it takes no card's place. */
export type CardKind = Exclude<ModuleDef["kind"], "scenario">;
let found: Record<CardKind, Replaceable[]> | undefined;
export function originals(): Record<CardKind, Replaceable[]> {
  return (found ??= {
    role: [
      ...BASE_ROLES.map((r) => ({ ...r, needs: from(r) })),
      ...[...OPERATIVES, ...ORIPATHY_OPERATIVES].map((r) => ({
        ...r,
        needs: from({ ...r, expansion: true }),
      })),
    ]
      .filter((r) => !isFanId(r.id))
      .map(({ id, name, image, needs }) => ({
        id,
        name,
        image,
        needs,
        ...(TIED_TACTICS.includes(id) ? { fixed: ["tactic"] } : {}),
      })),
    facility: FACILITIES.filter(
      (f) =>
        !isFanId(f.id) &&
        f.id !== "core" &&
        !f.id.startsWith("extension-") &&
        !f.id.startsWith("o-urban-"),
    ).map((f) => ({
      id: f.id,
      name: f.name,
      image: f.image,
      needs: from(f),
      ...(TIED_FACILITIES.includes(f.id) ? { fixed: ["entry"] } : {}),
    })),
    pattern: PATTERNS.filter((p) => !isFanId(p.id)).map((p) => ({
      id: p.id,
      name: p.name,
      image: p.image,
      needs: from(p),
    })),
    company: [...ENTERPRISES, "stonehoove", "maylander"].map((id) => ({
      id,
      name: ENTERPRISE_NAMES[id],
      image: ENTERPRISE_IMAGES[id],
      needs: ["stonehoove", "maylander"].includes(id)
        ? "oripathy"
        : "expansion",
      // The lab board turns with this one company.
      ...(id === "rhine" ? { fixed: ["1", "2", "3", "4", "5"] } : {}),
      ...(id === "stonehoove" ? { fixed: ["2"] } : {}),
    })),
    entrepreneur: ENTREPRENEURS.map((e) => ({
      id: e.id,
      name: e.name,
      image: oripathyArt(e.face),
      needs: "expert",
    })),
  });
}
export const replaceable = (kind: string, id: string) =>
  Object.hasOwn(originals(), kind)
    ? originals()[kind as CardKind].find((v) => v.id === id)
    : undefined;
