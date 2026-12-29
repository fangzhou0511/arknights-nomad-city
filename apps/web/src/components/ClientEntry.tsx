import { COVER } from "./DuskCover.tsx";
import { useState, useEffect, type ReactNode } from "react";
import { CheckError, checks } from "../../../../packages/shared/platform.ts";
import { online, roomCode } from "../transport.ts";
import {
  clientSettings,
  checkConnection,
  type ClientSettings,
} from "../platform-check.ts";
import "../client-entry.css";

export default function ClientEntry({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<ClientSettings>();
  const [code, setCode] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState("");
  const [passed, setPassed] = useState(false);
  const id = roomCode();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timeout = window.setTimeout(() => controller.abort("timeout"), 60000);
    setStep(0);
    setProblem("");
    void (async () => {
      try {
        const settings = await clientSettings(signal);
        if (signal.aborted) return;
        setConfig(settings);
        if (!online) return;
        await checkConnection(settings, id, signal, setStep);
        if (!signal.aborted) setPassed(true);
      } catch (error) {
        if (signal.aborted && signal.reason !== "timeout") return;
        if (error instanceof CheckError) setStep(error.step);
        setProblem(
          error instanceof CheckError
            ? error.message
            : "未能连接，请检查网络后重试。",
        );
      } finally {
        clearTimeout(timeout);
      }
    })();
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt, id]);
  if (passed) return children;
  const origin = config?.origin;
  const demo = origin && new URL(origin).protocol === "http:";
  return (
    <main className="client-entry">
      <div className="client-desk">
        <figure>
          <img
            src={COVER}
            alt="游城拓荒 · 铸基者"
            onError={(e) => {
              if (!e.currentTarget.dataset.fallback) {
                e.currentTarget.dataset.fallback = "true";
                e.currentTarget.src = "/assets/nomad-table-backdrop.webp";
              } else e.currentTarget.hidden = true;
            }}
          />
          <figcaption>
            <span>第 105 号拓荒区</span>
            <i>1099</i>
          </figcaption>
        </figure>
        <section aria-labelledby="client-title">
          <header>
            <span>游城拓荒</span>
            <span>v{import.meta.env.VITE_APP_VERSION}</span>
          </header>
          <h1 id="client-title">{online ? "联机校验" : "拓荒通行证"}</h1>
          {online ? (
            <div className="client-checks">
              <p>{id ? "目标房间　" + id : "目标　联机大厅"}</p>
              <ol aria-live="polite">
                {checks.map((label, i) => (
                  <li
                    key={label}
                    className={
                      problem && step === i ? "failed" : step > i ? "done" : ""
                    }
                  >
                    {label}
                    <span>
                      {i === 3 && !id
                        ? "进房时检查"
                        : step > i
                          ? "已通过"
                          : step === i
                            ? problem
                              ? "未通过"
                              : "检查中…"
                            : "等待"}
                    </span>
                  </li>
                ))}
              </ol>
              {problem && (
                <button onClick={() => setAttempt((n) => n + 1)}>
                  重新校验
                </button>
              )}
              <a href="/client">返回客户端</a>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!config || !origin) return;
                location.assign(
                  config.prefix +
                    (code ? "/room/" + code : "/?view=lobby&find=rooms"),
                );
              }}
            >
              <a href="/local/?view=lobby" className="client-local">
                本地游玩 <span>单机 · 人机对局</span>
              </a>
              <div className="client-tear" aria-hidden="true" />
              <label htmlFor="client-number">
                网络游戏{demo && <span>本机联调</span>}
              </label>
              <input
                id="client-number"
                aria-label="房间码（可选）"
                autoComplete="off"
                maxLength={6}
                pattern="[A-Z0-9]{6}"
                placeholder="房间码（可选）"
                value={code}
                onChange={(e) =>
                  setCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                  )
                }
              />
              <button disabled={!origin || (!!code && code.length !== 6)}>
                {code ? "校验并前往房间" : "校验并进入大厅"}
              </button>
              {origin && config && !code && (
                <a
                  className="client-create"
                  href={config.prefix + "/?view=lobby"}
                >
                  创建网络房间
                </a>
              )}
              {config && !origin && <p>未配置联机平台，仍可本地游玩。</p>}
            </form>
          )}
          {problem && <p role="alert">{problem}</p>}
        </section>
      </div>
    </main>
  );
}
