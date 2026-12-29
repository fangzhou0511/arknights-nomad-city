import { useState } from "react";
import { assetUrl } from "../resource-media.ts";
import {
  ROLE_BY_ID,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type {
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";

export function BatchChoices({
  game,
  selected,
  disabled,
  onChange,
  onCommit,
  onAlternative,
}: {
  game: PlayerView;
  selected: string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
  onCommit: () => void;
  onAlternative: (id: string) => void;
}) {
  const decision = game.decision!,
    batch = decision.batch ?? {
      label: "邦德",
      count: 0,
      limits: {} as Record<string, number>,
      exchange: undefined,
    };
  const hats =
    decision.kind === "fan-cleanup"
      ? decision.options.filter((o) => o.id.startsWith("fan-hat-"))
      : [];
  const bond = hats.length > 0;
  const [ending, setEnding] = useState(false);
  const exchange = batch.exchange;
  const [other, setOther] = useState("");
  const alternatives = decision.options.filter(
    (o) =>
      (exchange ? !exchange.replaces.includes(o.id) : bond) &&
      (!bond || o.id !== "skip"),
  );
  const extras = alternatives.filter((o) => !hats.includes(o));
  const hat = hats.find((o) => o.id === other);
  const canEnd = bond && decision.options.some((o) => o.id === "skip");
  const options = exchange
    ? Object.keys(exchange.rates).map((id) => ({ id, label: id }))
    : decision.options;
  const alternative = alternatives.find((o) => o.id === other);
  const reset = () => {
    setEnding(false);
    setOther("");
    onChange([]);
  };
  return (
    <section
      className={bond ? "batch-choices bond-cleanup" : "batch-choices"}
      aria-label={bond ? "邦德与情报兑换" : batch.label}
    >
      <div className="batch-options" hidden={ending}>
        {bond && (
          <div className="bond-offer">
            <h3>
              邦德 <small>每次收尾限一次</small>
            </h3>
            <p>
              放回一张灰礼帽，执行策略和计谋，再获得至多 2 情报。
              {selected.length
                ? "请先确认兑换或清空选择。"
                : exchange
                  ? "可先兑换，也可直接发动。"
                  : "无需情报即可发动。"}
            </p>
            <div className="bond-hats">
              {hats.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  disabled={disabled || !!selected.length}
                  aria-pressed={o.id === other}
                  title={o.label}
                  onClick={() => setOther(o.id === other ? "" : o.id)}
                >
                  {o.image && <img src={assetUrl(o.image)} alt="" />}
                  <strong>{ROLE_BY_ID[o.id]?.name ?? o.label}</strong>
                  {o.id === other && <span>✓</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        {(!bond || exchange) && (
          <>
            <div className="batch-heading">
              {exchange ? (
                <div className="exchange-heading">
                  <h3>{batch.label}</h3>
                  <span>
                    剩余 {batch.count - selected.length} / {batch.count}{" "}
                    {exchange.unit}
                  </span>
                </div>
              ) : (
                <>
                  <span className="eyebrow">EXPEDITION SUPPLIES</span>
                  <h3>{batch.label}</h3>
                </>
              )}
              <p>
                {exchange
                  ? `每份消耗 1 ${exchange.unit}，可自由搭配，无需用完。`
                  : "搭配好数量，再一起确认。"}
              </p>
            </div>
            <div
              className={
                exchange
                  ? "batch-resource-grid exchange-grid"
                  : "batch-resource-grid"
              }
            >
              {options.map((option) => {
                const rate = exchange?.rates[option.id as Resource] ?? 1;
                const amount = selected.filter((id) => id === option.id).length;
                const name =
                  RESOURCE_NAMES[option.id as Resource] ?? option.label;
                return (
                  <article
                    key={option.id}
                    className={amount ? "is-picked" : ""}
                  >
                    <img
                      src={assetUrl(
                        option.id === "cash"
                          ? "/assets/resource-cash.webp"
                          : `/assets/table-resource-${option.id}.webp`,
                      )}
                      alt=""
                    />
                    <strong>{name}</strong>
                    {exchange && (
                      <small>
                        每份 {rate} {name}
                      </small>
                    )}
                    <div className="batch-stepper">
                      <button
                        aria-label={`减少 1 ${name}`}
                        disabled={disabled || !amount}
                        onClick={() => {
                          const ids = [...selected];
                          ids.splice(ids.indexOf(option.id), 1);
                          onChange(ids);
                        }}
                      >
                        −
                      </button>
                      <output aria-label={`已选${name}`}>{amount}</output>
                      <button
                        aria-label={`增加 1 ${name}`}
                        disabled={
                          disabled ||
                          amount >= batch.limits[option.id] ||
                          selected.length >= batch.count
                        }
                        onClick={() => {
                          setOther("");
                          onChange([...selected, option.id]);
                        }}
                      >
                        ＋
                      </button>
                    </div>
                    {exchange && (
                      <b>
                        获得 {amount * rate} {name}
                      </b>
                    )}
                    {decision.kind === "pay-basic" && (
                      <small>可支付 {batch.limits[option.id]} 个</small>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
        {extras.length > 0 && (
          <div className="exchange-alternatives">
            {extras.map((o) => (
              <button
                key={o.id}
                disabled={disabled || selected.length > 0}
                aria-pressed={other === o.id}
                onClick={() => setOther(other === o.id ? "" : o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}
      </div>
      {ending && (
        <div className="bond-warning" role="alert">
          <h3>本次收尾不发动邦德？</h3>
          <p>
            还有 {hats.length} 张灰礼帽可选。结束收尾后，本次发动机会将放弃。
          </p>
        </div>
      )}
      <div className="batch-confirm">
        {ending ? (
          <>
            <span>本次收尾将结束</span>
            <button
              className="primary-button"
              autoFocus
              disabled={disabled}
              onClick={() => setEnding(false)}
            >
              返回选择
            </button>
            <button
              className="secondary-button"
              disabled={disabled}
              onClick={() => onAlternative("skip")}
            >
              放弃邦德并结束
            </button>
          </>
        ) : (
          <>
            <span role="status">
              {hat
                ? "已选 · " + (ROLE_BY_ID[hat.id]?.name ?? hat.label)
                : (alternative?.label ??
                  (bond && !selected.length
                    ? "请选择灰礼帽" + (exchange ? "或兑换情报" : "")
                    : exchange
                      ? `本次花费 ${selected.length} ${exchange.unit} · 剩余 ${batch.count - selected.length}`
                      : `已选 ${selected.length} / ${batch.count}`))}
            </span>
            {canEnd && (
              <button
                className="secondary-button"
                disabled={disabled || !!selected.length || !!other}
                onClick={() => setEnding(true)}
              >
                结束收尾
              </button>
            )}
            <button
              className="secondary-button"
              disabled={disabled || (!selected.length && !alternative)}
              onClick={reset}
            >
              清空选择
            </button>
            <button
              className="primary-button"
              disabled={
                disabled ||
                (!alternative &&
                  (exchange || bond
                    ? !selected.length
                    : selected.length !== batch.count))
              }
              onClick={() =>
                alternative ? onAlternative(alternative.id) : onCommit()
              }
            >
              {hat || (bond && !exchange && !alternative)
                ? "发动邦德"
                : "确认" + (alternative ? "选择" : batch.label)}{" "}
              →
            </button>
          </>
        )}
      </div>
    </section>
  );
}
