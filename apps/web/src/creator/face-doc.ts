/** Changes to a laid-out text, by line and letter. */
import {
  alike,
  type Atom,
  type FaceLine,
  type FaceText,
  type Look,
} from "../../../../packages/shared/face-text.ts";

export type Spot = [line: number, at: number];
export type Range = [from: Spot, to: Spot];
const before = (a: Spot, b: Spot) =>
  a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
export const ordered = ([a, b]: Range): Range =>
  before(b, a) ? [b, a] : [a, b];
export const empty = ([a, b]: Range) => a[0] === b[0] && a[1] === b[1];
export const whole = ({ lines }: FaceText): Range => [
  [0, 0],
  [lines.length - 1, lines.at(-1)!.atoms.length],
];
/** Keeps a place inside a text that has changed. */
export const inside = ({ lines }: FaceText, [line, at]: Spot): Spot => {
  const n = Math.max(0, Math.min(line, lines.length - 1));
  return [n, Math.max(0, Math.min(at, lines[n].atoms.length))];
};
export const lengthOf = ({ lines }: FaceText) =>
  lines.reduce(
    (n, { atoms }) =>
      n + atoms.reduce((m, v) => m + ("sign" in v ? v.sign.length + 2 : 1), 0),
    lines.length - 1,
  );

/** What the letters between two places look like, one after the other. */
export function atomsIn({ lines }: FaceText, [a, b]: Range): Atom[] {
  return lines.flatMap(({ atoms }, i) =>
    i < a[0] || i > b[0]
      ? []
      : atoms.slice(i === a[0] ? a[1] : 0, i === b[0] ? b[1] : undefined),
  );
}
/** The look typing goes on with: that of the letter before. */
export function lookAt({ lines }: FaceText, [line, at]: Spot): Look {
  const { atoms } = lines[line];
  return (atoms[at - 1] ?? atoms[at])?.look ?? {};
}
export function restyle(
  doc: FaceText,
  [a, b]: Range,
  change: (look: Look) => Look,
): FaceText {
  return {
    ...doc,
    lines: doc.lines.map((line, i) =>
      i < a[0] || i > b[0]
        ? line
        : {
            ...line,
            atoms: line.atoms.map((v, n) =>
              (i === a[0] && n < a[1]) || (i === b[0] && n >= b[1])
                ? v
                : { ...v, look: tidy(change(v.look)) },
            ),
          },
    ),
  };
}
/** Leaves out what is the usual anyway. */
export function tidy(look: Look): Look {
  const out = Object.fromEntries(
    Object.entries(look).filter(([, v]) => v !== undefined),
  ) as Look;
  if (out.size === 100) delete out.size;
  return out;
}
export function setLines(
  doc: FaceText,
  [a, b]: Range,
  change: Partial<FaceLine>,
): FaceText {
  return {
    ...doc,
    lines: doc.lines.map((line, i) =>
      i < a[0] || i > b[0] ? line : { ...line, ...change },
    ),
  };
}
/** Puts lines in the place of a range and answers where they end. */
export function replace(
  doc: FaceText,
  [a, b]: Range,
  put: FaceLine[],
): [FaceText, Spot] {
  const first = doc.lines[a[0]];
  const head = first.atoms.slice(0, a[1]);
  const tail = doc.lines[b[0]].atoms.slice(b[1]);
  const [start, ...rest] = put.length ? put : [{ atoms: [] }];
  const lines: FaceLine[] = [
    {
      ...first,
      // A line of its own keeps its own place where there was nothing yet.
      ...(head.length ? {} : { ...only(start) }),
      atoms: [...head, ...start.atoms],
    },
    ...rest,
  ];
  const last = lines.length - 1;
  const at = lines[last].atoms.length;
  lines[last] = { ...lines[last], atoms: [...lines[last].atoms, ...tail] };
  return [
    {
      ...doc,
      lines: [
        ...doc.lines.slice(0, a[0]),
        ...lines,
        ...doc.lines.slice(b[0] + 1),
      ],
    },
    [a[0] + last, at],
  ];
}
const only = ({ align, box }: FaceLine) => ({
  ...(align ? { align } : {}),
  ...(box ? { box } : {}),
});
/** A new line like the one it comes from; on an empty framed one it ends the frame. */
export function breakLine(doc: FaceText, range: Range): [FaceText, Spot] {
  const [[line]] = range;
  const from = doc.lines[line];
  if (empty(range) && !from.atoms.length && from.box)
    return [setLines(doc, range, { box: undefined }), range[0]];
  return replace(doc, range, [{ atoms: [] }, { ...only(from), atoms: [] }]);
}
/** What all of them agree on, `null` where they differ. */
export function common<K extends keyof Look>(looks: Look[], key: K) {
  const [first] = looks;
  return looks.every((v) => v[key] === first?.[key]) ? first?.[key] : null;
}
/** Neighbours that look the same, together. */
export function chunks(atoms: Atom[]) {
  const out: { look: Look; atoms: Atom[] }[] = [];
  for (const atom of atoms) {
    const last = out.at(-1);
    if (last && alike(last.look, atom.look)) last.atoms.push(atom);
    else out.push({ look: atom.look, atoms: [atom] });
  }
  return out;
}
