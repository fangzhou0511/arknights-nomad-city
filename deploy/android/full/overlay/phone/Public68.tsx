import { useMemo, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { displayBoard } from "../board-layout.ts";
import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import {
  FACILITY_BY_ID,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
function paint(canvas: HTMLCanvasElement, game: PlayerView) {
  const { board, players, sites, round } = displayBoard(game);
  const ctx = canvas.getContext("2d")!;
  const ink = "#eaf7f3",
    mint = "#84dbc3",
    colors = ["#ffbf67", "#69d7ff", "#fc8d98", "#b5ec8c", "#c8a4ff", "#fff19b"];
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const text = (
    s: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    width = 450,
    center = false,
  ) => {
    ctx.fillStyle = color;
    ctx.font = "bold " + size + "px sans-serif";
    ctx.textAlign = center ? "center" : "left";
    ctx.fillText(s, x, y, width);
  };
  const circle = (x: number, y: number, r: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  const points = [...board.nodes, ...board.roads],
    xs = points.map((n) => n.x),
    ys = points.map((n) => n.y),
    left = Math.min(...xs),
    top = Math.min(...ys),
    dx = Math.max(1, Math.max(...xs) - left),
    dy = Math.max(1, Math.max(...ys) - top),
    scale = Math.min(920 / dx, 798 / dy);
  const at = (p: { x: number; y: number }) => [
    550 + (p.x - left - dx / 2) * scale,
    540 + (p.y - top - dy / 2) * scale,
  ];
  const owners = players.map((p) =>
    Object.values(p.built || {}).map(
      (b) => FACILITY_BY_ID[b.cardId]?.name || b.cardId,
    ),
  );
  const heights = owners.map((o) =>
      Math.max(104, 66 + Math.ceil(o.length / 3) * 28),
    ),
    height = Math.max(1020, 140 + heights.reduce((a, b) => a + b, 0));
  canvas.width = 1800;
  canvas.height = height;
  rect(0, 0, 1800, height, "#10242e");
  rect(1090, 0, 710, height, "#183641");
  for (let i = 20; i < 1090; i += 36)
    for (let j = 96; j < height; j += 36) circle(i, j, 1.5, "#2e4954");
  text("游城拓荒   /   公共棋盘", 40, 55, 34);
  text("第 " + round + " 回合", 865, 55, 30, mint);
  rect(40, 77, 1000, 2, "#456670");
  for (const road of board.roads) {
    const [x, y] = at(road);
    for (const id of road.nodes) {
      const node = board.nodes.find((n) => n.id === id);
      if (!node) continue;
      const [a, b] = at(node);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(x, y);
      ctx.strokeStyle = sites[road.id]?.publicRoad ? mint : "#63818b";
      ctx.lineWidth = 6;
      ctx.stroke();
    }
  }
  for (const p of [...board.roads, ...board.nodes]) {
    const [x, y] = at(p),
      site = sites[p.id],
      road = "nodes" in p,
      city = players.findIndex((q) => q.city === p.id),
      w = road ? 58 : 108;
    if (!site) continue;
    rect(
      x - w / 2 - 2,
      y - 26,
      w + 4,
      52,
      city >= 0 ? colors[city] : road ? "#5f8392" : "#8bbbb6",
    );
    rect(x - w / 2, y - 24, w, 48, road ? "#1c3c4c" : "#244752");
    text(
      p.id + (city >= 0 ? " ◆" : ""),
      x,
      y + (road ? 6 : -4),
      20,
      city >= 0 ? colors[city] : ink,
      w - 4,
      true,
    );
    if (!road)
      text(
        site.resource
          ? RESOURCE_NAMES[site.resource] + " " + site.amount
          : "待探索",
        x,
        y + 18,
        17,
        mint,
        w - 4,
        true,
      );
    site.slots.forEach((id, i) => {
      const n = players.findIndex((p) => p.id === id),
        cx = x + 20 * (i - (site.slots.length - 1) / 2);
      circle(cx, y + 27, 10, "#0d1c25");
      circle(cx, y + 27, 7, n < 0 ? "#46626c" : colors[n]);
    });
  }
  text("企业家   /   已建设施", 1130, 55, 31);
  text("◆ 城市   ● 影响力", 1510, 55, 23, mint);
  let y = 105;
  players.forEach((p, i) => {
    const o = owners[i],
      n = Object.values(sites).reduce(
        (sum, s) => sum + s.slots.filter((id) => id === p.id).length,
        0,
      );
    rect(1128, y, 6, heights[i] - 14, colors[i]);
    text(p.name, 1150, y + 29, 29, colors[i], 253);
    text(
      "◆ " + (p.city || "未落城") + "    ● " + n + "    设施 " + o.length,
      1430,
      y + 28,
      24,
      ink,
      332,
    );
    if (!o.length) text("尚未建设", 1150, y + 68, 21, "#9fb9bf");
    o.forEach((name, k) =>
      text(
        name,
        1150 + (k % 3) * 207,
        y + 66 + Math.floor(k / 3) * 28,
        21,
        ink,
        197,
      ),
    );
    y += heights[i];
  });
  text("仅展示公开信息", 1130, height - 29, 21, mint);
}
export function Public68({
  game,
  close,
}: {
  game: PlayerView;
  close: () => void;
}) {
  const url = useMemo(() => {
      const canvas = document.createElement("canvas");
      paint(canvas, game);
      return canvas.toDataURL("image/png");
    }, [game]),
    [zoom, set] = useState(1),
    [msg, say] = useState("");
  function send(share: boolean) {
    const shell = (window as any).nomadShell,
      data = url.split(",")[1],
      name = "游城拓荒-公共棋盘-" + Date.now() + ".png";
    if (!shell) {
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
      return;
    }
    say(
      (share ? shell.shareFile(name, data) : shell.saveFile(name, data)) ||
        (share ? "已打开分享" : "已保存到下载"),
    );
  }
  return (
    <Modal
      title="展示公共棋盘"
      paged={false}
      className="dossier-window public68"
      onClose={close}
    >
      <div className="board68">
        <div className="row66">
          <button onClick={() => set(Math.max(1, zoom - 0.5))}>－</button>
          <button onClick={() => set(1)}>适应 · {zoom * 100}%</button>
          <button onClick={() => set(Math.min(4, zoom + 0.5))}>＋</button>
          <button onClick={() => send(false)}>保存图片</button>
          {(window as any).nomadShell && (
            <button onClick={() => send(true)}>分享图片</button>
          )}
          <small>{msg}</small>
        </div>
        <div className="pan68">
          <img
            alt="公共地图与已建设施"
            draggable={false}
            src={url}
            style={{ width: 100 * zoom + "%", height: 100 * zoom + "%" }}
          />
        </div>
      </div>
    </Modal>
  );
}
