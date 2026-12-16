import type { FanRole, FanModule } from "../../types.ts";
const role = "fan-babel-ghost";

export const ghost: { role: FanRole; steps: NonNullable<FanModule["steps"]> } =
  {
    role: {
      card: {
        id: role,
        name: "恶灵",
        image: "/assets/fan/154-7.webp",
        strategy:
          "放置一个影响力，选择至多3个指示物不同的资源点，各移除自己的一个影响力，获得指示物两倍资源。",
        tactic:
          "入场时收回角色弃牌。每收尾可公开移出手牌或弃牌中的一张角色，放置一个影响力。",
      },
      skills: ["蹈锋饮血", "济河焚舟"],
      strategy: ({ api, id, step }) => [
        api.task("place", id),
        step("loot", { seen: [] }),
      ],
      tactic: ({ api, id, step }) => [
        api.task("persistent", id, { role, markers: 0 }),
        step("recover"),
      ],
      lasting: {
        status: () => "收尾可公开退役角色，放置影响力",
        cleanupText: "济河焚舟 · 退役并放置",
        cleanup: ({ step }) => step("offer"),
      },
    },
    steps: {
      loot({ api, state: s, id, step, data: { seen } }) {
        if (seen.length >= 3) return;
        const choices = s.board.nodes.flatMap(({ id: node }) => {
          const { resource, amount } = s.sites[node],
            key = resource + ":" + amount;
          if (!resource || seen.includes(key)) return [];
          return api
            .occupied(s, "self", id, [node])
            .map((slot) =>
              api.option(
                slot,
                api.slotText(slot) + " · " + "双倍收益",
                [
                  api.task("remove-at", id, { slot }),
                  api.gain(id, { [resource]: amount * 2 }),
                  step("loot", { seen: [...seen, key] }),
                ],
                node,
              ),
            );
        });
        if (choices.length)
          api.decide(
            s,
            id,
            "蹈锋饮血 · 选择不同指示物的资源点",
            [...choices, api.option("done", "结束", [])],
            "fan-loot",
          );
      },
      recover({ api, player: p }) {
        const roles = api.recallable(p);
        p.discard = p.discard.filter((r) => !roles.includes(r));
        p.hand.push(...roles);
      },
      offer({ api, state: s, player: p, id, step }) {
        if (!api.emptySlots(s, id).length) return;
        const cards = [...p.hand, ...api.recallable(p)].filter(api.canRetire);
        if (cards.length)
          api.decide(
            s,
            id,
            "济河焚舟 · 公开移出一张角色",
            [
              ...cards.map((r) =>
                api.option(
                  r,
                  api.roleCard(r)!.name,
                  [step("retire", { r }), api.task("place", id)],
                  undefined,
                  api.roleCard(r)!.image,
                ),
              ),
              api.option("skip", "不移出", []),
            ],
            "fan-offer",
            true,
          );
      },
      retire({ api, state: s, player: p, id, data: { r } }) {
        p.hand = p.hand.filter((v) => v !== r);
        api.prepend(s, [
          api.task("retire-role", id, { role: r, lastingEnd: true }),
        ]);
      },
    },
  };
