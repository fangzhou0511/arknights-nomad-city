import { Fragment } from "react";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
import type { Resource } from "../../../../packages/rules/src/types.ts";
import { ResourceToken } from "./TablePieces.tsx";

const BY_NAME = Object.fromEntries([
  ...Object.entries(RESOURCE_NAMES).map(([id, name]) => [name, id]),
  ["分", "score"],
]) as Record<string, Resource>;
const NAMES = Object.keys(BY_NAME)
  .sort((a, b) => b.length - a.length)
  .join("|");
const amounts = (text = "") =>
  [...text.matchAll(new RegExp(`(\\d+) (${NAMES})`, "g"))].map((m) => ({
    type: BY_NAME[m[2]],
    amount: Number(m[1]),
  }));

/**
 * One way to pay for a facility, drawn with resource tokens: first what
 * stands in for what, then the whole bill. The label is the rules' own,
 * "1 金券替代 1 异铁：3 源岩、3 源石、2 异铁、1 金券".
 */
export function SubsidyPayment({ label }: { label: string }) {
  const [head, body = ""] = label.split("：");
  // One skill may do it in several ways: 「少付 1 源岩，1 金券替代 1 异铁」.
  const ways = head.split("，").flatMap((one) => {
    const [paid, saved = ""] = /^少付/.test(one)
      ? ["", one]
      : one.split("替代");
    const instead = amounts(saved);
    return instead.length ? [{ pay: amounts(paid), instead }] : [];
  });
  const swapped = ways.length > 0;
  const bill = amounts(body);
  if (!bill.length) return <span>{label}</span>;
  const changed = new Set(
    ways.flatMap((v) => [...v.pay, ...v.instead]).map((v) => v.type),
  );
  const tokens = (list: typeof bill) =>
    list.map(({ type, amount }) => (
      <span key={type} className="subsidy-token">
        <ResourceToken type={type} />
        <b>{amount}</b>
      </span>
    ));
  return (
    <span className="subsidy-payment">
      <span
        className={`subsidy-lead ${swapped ? "is-swap" : "is-plain"}`}
        data-swap={
          swapped
            ? ways.flatMap((v) => v.instead.map((x) => x.type)).join(" ")
            : undefined
        }
      >
        {swapped
          ? ways.map(({ pay, instead }, i) => (
              <Fragment key={i}>
                {i > 0 && <i>＋</i>}
                {pay.length ? tokens(pay) : null}
                <i>{pay.length ? "替" : "少付"}</i>
                <s>{tokens(instead)}</s>
              </Fragment>
            ))
          : "照常支付"}
      </span>
      <span className="subsidy-bill">
        {bill.map(({ type, amount }) => (
          <span
            key={type}
            className={[
              "subsidy-part",
              amount === 0 ? "is-none" : "",
              swapped && changed.has(type) ? "is-changed" : "",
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
