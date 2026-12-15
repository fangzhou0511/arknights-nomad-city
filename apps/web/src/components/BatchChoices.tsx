import { useState } from "react";
import { assetUrl } from "../resource-media.ts";
import { RESOURCE_NAMES } from "../../../../packages/rules/src/data.ts";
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
    batch = decision.batch!;
  const exchange = batch.exchange;
  const [other, setOther] = useState("");
  const alternatives = exchange
    ? decision.options.filter((o) => !exchange.replaces.includes(o.id))
    : [];
  const options = exchange
    ? Object.keys(exchange.rates).map((id) => ({ id, label: id }))
    : decision.options;
  const alternative = alternatives.find((o) => o.id === other);
  const reset = () => {
    setOther("");
    onChange([]);
  };
  return (
    <section className="batch-choices" aria-label={batch.label}>
      <div className="batch-options">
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
            const name = RESOURCE_NAMES[option.id as Resource] ?? option.label;
            return (
              <article key={option.id} className={amount ? "is-picked" : ""}>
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
        {alternatives.length > 0 && (
          <div className="exchange-alternatives">
            {alternatives.map((o) => (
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
      <div className="batch-confirm">
        <span role="status">
          {alternative?.label ??
            (exchange
              ? `本次花费 ${selected.length} ${exchange.unit} · 剩余 ${batch.count - selected.length}`
              : `已选 ${selected.length} / ${batch.count}`)}
        </span>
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
              (exchange ? !selected.length : selected.length !== batch.count))
          }
          onClick={() =>
            alternative ? onAlternative(alternative.id) : onCommit()
          }
        >
          确认{alternative ? "选择" : batch.label} →
        </button>
      </div>
    </section>
  );
}
