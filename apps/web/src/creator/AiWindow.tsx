/** Lets an AI of the player's own make a card, or change the open one. */
import { useMemo, useRef, useState, type ReactNode } from "react";
import type {
  CardPack,
  Problem,
} from "../../../../packages/rules/src/mods/pack.ts";
import {
  problemsOf,
  readAnswer,
  withFiles,
  tidyPack,
  withoutFiles,
} from "../../../../packages/shared/ai-cards.ts";
import { mentionedTemplates } from "../../../../packages/shared/card-templates.ts";
import { Modal } from "../components/Modal.tsx";
import { here } from "./ai-link.ts";
import type { SavedTest } from "./bench.ts";
import { AiReview } from "./AiReview.tsx";
import { selectedBlocks } from "./ai-choices.ts";
import { AiTest, notesFor } from "./AiTools.tsx";
import { lastBalance } from "./balance.ts";
import type { LastTry } from "./last-try.ts";
import { placeWords } from "./model.ts";
import { saveFile } from "./save-file.ts";

const GUIDE = "拓荒做卡说明.md";
const WAY = "nomad:ai-way";
/** What was typed outlasts a look at the card behind the window. */
const typed = { make: "", change: "" };

/** Cards an AI left out of its answer are still the player's. */
export function answered(answer: CardPack, old?: CardPack): CardPack {
  if (!old) return answer;
  const left = old.cards.filter(
    (c) => !answer.cards.some((v) => v?.id === c.id),
  );
  const cards = left.length
    ? [
        ...old.cards.map((c) => answer.cards.find((v) => v?.id === c.id) ?? c),
        ...answer.cards.filter((v) => !old.cards.some((c) => c.id === v?.id)),
      ]
    : answer.cards;
  return withFiles(
    {
      ...answer,
      // One card sent alone brings its own name along.
      name: left.length ? old.name : answer.name,
      cards,
    },
    old,
  );
}

/** What to ask for when only the looks should change. */
const PRETTIER =
  "只美化牌面，效果、数值和积木一个都不要动：把每一面的文字分好段，每个技能一段，最要紧的词加粗；颜色和背景配成一套；没有名字或故事的面补上。改完看一遍画出来的样子，字太小或放不下就再改。";
export function AiWindow({
  there,
  pack,
  tried,
  cardId,
  selected,
  tests,
  onTest,
  draftId,
  arrived,
  onLink,
  onPack,
  onClose,
}: {
  /** Whether an AI on this computer can reach the game itself. */
  there: boolean;
  /** The open draft; without one, the AI makes something new. */
  pack?: CardPack;
  tried?: LastTry;
  cardId?: string;
  selected?: readonly string[];
  draftId?: string;
  tests?: SavedTest[];
  onTest?: (test: SavedTest) => void;
  /** Cards that came in while this window was open. */
  arrived?: ReactNode;
  /** Lays the open draft on the desk and answers its number there. */
  onLink?: () => Promise<string>;
  onPack: (pack: CardPack) => void;
  onClose: () => void;
}) {
  const about = pack ? "change" : "make";
  const [wish, setWish] = useState(typed[about]);
  const [way, setWay] = useState<"agent" | "chat">(() =>
    there && localStorage.getItem(WAY) !== "chat" ? "agent" : "chat",
  );
  const [record, setRecord] = useState(true);
  const [includeBalance, setIncludeBalance] = useState(false);
  const [limit, setLimit] = useState(true);
  const [review, setReview] = useState<CardPack>();
  const blocks = pack ? selectedBlocks(pack, cardId, selected) : [];
  const balance = draftId && cardId ? lastBalance(draftId, cardId) : undefined;
  const issues = useMemo(() => (pack ? problemsOf(pack) : []), [pack]);
  const [said, setSaid] = useState("");
  const [byHand, setByHand] = useState("");
  const [answer, setAnswer] = useState("");
  const [wrong, setWrong] = useState<{
    text: string;
    pack?: CardPack;
    problems: Problem[];
  }>();
  const box = useRef<HTMLTextAreaElement>(null);
  const agent = there && way === "agent";
  const pick = (next: "agent" | "chat") => {
    setWay(next);
    setSaid("");
    setByHand("");
    try {
      localStorage.setItem(WAY, next);
    } catch {
      // Only a convenience.
    }
  };
  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      setByHand("");
      setSaid(done);
    } catch {
      setByHand(text);
      setSaid("浏览器不让自动复制，请在下面全选后复制。");
    }
  }
  const lately =
    pack && tried && record
      ? [
          `最近一次试玩「${tried.card}」的记录：`,
          ...tried.lines.map((v) => `- ${v}`),
          ...(tried.troubles.length
            ? ["游戏报的问题：", ...tried.troubles.map((v) => `- ${v}`)]
            : []),
        ].join("\n")
      : "";
  const setRequest = (next: string) => {
    typed[about] = next;
    setWish(next);
    box.current?.focus();
  };
  async function ask() {
    const want = wish.trim();
    if (!want) {
      setSaid(
        pack
          ? "先写要改什么，例如「策略改成获得 6 金券」。"
          : "先写想要什么样的卡。",
      );
      return box.current?.focus();
    }
    setSaid("");
    // A card named as an example says more than many words about it.
    const scope =
      limit && blocks.length
        ? "仅修改卡牌编号 " +
          cardId +
          " 下的这些积木，保留数组顺序和其他内容。路径从这张卡开始，数组下标从 0 起。\n" +
          blocks.join("\n")
        : "";
    const request = [
      want,
      scope,
      includeBalance && balance
        ? "本次对比摘要（样本有限，请列出依据和不确定性）\n" + balance
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    const like = mentionedTemplates(want);
    const names = like.map((t) => `「${t.name}」`).join("、");
    const known = !like.length
      ? []
      : agent
        ? [
            `\n我提到的官方卡${names}有拼好的模板，先读它再改：`,
            ...like.map((t) => `${here()}/api/ai/templates/${t.id}`),
          ]
        : [
            `\n我提到的官方卡${names}，效果已经用积木拼好，可以照着改：`,
            ...like.map(
              (t) =>
                `\`\`\`json\n${JSON.stringify(tidyPack({ cards: [t.card] }), null, 1)}\n\`\`\``,
            ),
          ];
    try {
      if (agent && pack) {
        const id = await onLink!();
        return await copy(
          [
            `帮我改《游城拓荒》的同人卡「${pack.name}」，编号 ${id}。`,
            `做法和接口在 ${here()}/api/ai ，先读这一页（Windows 上用 curl.exe），照它说的做，不用看游戏源码。`,
            `先 GET ${here()}/api/ai/cards/${id} 读最新内容，只改我说的地方，再 PUT 回同一个编号，note 写一句改了什么。`,
            `\n要改的地方：\n${request}`,
            ...known,
            ...(lately ? [`\n${lately}`] : []),
          ].join("\n"),
          "已复制。发给你的 AI，修改送到后请回创作台核对，确认后才会应用。",
        );
      }
      if (agent)
        return await copy(
          [
            "帮我做《游城拓荒》的同人卡。",
            `做法和接口在 ${here()}/api/ai ，先读这一页（Windows 上用 curl.exe），照它说的做，不用看游戏源码。`,
            "牌面有说不清的地方先问我。做好以后直接送进游戏，试跑过再告诉我。",
            `\n我想要的卡：\n${want}`,
            ...known,
          ].join("\n"),
          "已复制。发给你的 AI，它做好后会自动出现在「我的草稿」里。",
        );
      await copy(
        pack
          ? [
              `照《${GUIDE}》改这个《游城拓荒》同人卡包，只改我说的地方，回答里给出改好的完整 JSON。`,
              `\n要改的地方：\n${request}`,
              ...known,
              ...(lately ? [`\n${lately}`] : []),
              `\n现在的卡包：\n\`\`\`json\n${JSON.stringify(withoutFiles(pack), null, 1)}\n\`\`\``,
            ].join("\n")
          : [
              `照《${GUIDE}》帮我做《游城拓荒》的同人卡，回答里给出完整的 JSON。牌面有说不清的地方先问我。`,
              `\n我想要的卡：\n${want}`,
              ...known,
            ].join("\n"),
        `已复制。和说明文件一起发给 AI，再把它的回答贴到第 3 步。`,
      );
    } catch (e) {
      setSaid(e instanceof Error ? e.message : "没有连上游戏");
    }
  }
  async function guide(how: "save" | "copy") {
    setSaid("正在准备说明…");
    try {
      const { wholeGuide } =
        await import("../../../../packages/shared/ai-guide.ts");
      const text = wholeGuide();
      if (how === "save") setSaid(saveFile(GUIDE, text, "text/markdown"));
      else await copy(text, "说明已复制，先发给 AI。");
    } catch {
      setSaid("说明没有准备好，请刷新页面再试");
    }
  }
  function take(text: string) {
    setAnswer(text);
    setReview(undefined);
    setWrong(undefined);
    if (!text.trim()) return;
    try {
      const next = answered(readAnswer(text), pack);
      const problems = problemsOf(next);
      if (!problems.length) return pack ? setReview(next) : onPack(next);
      setWrong({
        text: `有 ${problems.length} 处要改`,
        pack: next,
        problems,
      });
    } catch (e) {
      setWrong({
        text: e instanceof Error ? e.message : "读不出来",
        problems: [],
      });
    }
  }
  if (pack && review)
    return (
      <AiReview
        pack={pack}
        answer={review}
        cardId={cardId}
        selected={limit ? blocks : []}
        onPack={onPack}
        onClose={() => setReview(undefined)}
      />
    );
  const words = (p: Problem) => {
    let where = "";
    try {
      where = placeWords(wrong!.pack!, p.at);
    } catch {
      // Too broken to say where in words; the path is there for the AI.
    }
    return `${where || p.at}：${p.text}`;
  };
  return (
    <Modal
      title={pack ? `让 AI 改「${pack.name}」` : "让 AI 做卡"}
      className="dossier-window mk-window mk-ai"
      paged={false}
      onClose={onClose}
    >
      <div className="mk-ai-body">
        {there && (
          <div className="mk-ai-ways" role="group" aria-label="用哪种 AI">
            {(
              [
                [
                  "agent",
                  "电脑上的 AI 助手",
                  "Claude Code、Codex、Cursor 这类能执行命令的，卡会直接送进游戏",
                ],
                [
                  "chat",
                  "网页或手机上的聊天 AI",
                  "ChatGPT、DeepSeek、豆包这类，要自己复制和粘贴",
                ],
              ] as const
            ).map(([id, name, hint]) => (
              <button
                type="button"
                key={id}
                aria-pressed={way === id}
                onClick={() => pick(id)}
              >
                <b>{name}</b>
                <small>{hint}</small>
              </button>
            ))}
          </div>
        )}
        <ol className="mk-ai-steps">
          <li>
            <h4>{pack ? "要改什么" : "想要什么样的卡"}</h4>
            <textarea
              ref={box}
              aria-label={pack ? "要改什么" : "想要什么样的卡"}
              rows={5}
              autoFocus
              value={wish}
              placeholder={
                pack
                  ? "例如：策略太弱了，改成获得 6 金券；计谋要能选移动自己还是对手的影响力。"
                  : "例如：做一张角色牌「黑市掮客」。策略：借给一名对手 5 金券，自己得 8 金券和一张欠条。计谋：每张欠条向对手讨回 3 金券，用完移出游戏。也可以拿官方卡打比方：和罗德岛办事处差不多，但是蓝色，只能提升企业。"
              }
              onChange={(e) => {
                typed[about] = e.target.value;
                setWish(e.target.value);
              }}
            />
            {pack && (
              <div className="mk-ai-row">
                <button
                  type="button"
                  onClick={() => {
                    typed[about] = PRETTIER;
                    setWish(PRETTIER);
                    box.current?.focus();
                  }}
                >
                  只把牌面排好看
                </button>
                {!!issues.length && (
                  <button
                    type="button"
                    onClick={() => {
                      setRequest(
                        [
                          "按检查结果修正下列问题，尽量保留其他内容，逐项说明原因。",
                          ...issues
                            .slice(0, 40)
                            .map((p) => p.at + " · " + p.text),
                        ].join("\n"),
                      );
                    }}
                  >
                    修正检查问题（{issues.length}）
                  </button>
                )}
                {(balance || tried) && (
                  <button
                    type="button"
                    onClick={() => {
                      setRequest(
                        "根据我附上的试玩记录，给出可核对的平衡建议，指出受影响的技能和样本局限。提供最小改动方案，保留其他效果。",
                      );
                      setIncludeBalance(!!balance);
                      setRecord(!!tried);
                    }}
                  >
                    根据试玩调整
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    try {
                      void copy(
                        notesFor(pack),
                        "已复制模组介绍与更新说明，请核对后使用。",
                      );
                    } catch {
                      setSaid("暂时无法生成说明，请先检查卡包。");
                    }
                  }}
                >
                  生成并复制更新说明
                </button>
                <small>
                  按工坊同名卡包与当前草稿对照。提交前请核对范围和修改内容。
                </small>
              </div>
            )}
            {!!blocks.length && (
              <label className="mk-tick">
                <input
                  type="checkbox"
                  checked={limit}
                  onChange={(e) => setLimit(e.target.checked)}
                />
                只改选中的 {blocks.length} 块积木（仍提供完整卡包作为上下文）
              </label>
            )}
            {balance && (
              <details>
                <summary>
                  最近一次版本对比{includeBalance ? " · 将附上" : ""}
                </summary>
                <p style={{ whiteSpace: "pre-wrap" }}>{balance}</p>
                <label className="mk-tick">
                  <input
                    type="checkbox"
                    checked={includeBalance}
                    onChange={(e) => setIncludeBalance(e.target.checked)}
                  />
                  复制要求时附上摘要
                </label>
              </details>
            )}
            {pack && cardId && onTest && tests && (
              <AiTest
                pack={pack}
                cardId={cardId}
                tests={tests}
                onTest={onTest}
              />
            )}
            {pack && tried && (
              <label className="mk-tick">
                <input
                  type="checkbox"
                  checked={record}
                  onChange={(e) => setRecord(e.target.checked)}
                />
                带上最近一次试玩「{tried.card}」的记录
                {tried.troubles.length > 0 &&
                  `，里面有 ${tried.troubles.length} 个报错`}
              </label>
            )}
          </li>
          {!agent && (
            <li>
              <h4>把说明和要求发给 AI</h4>
              <div className="mk-ai-row">
                <button type="button" onClick={() => void guide("save")}>
                  存说明文件
                </button>
                <button type="button" onClick={() => void guide("copy")}>
                  复制说明全文
                </button>
                <button
                  type="button"
                  className="mk-red"
                  onClick={() => void ask()}
                >
                  复制要求
                </button>
              </div>
              <small>
                说明文件当附件发，一个对话发一次就够。文件有四万多字，AI
                读不完时换一个能收长文件的。
              </small>
            </li>
          )}
          {agent && (
            <li>
              <h4>复制给你的 AI</h4>
              <div className="mk-ai-row">
                <button
                  type="button"
                  className="mk-red"
                  onClick={() => void ask()}
                >
                  复制要求
                </button>
                <small>
                  游戏要开着。AI 自己会读说明、检查和试跑，不用给它看项目文件。
                </small>
              </div>
            </li>
          )}
          {!agent && (
            <li>
              <h4>把 AI 的回答贴回来</h4>
              <textarea
                aria-label="AI 的回答"
                rows={4}
                value={answer}
                placeholder="整段粘贴就行，多余的话会自动去掉"
                onChange={(e) => take(e.target.value)}
              />
              {pack && !wrong && answer.trim() && (
                <button type="button" onClick={() => take(answer)}>
                  重新核对这份回复
                </button>
              )}
              {wrong && (
                <div className="mk-ai-wrong" role="alert">
                  <b>{wrong.text}</b>
                  {wrong.problems.length > 0 && (
                    <ul>
                      {wrong.problems.slice(0, 8).map((p, i) => (
                        <li key={i}>{words(p)}</li>
                      ))}
                      {wrong.problems.length > 8 && (
                        <li>还有 {wrong.problems.length - 8} 处</li>
                      )}
                    </ul>
                  )}
                  <div className="mk-ai-row">
                    <button
                      type="button"
                      onClick={() =>
                        void copy(
                          [
                            "游戏检查你给的 JSON，有问题。改好后把完整的 JSON 重发一遍：",
                            ...(wrong.problems.length
                              ? wrong.problems.map(
                                  (p) => `- ${p.at}（${words(p)}）`,
                                )
                              : [`- ${wrong.text}`]),
                          ].join("\n"),
                          "已复制问题，发回给 AI。",
                        )
                      }
                    >
                      复制问题，发回给 AI
                    </button>
                    {!pack && wrong.pack && (
                      <button type="button" onClick={() => onPack(wrong.pack!)}>
                        先收下，我自己改
                      </button>
                    )}
                  </div>
                </div>
              )}
            </li>
          )}
          {agent && (
            <li>
              <h4>{pack ? "回到这张卡，等它改好" : "等它送来"}</h4>
              {arrived || (
                <small>
                  {pack
                    ? "改好后回创作台核对，选择要应用的改动。确认后仍可撤销。"
                    : "做好的卡会出现在这里和「我的草稿」里，可以微调、试玩，再让它接着改。"}
                </small>
              )}
            </li>
          )}
        </ol>
        <p role="status">{said}</p>
        {byHand && (
          <textarea
            aria-label="要复制的内容"
            readOnly
            rows={5}
            value={byHand}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </div>
    </Modal>
  );
}
