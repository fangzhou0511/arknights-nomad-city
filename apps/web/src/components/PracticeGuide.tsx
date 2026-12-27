import { useLayoutEffect, useRef, useState } from "react";
import { voyageResult, type VoyageTip } from "../voyage-guide.ts";
import { PhonePages } from "./PhonePages.tsx";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import type { Resource } from "../../../../packages/rules/src/types.ts";
import { PRACTICE_LESSONS } from "../practice.ts";
import type { usePractice } from "../usePractice.ts";

export function PracticeGuide({
  practice,
  tip,
}: {
  practice: ReturnType<typeof usePractice>;
  tip?: VoyageTip;
}) {
  const [expanded, setExpanded] = useState(true);
  const heading = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // A fast skip can finish the cut before the lesson chunk arrives.
    const focused = document.activeElement;
    if (
      !document.querySelector("dialog[open]") &&
      (focused === document.body || focused?.matches(".brand"))
    ) {
      heading.current?.focus({ preventScroll: true });
    }
  }, []);
  const { snapshot, complete } = practice;
  const game = practice.net.room.game!;
  const end = tip && complete ? voyageResult(game) : null;
  const lesson = PRACTICE_LESSONS[snapshot.lesson];
  const kind = snapshot.game.decision?.kind;
  const goal =
    kind === "place" && lesson.key === "city"
      ? "城市已抵达，正在出发点放置一枚影响力。"
      : kind === "place" && lesson.key === "explore"
        ? "在刚探索的资源点放置影响力，确认后完成这次探索。"
        : kind === "event" && lesson.key === "explore"
          ? "阅读事件卡，点选一项结果，再确认结算。"
          : kind === "toll" && lesson.key === "harvest"
            ? "选择收取路费的玩家，再确认。所有玩家完成后统一结算。"
            : kind === "least" && lesson.key === "ability"
              ? "选择本次补给的资源，确认领取。"
              : lesson.key === "build" && kind && kind !== "build"
                ? "设施已落位。按牌面完成接下来的入场效果，结算完后进入下一课。"
                : lesson.goal;
  const final = complete && snapshot.lesson === PRACTICE_LESSONS.length - 1;
  const deltas = (Object.keys(RESOURCE_NAMES) as Resource[]).flatMap(
    (resource) => {
      const delta =
        snapshot.game.players[0].wallet[resource] -
        snapshot.openingWallet[resource];
      return delta
        ? [`${RESOURCE_NAMES[resource]} ${delta > 0 ? "+" : ""}${delta}`]
        : [];
    },
  );
  return (
    <aside
      className={`practice-guide ${complete ? "is-complete" : ""}`}
      data-voyage={tip ? true : undefined}
      aria-label="实操教程任务"
    >
      <button
        className="practice-guide-heading"
        ref={heading}
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
      >
        <span>
          {tip ? (
            "完整实战 · 第 " + game.round + " / 8 回合"
          ) : (
            <>
              实操 {snapshot.lesson + 1} / {PRACTICE_LESSONS.length}
            </>
          )}
        </span>
        <strong>
          {tip ? tip.title : final ? "完成拓荒入门" : lesson.title}
        </strong>
        <i aria-hidden="true">{expanded ? "−" : "＋"}</i>
      </button>
      {expanded && (
        <PhonePages
          label="实操任务"
          pageKey={tip ? tip.title : `${snapshot.lesson}:${complete}`}
        >
          <div className="practice-guide-body">
            <div className="course-switch" role="group" aria-label="练习方式">
              <button
                aria-pressed={!!tip}
                onClick={() => {
                  if (!tip) practice.switchMode();
                }}
              >
                完整实战
              </button>
              <button
                aria-pressed={!tip}
                onClick={() => {
                  if (tip) practice.switchMode();
                }}
              >
                专项练习
              </button>
            </div>
            {tip ? (
              <>
                <div className="voyage-track" aria-label="实战进度">
                  {Array.from({ length: 8 }, (_, i) => (
                    <i
                      key={i}
                      className={
                        i + 1 < game.round || end
                          ? "done"
                          : i + 1 === game.round
                            ? "current"
                            : ""
                      }
                    />
                  ))}
                </div>
                <div className="voyage-tip" aria-live="polite">
                  <p className="practice-goal">{tip.goal}</p>
                  {end && (
                    <table>
                      <thead>
                        <tr>
                          <th>得分</th>
                          <th>你</th>
                          <th>教练</th>
                        </tr>
                      </thead>
                      <tbody>
                        {end.parts.map((row) => (
                          <tr key={row.name}>
                            <th>{row.name}</th>
                            <td>{row.value}</td>
                            <td>{row.other}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <p>
                    <b>{end ? "复盘" : "为什么"}</b>
                    {tip.why}
                  </p>
                  {!end && deltas.length > 0 && (
                    <p className="voyage-balance">
                      <b>收支</b>
                      {deltas.join(" · ")}
                    </p>
                  )}
                  <p className="voyage-next">
                    <b>{end ? "再试试" : "接下来"}</b>
                    {tip.next}
                  </p>
                </div>
                {end ? (
                  <div className="practice-guide-actions">
                    <button
                      className="primary-button"
                      onClick={practice.restart}
                    >
                      再来一局
                    </button>
                  </div>
                ) : (
                  <details className="voyage-plan">
                    <summary>这一局怎么赢</summary>
                    <ol>
                      <li>
                        前两回合，先通过事件拿补给，在资源点放影响力。回合末采集，给下回合存材料。
                      </li>
                      <li>
                        第 3 至 5 回合，把材料建成设施，拼出城市样式后宣告得分。
                      </li>
                      <li>
                        两人局第 6
                        回合开放红区。看路费和区域归属，决定是否深入。
                      </li>
                      <li>
                        第 8
                        回合结束，把局中分、区域分、资源分相加。金券不换分，别错过最后一次建设。
                      </li>
                    </ol>
                  </details>
                )}
              </>
            ) : (
              <>
                <div className="practice-progress" aria-label="课程完成进度">
                  {PRACTICE_LESSONS.map((item, i) => (
                    <span
                      key={item.key}
                      className={`${snapshot.completed.includes(i) ? "done" : ""} ${snapshot.lesson === i ? "current" : ""}`}
                      title={item.title}
                    >
                      {snapshot.completed.includes(i) ? "✓" : i + 1}
                    </span>
                  ))}
                </div>
                <p className="practice-goal" aria-live="polite">
                  {complete
                    ? final
                      ? "七项实操已完成，切换到完整实战，把这些步骤连成一局。"
                      : "本课完成，操作结果已按正式规则结算。"
                    : goal}
                </p>
                <p>
                  {complete
                    ? deltas.join(" · ") || "棋盘与标记已更新"
                    : lesson.tip}
                </p>
                <small>每课准备独立练习场景 · 本机自动保存</small>
                <div className="practice-guide-actions">
                  <button
                    className="secondary-button"
                    onClick={practice.restart}
                  >
                    重练本课
                  </button>
                  {complete && !final && (
                    <button className="primary-button" onClick={practice.next}>
                      下一课 →
                    </button>
                  )}
                  {final && (
                    <button className="primary-button" onClick={practice.exit}>
                      退出练习 →
                    </button>
                  )}
                </div>
                {final && (
                  <div className="practice-replay">
                    {PRACTICE_LESSONS.map((item, i) => (
                      <button key={item.key} onClick={() => practice.replay(i)}>
                        {item.title}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </PhonePages>
      )}
    </aside>
  );
}
