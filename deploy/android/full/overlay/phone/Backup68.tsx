import { useMemo, useEffect, useState } from "react";
import { Modal } from "../components/Modal.tsx";
import { shelf, storePacks, usePack } from "../card-packs.ts";
import { normalize, readWorkshop, saveWorkshop } from "../diy.ts";
import {
  readPack,
  packHash,
} from "../../../../packages/rules/src/mods/pack.ts";
import { table } from "./table-link.ts";
import { archive, loadRevision } from "../workshop-history.ts";
import { persist, profiles, type Profile } from "../campaign-local.ts";
type Item = { group: number; name: string; body: any; kind: string };
type Game = { id: string; phase: string; ended?: unknown; friends: boolean };
const api = () => (window as any).nomadRecord;
const labels = [
  "未完单机",
  "历史记录",
  "卡包、草稿与战役进度",
  "开局方案与剧本",
  "常用房主与短语",
  "游戏偏好",
];
const keys = [
  [],
  [],
  ["diy:1"],
  ["plans66", "scenarios:1"],
  ["favourite-hosts", "chat-phrases", "lobby67"],
  [
    "audio:1",
    "haptics",
    "rival-show",
    "music-playing",
    "bot-delay",
    "knock66",
    "alert:0",
    "alert:1",
    "alert:2",
    "alert:3",
    "alert:4",
  ],
];
const size = (n: number) =>
  n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.ceil(n / 1024) + " KB";
export async function collect(games: Game[]) {
  const out: Item[] = [];
  for (const g of games) {
    const done = g.phase === "finished" || g.ended;
    if (g.phase === "lobby" || (!done && g.friends)) continue;
    out.push({
      group: done ? 1 : 0,
      name: g.id,
      kind: "game",
      body: await api().portable68(g.id),
    });
  }
  for (const kind of ["packs", "drafts"] as const)
    for (const id of await shelf.keys(kind)) {
      const body = await shelf.get<any>(kind, id);
      if (!body) continue;
      out.push({
        group: 2,
        kind,
        name: id,
        body: kind === "drafts" ? { pack: body.pack, tests: body.tests } : body,
      });
    }
  for (const p of await profiles())
    out.push({ group: 2, kind: "campaign", name: p.id, body: p });
  for (const row of readWorkshop().activity ?? [])
    for (const { hash } of row.past) {
      const body = await loadRevision(row.name, hash);
      out.push({ group: 2, kind: "revision", name: hash, body });
    }
  keys.forEach((names, group) =>
    names.forEach((name) => {
      const body = localStorage.getItem("nomad:" + name);
      if (body != null) out.push({ group, kind: "setting", name, body });
    }),
  );
  return out;
}
export async function restore({ group, kind, name, body }: Item) {
  if (kind === "game" && (group === 0 || group === 1)) {
    const r = body?.room;
    if (
      !r?.game ||
      (r.seats.filter((p: any) => !p.bot).length > 1 &&
        r.game.phase !== "finished" &&
        !r.ended)
    )
      throw Error("不支持未完联机局");
    const result = await api().load(new Blob([JSON.stringify(body)]));
    return result.had ? "kept" : "ok";
  }
  if (group === 2 && kind === "campaign") {
    const p = body as Profile;
    if (
      !p ||
      typeof name !== "string" ||
      name !== p.id ||
      !name ||
      typeof p.name !== "string" ||
      typeof p.campaign !== "string" ||
      !/^[a-f0-9]{16}$/.test(p.hash) ||
      !Number.isSafeInteger(p.rev) ||
      p.rev < 0 ||
      !Array.isArray(p.log) ||
      !Array.isArray(p.chapters) ||
      !p.chapters.length ||
      !p.chapters.every(
        (c) =>
          typeof c?.id === "string" &&
          typeof c.scenario === "string" &&
          c.carry,
      ) ||
      (p.run &&
        (!p.run.game || !p.chapters.some((c) => c.id === p.run!.chapter)))
    )
      throw Error("战役档案无效");
    const existing = (await profiles()).find((x) => x.id === p.id);
    if (
      existing &&
      JSON.stringify({ ...existing, rev: 0 }) ===
        JSON.stringify({ ...p, rev: 0 })
    )
      return "kept";
    await persist({
      ...p,
      rev: 0,
      ...(existing
        ? { id: crypto.randomUUID(), name: p.name + " · 导入" }
        : {}),
    });
    return "ok";
  }
  if (group === 2 && kind === "revision") {
    const pack = readPack(body);
    if (packHash(pack) !== name) throw Error("模组历史编号不符");
    await archive([pack]);
    return "ok";
  }
  if (kind === "packs" && group === 2) {
    const pack = readPack(JSON.stringify(body)),
      hash = packHash(pack);
    await storePacks(
      new Map([[hash, pack]]),
      () => usePack(pack),
      () => new Set<string>(),
    );
    return "ok";
  }
  if (kind === "drafts" && group === 2) {
    const { readBrought, draftFile } = await import("../creator/draft-file.ts");
    const data = readBrought(draftFile([body]));
    if (data.wrong.length || !data.packs.length) throw Error("草稿格式错误");
    const { pack, tests } = data.packs[0],
      id = crypto.randomUUID();
    await shelf.put("drafts", id, { id, pack, tests, updated: Date.now() });
    return "ok";
  }
  if (
    kind !== "setting" ||
    !keys[group]?.includes(name) ||
    typeof body !== "string"
  )
    throw Error("无法识别此项");
  const key = "nomad:" + name;
  if (name === "diy:1") {
    const data = JSON.parse(body),
      incoming = normalize(data),
      current = readWorkshop();
    if ((data.packs || data).length !== incoming.packs.length)
      throw Error("请先恢复缺失的卡包");
    const packs = [
      ...current.packs,
      ...incoming.packs.filter(
        (p) => !current.packs.some((q) => p.name === q.name),
      ),
    ];
    saveWorkshop({
      ...incoming,
      packs,
      activity: [
        ...new Set(
          [...(current.activity ?? []), ...(incoming.activity ?? [])].map(
            (r) => r.name,
          ),
        ),
      ].map((name) => {
        const a = current.activity?.find((r) => r.name === name);
        const b = incoming.activity?.find((r) => r.name === name);
        return {
          name,
          updated: Math.max(a?.updated ?? 0, b?.updated ?? 0),
          past: [...(a?.past ?? []), ...(b?.past ?? [])]
            .filter((r, i, v) => v.findIndex((x) => x.hash === r.hash) === i)
            .slice(0, 5),
        };
      }),
      enabled: [...current.enabled, ...incoming.enabled],
      stars: [...current.stars, ...incoming.stars],
      presets: [
        ...current.presets,
        ...incoming.presets.filter(
          (p) => !current.presets.some((q) => p.name === q.name),
        ),
      ],
    });
  } else if (group === 3 || name === "favourite-hosts") {
    const value = JSON.parse(body);
    if (
      !Array.isArray(value) ||
      value.length > 200 ||
      !value.every((x) =>
        name === "plans66"
          ? typeof x?.title === "string" &&
            Array.isArray(x.bots66) &&
            Array.isArray(x.fanCards) &&
            Number.isSafeInteger(x.people)
          : name === "favourite-hosts"
            ? typeof x?.name === "string" &&
              typeof x.base === "string" &&
              table()?.readAddress(x.base)?.base === x.base
            : typeof x?.name === "string" && x.format === "nomad-scenario/1",
      )
    )
      throw Error("格式无效");
    const old = JSON.parse(localStorage.getItem(key) || "[]"),
      id =
        name === "plans66"
          ? "title"
          : name === "favourite-hosts"
            ? "base"
            : "name";
    localStorage.setItem(
      key,
      JSON.stringify([
        ...old,
        ...value.filter((x) => !old.some((y: any) => x[id] === y[id])),
      ]),
    );
  } else {
    if (group === 4) {
      const v = JSON.parse(body);
      if (
        !Array.isArray(v) ||
        v.length !== 6 ||
        !v.every((x) => typeof x === "string" && x.length <= 16)
      )
        throw Error("短语格式错误");
    }
    if (group === 5 && body.length > 8192) throw Error("设置过长");
    localStorage.setItem(key, body);
  }
  return "ok";
}
export function Backup68({
  games,
  bundle,
  close,
}: {
  games?: Game[];
  bundle?: Item[];
  close: () => void;
}) {
  const [items, set] = useState<Item[]>(bundle || []),
    [selected, pick] = useState(labels.map(() => true)),
    [busy, run] = useState(!bundle),
    [msg, say] = useState(""),
    [failed, fail] = useState<Item[]>([]),
    [done, finish] = useState(false);
  const refresh = () => {
    if (!games) return;
    run(true);
    say("");
    collect(games)
      .then(set)
      .catch((e) => say(e.message))
      .finally(() => run(false));
  };
  useEffect(refresh, []);
  const sizes = useMemo(
    () => items.map((a) => new Blob([JSON.stringify(a)]).size),
    [items],
  );
  const chosen = items.filter((x) => selected[x.group]),
    total = sizes.reduce(
      (n, s, i) => n + (selected[items[i].group] ? s : 0),
      0,
    );
  async function act(list: Item[], share = false) {
    run(true);
    say("");
    try {
      if (!bundle) {
        say(await api().bundle68(list, share));
        return;
      }
      const errors: Item[] = [];
      let kept = 0,
        err = "";
      for (const item of list) {
        try {
          if ((await restore(item)) === "kept") kept++;
        } catch (e: any) {
          errors.push(item);
          err = item.name + " · " + e.message;
        }
      }
      fail(errors);
      finish(true);
      say(
        "恢复 " +
          (list.length - errors.length - kept) +
          " 项 · 保留本机 " +
          kept +
          " 局 · 失败 " +
          errors.length +
          " 项 " +
          err,
      );
      window.dispatchEvent(new Event("refresh68"));
    } catch (e: any) {
      say(e.message);
    } finally {
      run(false);
    }
  }
  return (
    <Modal
      title={bundle ? "选择恢复内容" : "备份与换机"}
      paged={false}
      className="dossier-window social-window compact64 backup68"
      onClose={() => !busy && close()}
    >
      <div className="social-body">
        <div className="row66">
          <b>
            {chosen.length} 项 · 压缩前约 {size(total)}
          </b>
          <button
            disabled={busy || done}
            onClick={() => pick(labels.map(() => !selected.every(Boolean)))}
          >
            {selected.every(Boolean) ? "取消全选" : "全选"}
          </button>
          {!bundle && (
            <button disabled={busy} onClick={refresh}>
              重新读取
            </button>
          )}
        </div>
        <div className="changes68">
          {labels.map((label, i) => {
            const rows = items.filter((x) => x.group === i);
            return (
              <label key={label}>
                <input
                  disabled={busy || done || !rows.length}
                  type="checkbox"
                  checked={!!rows.length && selected[i]}
                  onChange={() =>
                    pick(selected.map((v, j) => (i === j ? !v : v)))
                  }
                />{" "}
                {label} · {rows.length} 项{" "}
                <small>
                  {!!rows.length &&
                    size(
                      sizes.reduce(
                        (n, s, j) => n + (items[j].group === i ? s : 0),
                        0,
                      ),
                    )}
                </small>
              </label>
            );
          })}
        </div>
        <small>
          {bundle
            ? "同局保留本机，草稿新建，所选短语和偏好会替换本机设置。重启后全部生效。"
            : "不含未完真人局、聊天和席位凭证。含所选房主地址及工坊作品，请妥善保管。单包上限 30 MB。"}
        </small>
        <div className="row66">
          {busy ? "正在处理…" : msg}
          {!done && (
            <button
              className="primary-button"
              disabled={busy || !chosen.length}
              onClick={() => act(chosen)}
            >
              {bundle ? "恢复选中项" : "保存备份"}
            </button>
          )}
          {!bundle && (
            <button
              disabled={busy || !chosen.length}
              onClick={() => act(chosen, true)}
            >
              分享备份
            </button>
          )}
          {!!failed.length && (
            <button disabled={busy} onClick={() => act(failed)}>
              只重试失败项
            </button>
          )}
          {done && (
            <button disabled={busy} onClick={close}>
              完成
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
