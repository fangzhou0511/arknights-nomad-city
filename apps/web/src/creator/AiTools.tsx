import { useEffect, useRef, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { cardPackOf, library } from "../diy.ts";
import { comparePacks, summary } from "./changes.ts";
import type { SavedTest } from "./bench.ts";
import type { suggestTest } from "./ai-test.ts";

export function notesFor(pack: CardPack) {
  const list = library().find((group) => group.name === pack.name.trim());
  const old = list && cardPackOf(list);
  const intro = [
    "《" + pack.name + "》",
    pack.author && "作者 · " + pack.author,
    pack.note,
    "包含 " + pack.cards.map((c) => c.name).join("、"),
  ].filter(Boolean);
  if (!old)
    return [...intro, "未找到工坊同名卡包，未生成版本对照。"].join("\n");
  const changes = comparePacks(old, pack);
  return [
    ...intro,
    "对照工坊同名卡包 · " + (summary(changes) || "没有可列出的内容变化"),
    ...changes.map((c) =>
      [
        { new: "新增", gone: "移除", changed: "调整" }[c.what] + " " + c.name,
        ...c.lines.map(
          (l) =>
            "  " +
            l.label +
            " · " +
            (l.from.join("，") || "无") +
            " → " +
            (l.to.join("，") || "无"),
        ),
      ].join("\n"),
    ),
  ].join("\n");
}

type Suggested = NonNullable<Awaited<ReturnType<typeof suggestTest>>>;
export function AiTest({
  pack,
  cardId,
  tests,
  onTest,
}: {
  pack: CardPack;
  cardId: string;
  tests: SavedTest[];
  onTest: (test: SavedTest) => void;
}) {
  const [candidate, show] = useState<Suggested>();
  const [busy, setBusy] = useState(false);
  const [message, say] = useState("");
  const run = useRef(0);
  useEffect(() => {
    show(undefined);
    say("");
    setBusy(false);
    return () => {
      run.current++;
    };
  }, [pack, cardId]);
  async function find() {
    const id = ++run.current;
    const live = () => run.current === id;
    show(undefined);
    setBusy(true);
    say("正在本地试玩…");
    try {
      const { suggestTest } = await import("./ai-test.ts");
      if (!live()) return;
      const next = await suggestTest(pack, cardId, live);
      if (!live() || !next) return;
      if (
        tests.some(
          (t) =>
            t.card === next.test.card &&
            t.hash === next.test.hash &&
            JSON.stringify(t.setup) === JSON.stringify(next.test.setup) &&
            JSON.stringify(t.moves) === JSON.stringify(next.test.moves),
        )
      ) {
        say("这条测试已经保存。");
        return;
      }
      show(next);
      say("");
    } catch (e) {
      if (live()) say(e instanceof Error ? e.message : "没有生成测试");
    } finally {
      if (live()) setBusy(false);
    }
  }
  return (
    <div>
      <div className="mk-ai-row">
        <button type="button" disabled={busy} onClick={() => void find()}>
          为当前卡生成测试
        </button>
        {busy && (
          <button
            type="button"
            onClick={() => {
              run.current++;
              setBusy(false);
              say("已停止");
            }}
          >
            停止
          </button>
        )}
        <small>用本机试玩记录一次技能触发，保存后可在「检查」里重走。</small>
      </div>
      {message && <p aria-live="polite">{message}</p>}
      {candidate && (
        <>
          <p>
            {candidate.test.name} · 触发 {candidate.hit}
          </p>
          <details>
            <summary>预期结果</summary>
            {candidate.test.expect.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </details>
          {tests.length >= 40 ? (
            <p>已有 40 个测试，清理后再保存。</p>
          ) : (
            <button
              type="button"
              onClick={() => {
                onTest(candidate.test);
                show(undefined);
                say("已加入草稿测试，请确认草稿保存状态。");
              }}
            >
              加入草稿测试
            </button>
          )}
        </>
      )}
    </div>
  );
}
