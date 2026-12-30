import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import assert from "node:assert/strict";
const dir = process.env.UI_LOG,
  json = (k) => JSON.parse(readFileSync(join(dir, k + ".json"), "utf8")),
  L = json("actual"),
  R = json("matrix").rows,
  M = json("MuMu全表");
assert.deepEqual(
  M.keys,
  L.map((x) => x.key),
);
assert.equal(M.errors.length + M.diff.length, 0);
const asset = relative(dir, resolve("apps/web/public")).replaceAll("\\", "/");
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const w = {
  cash: "金券",
  iron: "异铁",
  prime: "至纯源石",
  rock: "源岩",
  ore: "源石",
  score: "分数",
};
const qty = (n) => (n > 0 ? "+" + n : n),
  delta = (d) =>
    Object.entries(d)
      .map(([k, v]) => w[k] + qty(v))
      .join("　");
const cats = new Set(),
  map = new Map(R.map((r) => [r.id, r]));
const alias = {
  技术研发置底: "martin:5",
  流形乙可停止: "o-flow-b:strategy",
  "水手→重复宣告": "fan-caster-agent:3",
  凯尔希可选公司新局: "kaltsit:tactic",
  凯尔希可选公司旧录像: "kaltsit:tactic",
  水月7B离港: "fan-mizuki:7",
};
for (const { key } of L) {
  if (key.startsWith("马丁5A·")) alias[key] = "martin:5";
  if (key.startsWith("水月3B·")) alias[key] = "o-emerging";
}
const list = L.map((r) => {
  assert(!r.error);
  const k = r.key,
    h = k.split("/")[0],
    side = /:[1357]([AB])$/.exec(h)?.[1];
  const id =
    alias[k] ??
    (k.startsWith("雷蛇→")
      ? "dorothy:tactic"
      : k.startsWith("事件:")
        ? h.slice(3, -1) + "1"
        : side
          ? h.slice(0, -1)
          : h.endsWith("收尾")
            ? h.slice(0, -2) + ":strategy"
            : h.replace(/^(技能|宣告|特效|升级|科室|授勋|邦德):/, ""));
  const v = map.get(id) || r;
  assert(v.title, k);
  let type =
    alias[k] || k.startsWith("雷蛇→") || k.endsWith("收尾")
      ? "联动和边界"
      : k.includes("/")
        ? "企业家行动"
        : v.type || "企业家";
  cats.add(type);
  let name =
    type === "联动和边界"
      ? k
          .replace(
            /^(liskarm|w|o-hellagur|o-muelsyse)收尾$/,
            v.title + " · 收尾",
          )
          .replace(/:(\d)$/, " · 初始 $1 标记")
      : v.title + (side ? " " + side : "");
  if (k.includes("/"))
    name +=
      " · " +
      (k.endsWith(":main")
        ? "主要行动"
        : k.endsWith("exchange")
          ? "兑换"
          : k.endsWith("convert-special")
            ? "转换"
            : "快速行动");
  if (k.startsWith("事件:"))
    name +=
      " · " +
      (k.split(":")[2] === "1" ? "扩展" : "本体") +
      " 选项 " +
      k.split(":")[3];
  if (/^(技能|宣告|特效|升级):/.test(k)) name += " · " + k.slice(0, 2);
  if (id.startsWith("rhodes:"))
    name += id.endsWith("1") ? "（感染者）" : "（本体）";
  if (k.startsWith("雷蛇→"))
    name = "雷蛇 → 多萝西 · 初始 " + k.at(-1) + " 标记";
  if (k.startsWith("技术研发")) name = "马丁 5A · " + k;
  if (k.startsWith("水手")) name = "开斯特 · " + k;
  if (type === "邦德收尾") name = "邦德 · " + name;
  let face =
    side === "B" || ["水手→重复宣告", "水月7B离港"].includes(k)
      ? v.back
      : v.face;
  if (k === "水月3B·普通建设") face = map.get("fan-mizuki:3").back;
  if (face) assert(existsSync("apps/web/public" + face), face);
  let desc =
    type === "探索事件"
      ? r.picks[0][2]
      : side
        ? v.options[side === "A" ? 0 : 1]
        : v.word;
  if (type === "联动和边界") desc = "";
  if (k.startsWith("马丁5A·"))
    desc = k.endsWith("旧录像")
      ? "旧指令重放保留单独置底。"
      : k.endsWith("同色")
        ? "先叠同色图纸，之后必须从供应区选一张置底。"
        : "无合法图纸组合。未出现该行动，直接提交也被拒绝，未消耗次数，供应区与牌堆均不变。";
  if (k.startsWith("水月3B·"))
    desc = k.endsWith("旧录像")
      ? "旧指令重放可还原放在指令卡上的历史选择。"
      : k.endsWith("普通建设")
        ? "普通建设可放上指令卡。"
        : k.endsWith("城市已满")
          ? "宣告得 4 分，跳过建设，不支付费用。"
          : "只有第 12 格为空。只提供城市格，不提供指令卡。";
  if (k === "凯尔希可选公司旧录像")
    desc =
      "仅用于还原旧录像中存在的无效选项。新局会过滤未解锁任何可触发特效的企业。";
  const lines = [],
    pair = (b, a, k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]);
  for (const [i, b] of r.before.entries()) {
    const a = r.after[i],
      prefix = ["自己", "对手 1", "对手 2", "对手 3"][i] + "　",
      parts = [delta(i ? r.other[i - 1] : r.diff)];
    for (const [key, level] of Object.entries(a.enterprise))
      if (level !== (b.enterprise[key] || 0))
        parts.push(
          (map.get(key + ":1:0") || map.get(key + ":1:1"))?.title.split(
            " ·",
          )[0] +
            " " +
            (b.enterprise[key] || 0) +
            " → " +
            level,
        );
    if (a.expert && b.expert && pair(b.expert, a.expert, "markers"))
      parts.push("专属标记 " + b.expert.markers + " → " + a.expert.markers);
    if (pair(b, a, "city"))
      parts.push("城市 " + (b.city || "离图") + " → " + (a.city || "离图"));
    for (const [key, t] of Object.entries({
      hand: "手牌",
      discard: "弃牌",
      removed: "移出",
      claims: "宣告",
      persistent: "持续牌",
      built: "城市格",
    }))
      if (pair(b, a, key)) {
        const d = Object.keys(a[key]).length - Object.keys(b[key]).length;
        parts.push(t + (d ? qty(d) : "变化"));
      }
    if (parts.some(Boolean))
      lines.push(prefix + parts.filter(Boolean).join("　"));
  }
  if (r.sites.length)
    lines.push("地图变化　" + r.sites.map((x) => x[0]).join("、"));
  if (r.effects.length) lines.push("待结算　" + r.effects.join("、"));
  const caption =
    lines.join(" ｜ ") ||
    (type === "企业家"
      ? "选人完成，移出候选池"
      : side
        ? "已记录抉择和使用状态"
        : "资源和地图无变化，见下方步骤");
  const choices = r.picks
    .map(
      ([p, kind, title, choice, n]) =>
        "<li>" +
        esc("ABCD"["abcd".indexOf(p)] + "　" + title) +
        " <small>" +
        esc(n + " 项，选 " + choice) +
        "</small></li>",
    )
    .join("");
  return (
    '<details data-cat="' +
    type +
    '"><summary><span>' +
    type +
    "</span> <b>" +
    esc(name) +
    "</b><em>" +
    esc(caption) +
    '</em></summary><div class="body">' +
    (face
      ? '<a target="_blank" href="' +
        asset +
        face +
        '"><img loading="lazy" src="' +
        asset +
        face +
        '" alt="牌面"></a>'
      : "") +
    "<section>" +
    (desc ? "<p>" + esc(desc) + "</p>" : "") +
    "<p>" +
    esc(caption) +
    "</p>" +
    (choices ? "<ol>" + choices + "</ol>" : "") +
    "<small>" +
    esc(k) +
    "　" +
    esc(r.expected || "") +
    '</small><p class="trace">' +
    esc(r.trace.join(" → ")) +
    "</p></section></div></details>"
  );
}).join("");
const html =
  '<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>游城拓荒 · 安卓逐牌结算</title><style>body{background:#faf7ef;color:#30231b;max-width:1100px;margin:auto;padding:18px;font:16px/1.6 system-ui}h1{font-size:26px;margin:6px 0}nav{position:sticky;top:0;background:#faf7ef;padding:12px 0;display:flex;gap:8px;align-items:center}input,select{font:inherit;border:1px solid #968677;padding:7px;border-radius:6px;min-width:0}input{flex:1}details{background:white;border-bottom:1px solid #e3d8c8;padding:12px}details[open]{border-left:4px solid #9a4027}summary{cursor:pointer}em{font-style:normal;color:#15574e;display:block;padding-left:23px}span,small{color:#885332;font-size:14px}span{display:inline-block;min-width:105px}img{width:235px;max-width:100%}a{color:#14564b}.body{display:flex;gap:20px;padding:14px}.body a{flex:0 0 235px}section{min-width:0;overflow-wrap:anywhere}p{margin:4px 0}.trace{font-size:13px;color:#6b665b}li{margin-bottom:4px}@media(max-width:640px){.body{display:block}select{max-width:113px}}</style><h1>游城拓荒 · 安卓 V71 逐牌结算</h1><p>固定局面共 ' +
  L.length +
  ' 组，MuMu WebView 与本地记录一致。点开查看原图、选择和结果。</p><p>数字是本次选择连同后续效果的净变化。程序优先选第一项合法目标，事件按编号逐项选。选人和抉择记录与后续行动分列。原图可点击放大。</p><p>底部英文为调试步骤，包含可行性预演，次数以实际点选和状态为准。C 金券、R 源岩、I 异铁、O 源石、P 至纯、S 分数、M 专属标记、@ 留场、! 移出、~ 延后。</p><nav><input id="q" placeholder="搜牌名、效果或步骤"><select id="kind"><option value="">全部类别</option>' +
  [...cats].map((c) => "<option>" + c + "</option>").join("") +
  '</select><b id="num"></b></nav>' +
  list +
  '<script>const q=document.querySelector("#q"),kind=document.querySelector("#kind"),rows=[...document.querySelectorAll("details")];function filter(){let n=0;for(const row of rows){row.hidden=!!(kind.value&&kind.value!==row.dataset.cat)||!row.textContent.toLowerCase().includes(q.value.trim().toLowerCase());if(!row.hidden)n++}document.querySelector("#num").textContent=n+" 组"}q.oninput=kind.onchange=filter;filter()</script></html>';
writeFileSync(join(dir, "逐牌结算.html"), html);
console.log(L.length, cats);
