import type { SaveSummary } from "../network.ts";
export function Compare64({ save }: { save?: SaveSummary }) {
  const [a, b] = save?.compare ?? [];
  if (!a || !b) return <span>此存档暂无个人对比</span>;
  return (
    <span className="diff64" aria-label="本人读档对比">
      {["回合", "分数", "金券", "设施"].map((k, i) => (
        <span key={k}>
          {k} <b>{a[i]}</b> → <b>{b[i]}</b>
        </span>
      ))}
    </span>
  );
}
