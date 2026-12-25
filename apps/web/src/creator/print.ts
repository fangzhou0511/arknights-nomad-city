/** Cards on sheets of A4, as a PDF file to print and cut. */
import type { FaceKind } from "./face/draw.ts";

export type Printed = {
  kind: FaceKind;
  copies: number;
  width: number;
  height: number;
  jpeg: Uint8Array;
};
/** Millimetres: a common card is 63 wide, and all others go with it. */
const MM: Record<FaceKind, [w: number, h: number]> = {
  role: [63, 89.25],
  facility: [63, 89.25],
  expert: [63, 89.25],
  dilemma: [63, 89.25],
  award: [63, 89.25],
  pattern: [89.25, 57.6],
  event: [89.25, 63],
  company: [63, 179.3],
};
const [WIDE, HIGH, EDGE, GAP] = [210, 297, 8, 2];
type Place = { face: number; x: number; y: number; w: number; h: number };

/** Rows of cards, the tallest first, on as few sheets as that takes. */
export function layOut(faces: { kind: FaceKind; copies: number }[]): Place[][] {
  const all = faces
    .flatMap(({ kind, copies }, face) => {
      const [w, h] = MM[kind];
      return Array.from({ length: Math.max(1, copies) }, () => ({
        face,
        w,
        h,
      }));
    })
    .sort((a, b) => b.h - a.h);
  type Row = { y: number; h: number; x: number };
  const pages: { rows: Row[]; places: Place[] }[] = [];
  for (const card of all) {
    const fits = (r: Row) =>
      r.h === card.h && r.x + card.w <= WIDE - EDGE + 0.01;
    let page = pages.find(({ rows }) => {
      const last = rows.at(-1)!;
      return (
        rows.some(fits) || last.y + last.h + GAP + card.h <= HIGH - EDGE + 0.01
      );
    });
    if (!page) pages.push((page = { rows: [], places: [] }));
    let row = page.rows.find(fits);
    if (!row) {
      const last = page.rows.at(-1);
      const y = last ? last.y + last.h + GAP : EDGE;
      page.rows.push((row = { y, h: card.h, x: EDGE }));
    }
    page.places.push({ ...card, x: row.x, y: row.y });
    row.x += card.w + GAP;
  }
  return pages.map((p) => p.places);
}

/** Millimetres from the upper left as points from the lower left. */
const pt = (mm: number) => ((mm * 72) / 25.4).toFixed(2);
/** Short lines off every corner show where to cut. */
const marks = ({ x, y, w, h }: Place) =>
  [
    [x, y, -1, -1],
    [x + w, y, 1, -1],
    [x, y + h, -1, 1],
    [x + w, y + h, 1, 1],
  ]
    .map(
      ([a, b, dx, dy]) =>
        `${pt(a + dx * 0.3)} ${pt(HIGH - b)} m ${pt(a + dx * 1.8)} ${pt(HIGH - b)} l S ` +
        `${pt(a)} ${pt(HIGH - b - dy * 0.3)} m ${pt(a)} ${pt(HIGH - b - dy * 1.8)} l S`,
    )
    .join("\n");

export function sheetsOf(faces: Printed[]): {
  pdf: Uint8Array<ArrayBuffer>;
  pages: number;
} {
  const sheets = layOut(faces);
  const parts: Uint8Array[] = [];
  let size = 0;
  const add = (v: string | Uint8Array) => {
    const bytes = typeof v === "string" ? new TextEncoder().encode(v) : v;
    parts.push(bytes);
    size += bytes.length;
  };
  const starts: number[] = [];
  const object = (n: number, head: string, stream?: string | Uint8Array) => {
    starts[n] = size;
    add(`${n} 0 obj\n`);
    if (stream === undefined) add(head);
    else {
      add(`<< ${head} /Length ${stream.length} >>\nstream\n`);
      add(stream);
      add("\nendstream");
    }
    add("\nendobj\n");
  };
  // 1 the catalogue, 2 the list of sheets, then pictures, then sheets.
  const picture = (i: number) => 3 + i;
  const sheet = (i: number) => 3 + faces.length + i * 2;
  add("%PDF-1.4\n%\u00e2\u00e3\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(
    2,
    `<< /Type /Pages /Count ${sheets.length} /Kids [${sheets
      .map((_, i) => `${sheet(i)} 0 R`)
      .join(" ")}] >>`,
  );
  faces.forEach((f, i) =>
    object(
      picture(i),
      `/Type /XObject /Subtype /Image /Width ${f.width} /Height ${f.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      f.jpeg,
    ),
  );
  sheets.forEach((places, i) => {
    const used = [...new Set(places.map((p) => p.face))];
    object(
      sheet(i),
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(WIDE)} ${pt(HIGH)}] /Contents ${sheet(i) + 1} 0 R /Resources << /XObject << ${used
        .map((n) => `/P${n} ${picture(n)} 0 R`)
        .join(" ")} >> >> >>`,
    );
    object(
      sheet(i) + 1,
      "",
      [
        "0.5 G 0.3 w",
        ...places.map(
          (p) =>
            `q ${pt(p.w)} 0 0 ${pt(p.h)} ${pt(p.x)} ${pt(HIGH - p.y - p.h)} cm /P${p.face} Do Q\n${marks(p)}`,
        ),
      ].join("\n"),
    );
  });
  const table = size;
  const count = 3 + faces.length + sheets.length * 2;
  add(
    `xref\n0 ${count}\n0000000000 65535 f \n${starts
      .slice(1)
      .map((n) => `${String(n).padStart(10, "0")} 00000 n \n`)
      .join(
        "",
      )}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`,
  );
  const pdf = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    pdf.set(part, at);
    at += part.length;
  }
  return { pdf, pages: sheets.length };
}
