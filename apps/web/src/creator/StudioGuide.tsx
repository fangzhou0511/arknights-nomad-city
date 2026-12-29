import { useState } from "react";
import { Modal } from "../components/Modal.tsx";
import type { ModuleDef } from "../../../../packages/rules/src/mods/compile.ts";
import "./studio-guide.css";

const lessons = ["开始", "效果", "联动", "检查", "试玩", "交付"] as const;
type Step = (typeof lessons)[number];
type Progress = { step: Step; active: boolean; hidden: boolean };
const start: Progress = { step: "开始", active: false, hidden: false };
export function useStudioGuide(draft: string) {
  const key = "nomad:studio-guide:1:" + draft;
  const [progress, update] = useState<Progress>(() => {
    try {
      const data = JSON.parse(localStorage.getItem(key) ?? "null");
      if (
        data &&
        lessons.includes(data.step) &&
        typeof data.active === "boolean" &&
        typeof data.hidden === "boolean"
      )
        return data;
    } catch {
      /* Storage may be disabled. */
    }
    return start;
  });
  const [failed, fail] = useState(false);
  const [open, setOpen] = useState(false);
  const write = (v: Progress) => {
    update(v);
    try {
      localStorage.setItem(key, JSON.stringify(v));
      fail(false);
    } catch {
      fail(true);
    }
  };
  const visit = (step: Step) => write({ step, active: true, hidden: false });
  return {
    ...progress,
    open,
    failed,
    begin: () => {
      visit(progress.hidden ? "开始" : progress.step);
      setOpen(true);
    },
    back: () => setOpen(false),
    visit,
    skip: () => {
      write({ ...progress, active: false, hidden: true });
      setOpen(false);
    },
    replay: () => visit("开始"),
  };
}
export type GuideDesk = ReturnType<typeof useStudioGuide>;
export type GuideAction =
  | "sample"
  | "add"
  | "face"
  | "effects"
  | "variables"
  | "panel"
  | "theme"
  | "graph"
  | "wizard"
  | "check"
  | "play"
  | "versions"
  | "backup"
  | "search";
export function StudioGuide({
  desk,
  def,
  mode,
  run,
  full,
  issues,
}: {
  desk: GuideDesk;
  def?: ModuleDef;
  mode: "simple" | "standard" | "pro";
  run: (a: GuideAction) => void;
  full: boolean;
  issues: number;
}) {
  const step = desk.step;
  const index = lessons.indexOf(step);
  const next = lessons[index + 1];
  const action = (a: GuideAction, label: string, move?: Step) => {
    const needs = !["sample", "add", "backup", "versions", "search"].includes(
      a,
    );
    return (
      <button
        type="button"
        disabled={needs ? !def : ["sample", "add"].includes(a) && full}
        onClick={() => {
          if (move) desk.visit(move);
          desk.back();
          run(a);
        }}
      >
        {label}
      </button>
    );
  };
  return (
    <Modal
      className="dossier-window mk-window mk-studio-guide"
      title="创作引导"
      paged={false}
      onClose={desk.back}
    >
      <div className="mk-setup-body">
        <nav aria-label="引导步骤">
          {lessons.map((s, i) => (
            <button
              key={s}
              type="button"
              aria-current={step === s ? "step" : undefined}
              onClick={() => desk.visit(s)}
            >
              {i + 1} · {s}
            </button>
          ))}
        </nav>
        <small>
          {mode === "simple"
            ? "简易模式 · 按上方步骤依次制作，随时可返回。"
            : mode === "pro"
              ? "专业模式 · 固定常用技能页，切换其他卡后再回来。"
              : "标准模式 · 从目录选卡，右侧可随时收起预览。"}
        </small>
        <section>
          <h3>
            {index + 1} / {lessons.length}　{step}
            {def ? " · " + def.name : ""}
          </h3>
          {!def && step !== "开始" && (
            <p>卡包还是空的。{action("sample", "添加可编辑示例", "效果")}</p>
          )}
          {step === "开始" ? (
            <>
              <p>
                试着做一张「前线补给员」。第一回合额外获得 1
                金券，计谋可以放置影响力。示例会新增一张独立的卡，已有内容保持原样。
              </p>
              <div>
                {action("sample", "＋ 添加补给员", "效果")}
                {action("add", "从空白或现有卡开始", "效果")}
                {def && action("face", "编辑当前卡", "效果")}
              </div>
              {full && <small>已到卡包容量上限，可继续编辑当前卡。</small>}
            </>
          ) : step === "效果" ? (
            <>
              <p>
                {def?.scenario
                  ? "在剧本行动中设置名称和触发条件，再添加处理效果。"
                  : "打开一个效果，点积木上的数量或铅笔。把奖励改成 2 金券，留意说明文字是否同步。新建积木可从「此处推荐」选取。"}
              </p>
              <div>
                {action(
                  "effects",
                  def?.scenario ? "去设行动" : "去改效果",
                  "联动",
                )}
                {action("face", "返回牌面或内容")}
              </div>
            </>
          ) : step === "联动" ? (
            <>
              <p>
                需要记住补给量时，创建整数变量并设置上下限。把「改变变量」接到获得资源之后，再将计数器绑定到该变量。想先用现成玩法，可从生成向导预览。
              </p>
              <div>
                {action("variables", "创建变量")}
                {action("panel", "搭建面板")}
                {action("graph", "查看关系图")}
                {action("theme", "素材与主题")}
                {action("wizard", "玩法生成向导")}
              </div>
            </>
          ) : step === "检查" ? (
            <>
              <p>
                {issues
                  ? "当前还有 " +
                    issues +
                    " 条问题。点击检查结果可定位到对应字段。"
                  : "检查卡包的字段和引用。规则能否按预期运行，还要看试玩结果。"}
              </p>
              <div>
                {action("check", "检查卡包", issues ? undefined : "试玩")}
                {action("search", "全局检索")}
              </div>
            </>
          ) : step === "试玩" ? (
            <>
              <p>
                用相同输入对照第一回合和下一回合的奖励。查看执行记录，在试玩台保存可重复的步骤。修改草稿后再核对一次。
              </p>
              <div>
                {action("play", "试玩当前卡", issues ? undefined : "交付")}
                {action("check", "返回检查")}
              </div>
            </>
          ) : (
            <>
              <p>
                导出草稿可保留编辑记录和测试。准备分享时，从顶部「导出」选择卡包，先检查公开内容与素材授权。
              </p>
              <div>
                {action("versions", "打开版本记录")}
                {action("backup", "导出草稿副本")}
              </div>
            </>
          )}
        </section>
        <footer>
          <button type="button" onClick={desk.skip}>
            {next ? "跳过引导" : "完成引导"}
          </button>
          <button type="button" onClick={desk.replay}>
            重新开始
          </button>
          <button type="button" onClick={desk.back}>
            稍后继续
          </button>
          {next && (
            <button
              type="button"
              className="mk-red"
              onClick={() => desk.visit(next)}
            >
              下一步 · {next}
            </button>
          )}
        </footer>
        <small role="status">
          {desk.failed
            ? "本机无法保存进度，本次仍可使用。"
            : "按草稿记住上次步骤。从目录 → 工具可随时重新开始。"}
        </small>
      </div>
    </Modal>
  );
}
