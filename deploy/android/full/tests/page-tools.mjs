// 在网页里运行的几个函数。Edge 和 MuMu 共用：两边都是把函数源码送进页面执行。

/** 新开一局并用随机走法推进，直到 until(g) 为真。返回 {id, why, round}；why 是 hit / time / finished。 */
export async function play({
  until,
  rules,
  bots = 2,
  botDelay = 1,
  waitForPaint = false,
  limit = 45000,
  prefer = "null",
  difficulty = "easy",
}) {
  const reached = (0, eval)("(" + until + ")"),
    chooses = (0, eval)("(" + prefer + ")");
  const reply = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "测试玩家",
      isPublic: false,
      targetPlayers: null,
      ...rules,
    }),
  });
  const { room, token, error } = await reply.json();
  if (error) return { error };
  localStorage.setItem("nomad:seat:" + room.id, token);
  window.nomadBotDelay?.(botDelay);
  let state = null,
    busy = false,
    last = -1,
    n = 0;
  const socket = new WebSocket("ws"),
    start = performance.now(),
    errors = [];
  return new Promise((done) => {
    let frame = 0;
    const end = (why) => {
      if (frame) cancelAnimationFrame(frame);
      clearInterval(timer);
      socket.close();
      localStorage.removeItem("nomad:bot-delay");
      done({
        id: room.id,
        why,
        round: state?.game?.round,
        kind: state?.game?.decision?.kind,
        errors: errors.slice(0, 3),
      });
    };
    const timer = setInterval(
      () => performance.now() - start > limit && end("time"),
      200,
    );
    const send = (type, more = {}) => {
      busy = true;
      const choiceToken = state.game?.parallel?.choiceToken;
      socket.send(
        JSON.stringify({
          type,
          ...more,
          revision: state.revision,
          requestId: "test-req-" + Math.random().toString(36).slice(2) + ++n,
          ...(type === "command" && choiceToken ? { choiceToken } : {}),
        }),
      );
    };
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          type: "hello",
          roomId: room.id,
          token,
          installed: rules?.fanCards ?? [],
        }),
      );
    socket.onmessage = (event) => {
      const m = JSON.parse(event.data);
      if (m.type === "error") {
        busy = false;
        last = -1;
        errors.push(m.message);
        if (!state) return end("error");
      }
      if (m.type === "ack") busy = false;
      if (m.type === "state") state = m.room;
      // For a rendered player, choose from the newest state in this frame.
      // Do not drop or retry server errors silently, even in the 1 ms test.
      if (!waitForPaint) return act();
      if (!frame) frame = requestAnimationFrame(act);
    };
    function act() {
      frame = 0;
      if (!state || busy || state.revision === last) return;
      if (!state.game) {
        last = state.revision;
        if (state.seats.length <= bots)
          return send("add-bot", { persona: "random", difficulty });
        if (!state.seats.find((s) => s.id === state.me).ready)
          return send("ready", { ready: true });
        return send("start");
      }
      if (reached(state.game)) return end("hit");
      if (state.game.phase === "finished") return end("finished");
      const actions = state.game.actions;
      if (!actions?.length) return;
      last = state.revision;
      const useful = actions.filter((a) => !/end|pass/.test(a.command.type));
      const list = useful.length ? useful : actions;
      send("command", {
        command: (
          chooses?.(state.game, actions) ||
          list[Math.floor(Math.random() * list.length)]
        ).command,
      });
    }
  });
}

/**
 * 把存档里“等我选”的那一步换成别的标题和选项，用来看很难随机遇到的窗口。
 * 只能看排版、点选，不要确认：选项背后的结算还是原来那一步的。
 * 必须先离开游戏页（例如打开 /favicon.svg），否则服务端内存里的旧局会盖回来。
 */
export async function swapDecision({ id, kind, title, options }) {
  const db = await new Promise((r) => {
    const q = indexedDB.open("nomad-city");
    q.onsuccess = () => r(q.result);
  });
  const store = (mode) => db.transaction("rooms", mode).objectStore("rooms");
  const text = await new Promise((r) => {
    const q = store("readonly").get(id);
    q.onsuccess = () => r(q.result);
  });
  const room = JSON.parse(text);
  const decision = (room.game ?? room.state?.game)?.decision;
  if (!decision) return "这个存档现在没有要选的东西";
  const steps = decision.options[0].steps;
  Object.assign(decision, {
    kind,
    title,
    options: options.map((o) => ({ ...o, steps })),
  });
  await new Promise((r, j) => {
    const q = store("readwrite").put(JSON.stringify(room), id);
    q.onsuccess = r;
    q.onerror = () => j(q.error);
  });
  db.close();
  return "ok";
}

/** 只读存档列表。首次启动先让 Worker 建表，防止测试抢先创建空库。 */
export async function rooms() {
  if (window.nomadRecord && !(await fetch("/api/health")).ok)
    throw Error("本机服务尚未就绪");
  const db = await new Promise((r, reject) => {
    const q = indexedDB.open("nomad-city");
    q.onupgradeneeded = () => q.transaction.abort();
    q.onerror = () => reject(q.error);
    q.onsuccess = () => r(q.result);
  });
  try {
    return await new Promise((r, reject) => {
      const q = db.transaction("rooms").objectStore("rooms").getAllKeys();
      q.onsuccess = () => r(q.result);
      q.onerror = () => reject(q.error);
    });
  } finally {
    db.close();
  }
}
