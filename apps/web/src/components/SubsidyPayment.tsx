import type { Resource } from "../../../../packages/rules/src/types.ts";
import { ResourceToken } from "./TablePieces.tsx";

const BY_NAME: Record<string, Resource> = {
  源岩: "rock",
  源石: "ore",
  异铁: "iron",
  金券: "cash",
};

/**
 * One payment for Martin's technical subsidy, drawn with resource tokens:
 * first what the 金券 stands in for, then the whole bill. The label is the
 * rules' own, "1 金券替代 1 异铁：3 源岩、3 源石、2 异铁、1 金券".
 */
export function SubsidyPayment({ label }: { label: string }) {
  const [head, body = ""] = label.split("：");
  const swapName = /替代 1 (源岩|源石|异铁)/.exec(head)?.[1];
  const swap = swapName ? BY_NAME[swapName] : undefined;
  const bill = [...body.matchAll(/(\d+) (源岩|源石|异铁|金券)/g)].map((m) => ({
    type: BY_NAME[m[2]],
    amount: Number(m[1]),
  }));
  if (!bill.length) return <span>{label}</span>;
  return (
    <span className="subsidy-payment">
      <span
        className={`subsidy-lead ${swap ? "is-swap" : "is-plain"}`}
        data-swap={swap}
      >
        {swap ? (
          <>
            <ResourceToken type="cash" />
            <b>1</b>
            <i>替</i>
            <s>
              <ResourceToken type={swap} />
              <b>1</b>
            </s>
          </>
        ) : (
          "照常支付"
        )}
      </span>
      <span className="subsidy-bill">
        {bill.map(({ type, amount }) => (
          <span
            key={type}
            className={[
              "subsidy-part",
              amount === 0 ? "is-none" : "",
              swap && (type === swap || type === "cash") ? "is-changed" : "",
            ].join(" ")}
          >
            <ResourceToken type={type} />
            <b>{amount}</b>
          </span>
        ))}
      </span>
    </span>
  );
}
