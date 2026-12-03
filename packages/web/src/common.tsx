import type { GameState, Resources } from "@nova/engine";
import { duration, num } from "./format";

export type Act = (fn: (g: GameState, now: number) => { ok: boolean; reason?: string } | boolean) => void;

export function CostLine({ cost, have }: { cost: Resources; have: Resources }) {
  const parts: [keyof Resources, string][] = [["ferrita", "Fe"], ["silicio", "Si"], ["helio3", "He3"]];
  return (
    <div className="cost">
      {parts
        .filter(([k]) => cost[k] > 0)
        .map(([k, l]) => (
          <span key={k} className={have[k] < cost[k] ? "bad" : ""}>
            {num(cost[k])} {l}
          </span>
        ))}
    </div>
  );
}

export function QueueRow(props: { label: string; start: number | null; end: number | null; now: number; index: number }) {
  const { start, end, now } = props;
  const running = start !== null && end !== null;
  const pct = running ? Math.min(100, (100 * (now - start)) / Math.max(1, end - start)) : 0;
  return (
    <div className="qrow">
      <div className="qline">
        <span>{props.index + 1}. {props.label}</span>
        <span className="mono">{running ? duration(end - now) : "en espera"}</span>
      </div>
      {running && <div className="bar"><span style={{ width: `${pct}%` }} /></div>}
    </div>
  );
}
