import type { GameState, Resources } from "@nova/engine";
import { duration } from "./format";
import { Amt } from "./res";

export type Act = (fn: (g: GameState, now: number) => { ok: boolean; reason?: string } | boolean) => void;

export function CostLine({ cost, have }: { cost: Resources; have: Resources }) {
  const parts: (keyof Resources)[] = ["ferrita", "silicio", "helio3"];
  return (
    <div className="cost">
      {parts
        .filter((k) => cost[k] > 0)
        .map((k) => (
          <Amt key={k} r={k} n={cost[k]} bad={have[k] < cost[k]} />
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

/**
 * Lista de requisitos de algo bloqueado: todos a la vez, con lo que ya
 * cumples marcado, en vez de solo el primero que falta.
 */
export function ReqList({ reqs }: { reqs: { label: string; ok: boolean; have?: number; need?: number }[] }) {
  const missing = reqs.filter((r) => !r.ok).length;
  if (reqs.length === 0) return null;
  return (
    <div className="reqs">
      <div className="reqs-head small">
        🔒 {missing === 1 ? "Falta 1 requisito" : `Faltan ${missing} requisitos`}
      </div>
      <ul>
        {reqs.map((r) => (
          <li key={r.label} className={r.ok ? "ok" : "no"}>
            <span className="mark" aria-hidden>{r.ok ? "✓" : "✗"}</span>
            <span>{r.label}</span>
            {!r.ok && r.have !== undefined && <span className="have">tienes {r.have}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
