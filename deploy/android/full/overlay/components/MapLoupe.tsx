import { useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Where a tap fell between several places, and which places those are. */
export type Crowd = { x: number; y: number; sites: string[] };

type Spot = { id: string; x: number; y: number; w: number; h: number };
type Picture = {
  left: number;
  top: number;
  width: number;
  height: number;
  spots: Spot[];
};

const HEAD = 48;
const MARGIN = 8;
const FINGER = 52;

/**
 * A tap between places that sit too close together opens this: the same piece
 * of the map, enlarged, to tap once more. It only picks the place; the usual
 * confirmation follows.
 */
export function MapLoupe({
  viewport,
  crowd,
  onPick,
  onClose,
}: {
  viewport: RefObject<HTMLDivElement | null>;
  crowd: Crowd;
  onPick: (site: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const [picture, setPicture] = useState<Picture | null>(null);
  const opened = useRef(0);

  useLayoutEffect(() => {
    const view = viewport.current,
      surface = view?.querySelector<HTMLElement>(".board-surface");
    const boxes = crowd.sites.flatMap((id) => {
      const box = view
        ?.querySelector(`.board-hit[data-site-id="${id}"]`)
        ?.getBoundingClientRect();
      return box ? [{ id, box }] : [];
    });
    if (!view || !surface || boxes.length < 2) {
      onClose();
      return;
    }
    const room = view.getBoundingClientRect(),
      whole = surface.getBoundingClientRect();
    const tall = Math.min(innerHeight, room.bottom) - MARGIN * 2 - HEAD;
    const x0 = Math.min(...boxes.map((b) => b.box.left)),
      x1 = Math.max(...boxes.map((b) => b.box.right)),
      y0 = Math.min(...boxes.map((b) => b.box.top)),
      y1 = Math.max(...boxes.map((b) => b.box.bottom));
    // Big enough for a finger on each place, with a little map around them.
    const least = Math.min(
      ...boxes.map((b) => Math.min(b.box.width, b.box.height)),
    );
    const scale = Math.min(
      Math.max(2.2, FINGER / least),
      (Math.min(room.width * 0.6, 440) - 36) / (x1 - x0),
      (Math.min(tall, 300) - 36) / (y1 - y0),
    );
    const width = Math.max(236, (x1 - x0) * scale + 56),
      height = Math.min(tall, Math.max(132, (y1 - y0) * scale + 48));
    const fromX = (x0 + x1) / 2 - width / scale / 2,
      fromY = (y0 + y1) / 2 - height / scale / 2;
    const clamp = (v: number, low: number, high: number) =>
      Math.max(low, Math.min(high, v));
    setPicture({
      left: clamp(crowd.x - width / 2, room.left + 56, room.right - width - 56),
      top: clamp(
        crowd.y - (height + HEAD) / 2,
        MARGIN,
        innerHeight - height - HEAD - MARGIN,
      ),
      width,
      height,
      spots: boxes.map(({ id, box }) => ({
        id,
        x: ((box.left + box.right) / 2 - fromX) * scale,
        y: ((box.top + box.bottom) / 2 - fromY) * scale,
        w: Math.max(FINGER, box.width * scale),
        h: Math.max(FINGER, box.height * scale),
      })),
    });
    // The picture is the table itself, copied: pieces and cities included.
    const copy = surface.cloneNode(true) as HTMLElement;
    copy.style.cssText = `position:absolute;margin:0;transform:none;max-width:none;width:${whole.width * scale}px;height:${whole.height * scale}px;left:${(whole.left - fromX) * scale}px;top:${(whole.top - fromY) * scale}px`;
    for (const el of copy.querySelectorAll(
      "[data-site-id], [data-placement-slot], [tabindex]",
    )) {
      el.removeAttribute("data-site-id");
      el.removeAttribute("data-placement-slot");
      el.removeAttribute("tabindex");
    }
    map.current?.replaceChildren(copy);
    opened.current = performance.now();
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [crowd]);

  // The second half of a quick double tap is not a choice yet.
  const early = () => performance.now() - opened.current < 350;
  return (
    <dialog
      ref={dialog}
      className="phone-loupe"
      aria-label="挨得太近，放大再选一次"
      style={
        picture
          ? {
              left: picture.left,
              top: picture.top,
              width: picture.width,
              height: picture.height + HEAD,
            }
          : undefined
      }
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget && !early()) onClose();
      }}
    >
      <header>
        <strong>挨得太近，再点一次</strong>
        <button aria-label="关闭放大图" onClick={() => !early() && onClose()}>
          ×
        </button>
      </header>
      <div className="phone-loupe-view">
        <div ref={map} className="phone-loupe-map" aria-hidden="true" />
        {picture?.spots.map((s) => (
          <button
            key={s.id}
            data-loupe-site={s.id}
            className={s.h < 80 ? "is-small" : undefined}
            aria-label={`选 ${s.id}`}
            style={{
              left: s.x - s.w / 2,
              top: s.y - s.h / 2,
              width: s.w,
              height: s.h,
            }}
            onClick={() => !early() && onPick(s.id)}
          >
            <b>{s.id}</b>
          </button>
        ))}
      </div>
    </dialog>
  );
}
