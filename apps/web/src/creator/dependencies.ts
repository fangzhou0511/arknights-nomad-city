/** A draft-wide, read-only index. Only explicit references create hard links. */
import {
  RESOURCES,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import { templateGroup } from "../../../../packages/rules/src/mods/targets.ts";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { fields, expressionRefs, type ReadRef } from "./source-fields.ts";
type Ref = Parameters<ReadRef>[0];
type Usage = Parameters<ReadRef>[2];
type Link = { card: number; path: string; use: Usage };
type Entry = {
  id: string;
  kind: Ref;
  name: string;
  label: string;
  shared: boolean;
  links: Link[];
};
type Warning = { path: string; why: string; warning: boolean };
const kinds: Record<Ref, string> = {
  zones: "记录",
  parts: "段落",
  pieces: "特殊影响力",
  statuses: "状态",
  commands: "行动",
  entities: "实体",
  decks: "牌堆",
  formulas: "式子",
  goods: "自定资源",
  resources: "常规资源",
  cards: "关联卡",
  events: "事件",
  images: "图片",
  sounds: "音效",
};
const list = <T>(values: T[] | undefined) =>
  Array.isArray(values) ? values : [];
const standard = (name: string) => RESOURCES.find((r) => r === name);

export function dependencies(pack: CardPack) {
  const entries = new Map<string, Entry>(),
    notes = new Map<string, Warning>();
  const dynamic = new Set<string>();
  const declaredEvents = new Set(
    pack.cards.flatMap((c) => list(c?.signals).map((v) => v?.name)),
  );
  const emitted = new Map<string, Set<string>>(),
    receivers = new Set<string>();
  const report = (path: string, why: string, warning = true) => {
    notes.set(path + "\n" + why, { path, why, warning });
  };
  const companies = new Set(
    pack.cards.flatMap((c) => (c?.company?.id ? [c.company.id] : [])),
  );
  const edges = new Map<string, Map<string, string>>();
  const edge = (from: string, to: string, where: string) => {
    let links = edges.get(from);
    if (!links) edges.set(from, (links = new Map()));
    links.set(to, where);
  };
  const asset = (kind: "images" | "sounds", table: Record<string, string>) => {
    for (const name of Object.keys(table)) {
      const id = kind + ":" + name;
      entries.set(id, {
        id,
        name,
        kind,
        label: kinds[kind] + " · " + name,
        shared: false,
        links: [{ card: -1, path: kind + "." + name, use: "定义" }],
      });
    }
  };
  asset("images", pack.images ?? {});
  for (const key of ["icon", "backdrop"] as const) {
    const name = pack.design?.[key];
    if (name)
      entries.get("images:" + name)?.links.push({
        card: -1, path: "design." + key, use: "使用",
      });
  }
  asset("sounds", pack.sounds ?? {});
  pack.cards.forEach((card, i) => {
    if (!card || typeof card !== "object") return;
    const base = "cards." + i;
    const local = (kind: Ref, name: string) => base + "." + kind + "." + name;
    const locals = new Set(
      [
        ...list(card.roles),
        ...list(card.facilities),
        ...list(card.patterns),
        card.company,
        card.expert,
      ]
        .map((c) => c?.id)
        .filter(Boolean),
    );
    const ref: ReadRef = (kind, name, use, path) => {
      if (!name || typeof name !== "string") return;
      if (kind === "resources" && !standard(name)) return;
      if (kind === "goods" && standard(name)) kind = "resources";
      const zone = kind === "zones" ? card.zones?.[name] : undefined;
      const shared = !!zone?.variable?.shared;
      const global =
        shared ||
        kind === "events" ||
        kind === "resources" ||
        kind === "goods" ||
        kind === "images" ||
        kind === "sounds" ||
        (kind === "cards" &&
          companies.has(name) &&
          (!locals.has(name) || card.company?.id === name));
      const id = global ? kind + ":" + name : local(kind, name);
      if (kind === "images" && !entries.has(id)) return;
      let entry = entries.get(id);
      if (!entry) {
        const own =
          kind === "cards" && use === "定义" ? card.name : zone?.label;
        const r = standard(name);
        const title =
          kind === "resources" && r
            ? RESOURCE_NAMES[r]
            : own && own !== name
              ? own + " (" + name + ")"
              : name;
        const label =
          (shared ? "共享" : "") +
          (zone?.variable ? "变量" : kinds[kind]) +
          " · " +
          title;
        entries.set(id, (entry = { id, kind, name, label, shared, links: [] }));
      }
      entry.links.push({ card: i, path, use });
      if (use === "调用") {
        const from = /^cards\.\d+\.(?:parts|formulas)\.[^.]+/.exec(path)?.[0];
        if (from) edge(from, id, path);
      }
      if (use === "发出") {
        const from = /^cards\.\d+\.parts\.([^.]+)/.exec(path)?.[1];
        if (from && !declaredEvents.has(name)) {
          const part = local("parts", from);
          let paths = emitted.get(part);
          if (!paths) emitted.set(part, (paths = new Set()));
          paths.add(path);
        }
      }
    };
    for (const type of ["zones", "parts", "pieces", "formulas"] as const)
      for (const name of Object.keys(card[type] ?? {}))
        ref(type, name, "定义", local(type, name));
    for (const key of ["roles", "facilities", "patterns"] as const) {
      const items = card[key];
      if (Array.isArray(items))
        items.forEach((item, j) =>
          ref("cards", item?.id, "定义", base + "." + key + "." + j),
        );
    }
    if (card.company?.id)
      ref("cards", card.company.id, "定义", base + ".company");
    if (card.expert?.id) ref("cards", card.expert.id, "定义", base + ".expert");
    list(card.panel?.items).forEach((item, j) => {
      if (typeof item?.gate?.source === "string") {
        const source = item.gate.source;
        for (const [prefix, kind] of [
          ["zone:", "zones"], ["deck:", "decks"],
          ["resource:", "resources"], ["good:", "goods"],
        ] as const)
          if (source.startsWith(prefix))
            ref(kind,source.slice(prefix.length),"读取",base + ".panel.items." + j + ".gate.source");
      }
      if (typeof item?.source !== "string") return;
      const at = base + ".panel.items." + j + ".source";
      const source = item.source;
      for (const [prefix, kind] of [
        ["zone:", "zones"],
        ["entity:", "entities"],
        ["status:", "statuses"],
        ["command:", "commands"],
        ["deck:", "decks"],
        ["resource:", "resources"],
        ["good:", "goods"],
      ] as const)
        if (source.startsWith(prefix))
          ref(kind, source.slice(prefix.length), "读取", at);
    });
    list(card.decks).forEach((d, j) => {
      const path = base + ".decks." + j;
      ref("decks", d?.id, "定义", path);
      list(d?.cards).forEach((item, k) => {
        for (const hook of ["draw", "use", "discard"] as const) {
          const name = item?.[hook];
          if (name)
            ref("parts", name, "调用", path + ".cards." + k + "." + hook);
        }
      });
    });
    list(card.entities).forEach((d, j) => {
      const path = base + ".entities." + j;
      ref("entities", d?.id, "定义", path);
      for (const key of [
        "onCreate",
        "onMove",
        "onHit",
        "onDestroy",
        "onRound",
      ] as const) {
        const part = d?.[key];
        if (part) ref("parts", part, "调用", path + "." + key);
      }
    });
    list(card.strategy?.rules).forEach((d, j) => {
      const path = base + ".strategy.rules." + j;
      if (d?.entity) ref("entities", d.entity, "引用", path + ".entity");
      if (d?.command) ref("commands", d.command, "引用", path + ".command");
    });
    list(card.overrides).forEach((d, j) => {
      if (d?.type) ref("entities", d.type, "引用", base + ".overrides." + j + ".type");
    });
    list(card.commands).forEach((d, j) => {
      const path = base + ".commands." + j;
      ref("commands", d?.id, "定义", path);
      if (d?.part) ref("parts", d.part, "调用", path + ".part");
      if (d?.card) ref("cards", d.card, "引用", path + ".card");
      for (const k of Object.keys(d?.cost ?? {}))
        ref("goods", k, "使用", path + ".cost." + k);
      if (d?.status) ref("statuses", d.status, "引用", path + ".status");
      if (d?.entity) ref("entities", d.entity, "引用", path + ".entity");
      if (d?.selector?.template) {
        const group = templateGroup(d.selector.kind);
        if (group)
          ref(group, d.selector.template, "引用", path + ".selector.template");
      }
    });
    list(card.statuses).forEach((status, j) => {
      const path = base + ".statuses." + j;
      ref("statuses", status?.name, "定义", path);
      for (const hook of ["gain", "tick", "lost"] as const) {
        const name = status?.[hook];
        if (name) ref("parts", name, "调用", path + "." + hook);
      }
    });
    list(card.reactions).forEach((rule, j) => {
      if (rule?.status)
        ref(
          "statuses",
          rule.status,
          "引用",
          base + ".reactions." + j + ".status",
        );
    });
    list(card.economy?.goods).forEach((g, j) => {
      const path = base + ".economy.goods." + j;
      ref("goods", g?.id, "定义", path);
      if (g?.convert?.to)
        ref("goods", g.convert.to, "使用", path + ".convert.to");
    });
    list(card.economy?.baskets).forEach((b, j) =>
      list(b?.choices).forEach((choice, k) => {
        for (const id of Object.keys(choice ?? {}))
          ref(
            "goods",
            id,
            "使用",
            base + ".economy.baskets." + j + ".choices." + k + "." + id,
          );
      }),
    );
    list(card.scenario?.phases).forEach((p, j) => {
      const path = base + ".scenario.phases." + j;
      for (const hook of ["enter", "exit"] as const)
        if (p?.[hook]) ref("parts", p[hook], "调用", path + "." + hook);
      list(p?.choices).forEach((choice, k) => {
        if (choice?.part)
          ref("parts", choice.part, "调用", path + ".choices." + k + ".part");
      });
    });
    list(card.scenario?.quests).forEach((q, j) => {
      const path = base + ".scenario.quests." + j;
      for (const hook of ["reward", "penalty"] as const)
        if (q?.[hook]) ref("parts", q[hook], "调用", path + "." + hook);
    });
    list(card.scenario?.goods).forEach((good, j) =>
      ref("goods", good?.id, "定义", base + ".scenario.goods." + j),
    );
    list(card.signals).forEach((d, j) =>
      ref("events", d?.name, "定义", base + ".signals." + j + ".name"),
    );
    list(card.triggers).forEach((t, j) => {
      ref("events", t?.event, "监听", base + ".triggers." + j + ".event");
      ref("parts", t?.part, "监听", base + ".triggers." + j + ".part");
      if (t?.part) receivers.add(local("parts", t.part));
    });
    for (const name of list(card.listen)) {
      if (typeof name !== "string") continue;
      const at = local("parts", name);
      receivers.add(at);
      ref("events", name, "监听", at);
      ref("parts", name, "监听", at);
    }
    fields(card, base, {
      ref,
      expression(value, path, text) {
        expressionRefs(
          value,
          text,
          path,
          card.formulas ?? {},
          ref,
          (where, kind) => {
            dynamic.add(i + ":" + kind);
            report(
              where,
              "动态选择" +
                kinds[kind] +
                "，无法静态确认全部关联，试玩时请手动补选",
              false,
            );
          },
        );
      },
      block(b, path) {
        if (b.do === "if" && Array.isArray(b.then)) {
          const first = b.then.find((item: any) => item && !item.off);
          if (
            first?.do === "variable" &&
            card.zones?.[first.name]?.variable &&
            b.then.some(
              (v: any) =>
                v &&
                !v.off &&
                ["pay", "payGood", "payBasic", "choose"].includes(v.do),
            )
          )
            report(
              path,
              "「" +
                first.name +
                "」在支付或选择之前就会改变。如需成功才计次，请移到成功分支",
              false,
            );
        }
        if (b.do === "variable") {
          const variable = card.zones?.[b.name]?.variable;
          const amount =
            typeof b.to === "number"
              ? b.to
              : typeof b.to === "string" && /^-?\d+$/.test(b.to.trim())
                ? Number(b.to)
                : undefined;
          if (
            variable?.type === "int" &&
            amount !== undefined &&
            b.op === "set"
          ) {
            if (amount > variable.max || amount < variable.min)
              report(path, "「" + b.name + "」写入值超出上下限，执行时会中止");
            else if (variable.countdown && amount === 1)
              report(
                path,
                "冷却 1 回合包含当前回合，下回合就能再次发动",
                false,
              );
          }
        }
        if (b.do === "repeat" && typeof b.times === "number" && b.times <= 0)
          report(path, "重复次数不大于零，请核对循环");
      },
    });
  });
  // The event guard also applies inside a called part, not just at its entry.
  for (const part of receivers) {
    for (const path of emitted.get(part) ?? [])
      report(path, "嵌套派发请先在事件与触发器中定义事件");
    for (const next of edges.get(part)?.keys() ?? []) receivers.add(next);
  }
  const edgeSet = new Map<number, Set<number>>();
  const connect = (a: Link, b: Link) => {
    if (a.card < 0 || b.card < 0 || a.card === b.card) return;
    let group = edgeSet.get(a.card);
    if (!group) edgeSet.set(a.card, (group = new Set()));
    group.add(b.card);
  };
  const groups: Entry[] = [];
  let referenced: string | undefined;
  for (const entry of entries.values()) {
    const { kind, links, shared, name, label } = entry;
    const defs = links.filter((x) => x.use === "定义"),
      used = links.filter((x) => x.use !== "定义");
    const first = defs[0];
    if (kind === "cards" && !used.length) continue;
    groups.push(entry);
    if (kind === "events") {
      const send = links.filter((l) => l.use === "发出"),
        receive = links.filter((l) => l.use === "监听");
      if (!send.length || !receive.length)
        report(
          links[0].path,
          label + (send.length ? " 找不到监听段落" : " 找不到发送积木"),
        );
      for (const a of [...send, ...receive])
        for (const b of defs) connect(a, b);
      for (const a of send)
        for (const b of receive) {
          connect(a, b);
          connect(b, a);
        }
    }
    if (kind === "goods" || kind === "cards") {
      for (const user of used)
        for (const source of defs) {
          connect(user, source);
          if (kind === "goods" && user.card !== source.card)
            report(
              user.path,
              "使用「" +
                name +
                (source.path.includes(".economy.")
                  ? "」需要同时启用资源提供卡「"
                  : "」需要同时启用剧本「") +
                pack.cards[source.card].name +
                "」",
              false,
            );
        }
    }
    if (shared) {
      for (const a of defs) for (const b of defs) connect(a, b);
      if (defs.length === 1)
        report(first.path, label + " 暂无其他卡绑定", false);
    }
    if (!first || defs.some((d) => dynamic.has(d.card + ":" + kind))) continue;
    if (!used.length && kind !== "cards" && kind !== "commands") {
      if (kind === "images" || kind === "sounds") {
        // Keep assets that are referenced by special or newer face fields.
        referenced ??= JSON.stringify([pack.cards, pack.skillBook, pack.design]);
        if (referenced.includes(JSON.stringify(name))) continue;
      }
      report(first.path, label + " 未发现启用中的固定引用", false);
    } else if (
      kind === "zones" &&
      used.some((x) => x.use === "读取") &&
      !used.some((x) => x.use === "写入")
    ) {
      report(
        first.path,
        label + " 只有读取，没有找到写入积木，请检查是否一直使用初值",
        false,
      );
    }
  }
  const active = new Set<string>(),
    done = new Set<string>();
  function follow(id: string) {
    if (done.has(id)) return;
    active.add(id);
    for (const [next, path] of edges.get(id) ?? []) {
      if (active.has(next))
        report(
          path,
          "调用可能形成循环，回到「" +
            entries.get(next)?.name +
            "」。请确认有退出条件",
        );
      else follow(next);
    }
    active.delete(id);
    done.add(id);
  }
  for (const id of edges.keys()) follow(id);
  return {
    groups,
    notes: [...notes.values()].sort(
      (a, b) => Number(b.warning) - Number(a.warning),
    ),
    edgeSet,
  };
}

/** Starting from a selected card, include all explicitly linked modules once. */
export function linkedCards(pack: CardPack, id: string): string[] {
  // Bad optional data in a neighbouring draft must not prevent a single-card trial.
  try {
    return closure(pack, id);
  } catch {
    return [id];
  }
}
function closure(pack: CardPack, id: string): string[] {
  const index = pack.cards.findIndex((c) => c?.id === id);
  if (index < 0) return [];
  const { edgeSet } = dependencies(pack);
  const found = new Set([index]);
  for (const from of found)
    for (const to of edgeSet.get(from) ?? []) found.add(to);
  return [...found].map((i) => pack.cards[i].id);
}
