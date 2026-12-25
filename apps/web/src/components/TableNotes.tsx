import { fanModule } from "../../../../packages/rules/src/fan/index.ts";
import { chosenScenario } from "../../../../packages/shared/fan-cards.ts";

/** What the scenario of a table does, in its author's words. */
export function TableNotes({ fanCards }: { fanCards?: readonly string[] }) {
  const card = chosenScenario(fanCards);
  if (!card) return null;
  const { notes, events, awards } = fanModule(card.id)!.scenario!;
  const lines = [
    ...notes,
    ...[[events, "探索事件"] as const, [awards, "授勋"] as const].flatMap(
      ([own, title]) =>
        own?.cards.length
          ? [
              {
                title,
                name: own.only ? "全部换成自己的" : "多了",
                text: own.cards.map((v) => v.name).join("、"),
              },
            ]
          : [],
    ),
  ];
  return (
    <div className="table-notes">
      <strong>剧本「{card.name}」</strong>
      {card.note && <span>{card.note}</span>}
      {lines.map((v, i) => (
        <small key={i}>
          <b>{v.title}</b> {v.name !== v.title && `${v.name}：`}
          {v.text}
        </small>
      ))}
    </div>
  );
}
