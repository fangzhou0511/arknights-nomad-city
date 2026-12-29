import type { CSSProperties, ReactNode } from "react";
import {
  resolveDesign,
  type Design,
} from "../../../../packages/rules/src/mods/design.ts";
import type { PanelItem } from "../../../../packages/rules/src/mods/panel.ts";
import type { PanelDef } from "../../../../packages/rules/src/mods/panel.ts";
import "./workshop-panels.css";
import "./panel-layout.css";

export type PanelDevice = "desk" | "landscape" | "portrait";
export function PanelCell({
  item,
  children,
}: {
  item: PanelItem;
  children: ReactNode;
}) {
  return (
    <div
      className="wm-part"
      data-kind={item.type}
      data-boxed={item.boxed}
      style={
        {
          "--wm-span": item.span ?? 1,
          "--wm-rows": item.rows ?? 1,
        } as CSSProperties
      }
    >
      {children}
    </div>
  );
}

export function Dialogue({ item, src }: { item: PanelItem; src?: string }) {
  return (
    <p className="wm-dialogue">
      {src && (
        <img
          key={src}
          alt=""
          src={src}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      )}
      <span>
        {item.icon} {item.label}
      </span>
    </p>
  );
}

/** Only palette values supplied by the game become CSS. */
export function WorkshopPanelFrame({
  panel,
  preview = false,
  device,
  design,
  image,
  children,
}: {
  panel: PanelDef;
  preview?: boolean;
  device?: PanelDevice;
  design?: Design;
  image?: (name: string) => string | undefined;
  children: ReactNode;
}) {
  const theme = resolveDesign(
    design,
    panel.theme ? { theme: panel.theme } : undefined,
  );
  const columns = panel.columns ?? 1;
  const colors = {
    "--wm-paper": theme?.background,
    "--wm-ink": theme?.ink,
    "--wm-accent": theme?.accent,
    "--wm-frame": theme?.border,
    "--wm-cols-desktop": columns,
    "--wm-cols-phone": panel.portrait ?? 1,
    "--wm-cols-wide": panel.landscape ?? Math.min(2, columns),
  } as CSSProperties;
  const background = panel.backdrop ?? design?.backdrop;
  const url = background && image?.(background);
  return (
    <details
      className="wm-player-panel"
      style={colors}
      data-device={device}
      data-font={design?.font}
      data-frame={panel.frame ?? design?.frame ?? "line"}
      data-dense={!!panel.dense}
      data-themed={!!theme?.background && !!theme?.accent}
      open={preview || undefined}
    >
      <summary>
        {panel.icon && <i aria-hidden="true">{panel.icon} </i>}
        {panel.name || "未命名面板"}
      </summary>
      <div className="wm-pane-background">
        {url && (
          <img
            className="wm-backdrop"
            key={url}
            src={url}
            alt=""
            aria-hidden="true"
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
        <div className="wm-player-items">{children}</div>
      </div>
    </details>
  );
}
