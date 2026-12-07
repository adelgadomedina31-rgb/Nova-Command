import { useState } from "react";
import {
  DEFAULT_FORMATIONS, FORMATION_SLOTS, FORMATION_TEXT, ROWS, ROW_IDS, SHIP_CLASSES, SLOT_NAMES, deleteFormation, formationsOf, saveFormation, slotOf,
  type Formation, type FormationSlot, type GameState, type Row,
} from "@nova/engine";
import type { Act } from "./common";

const ROW_ICON: Record<Row, string> = { vanguardia: "▲", linea: "■", retaguardia: "▼" };

/** Clases de formación de unas naves (solo las que se tienen, en orden). */
export function slotsOf(ids: string[]): FormationSlot[] {
  const have = new Set(ids.filter((id) => SHIP_CLASSES[id] && !SHIP_CLASSES[id]!.immobile).map((id) => slotOf(SHIP_CLASSES[id]!)));
  return FORMATION_SLOTS.filter((s) => have.has(s));
}

/** Las formaciones solo hablan de las clases que tienes; las demás conservan su fila. */
const shown = (slots?: FormationSlot[]) => slots ?? FORMATION_SLOTS;

/** Dibujo de una formación: tres filas con las clases que van en cada una. */
export function FormationDiagram({ f, slots: have }: { f: Formation; slots?: FormationSlot[] }) {
  if (have && have.length === 0) return <div className="fdiag small muted">Elige naves para ver cómo forman.</div>;
  return (
    <div className="fdiag" aria-label={`Formación ${f.name}`}>
      {ROW_IDS.map((r) => {
        const slots = shown(have).filter((s) => f.rows[s] === r);
        return (
          <div key={r} className={`frow ${r}`}>
            <span className="frow-name">{ROWS[r].name}</span>
            <span className="frow-slots">
              {slots.length === 0 ? <span className="muted">—</span> : slots.map((s) => <span key={s} className={`fslot s-${s.toLowerCase()}`}>{s === "apoyo" ? "Apoyo" : s}</span>)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Selector de formación con botón para abrir el editor. */
export function FormationPicker({ game, value, onChange, act, slots }: { game: GameState; value: string; onChange: (id: string) => void; act: Act; slots?: FormationSlot[] }) {
  const [open, setOpen] = useState(false);
  const list = formationsOf(game);
  const cur = list.find((f) => f.id === value) ?? list[0]!;
  return (
    <div className="fpicker">
      <div className="row nomt">
        <select className="sel" value={cur.id} onChange={(e) => onChange(e.target.value)} aria-label="Formación">
          {list.map((f) => (
            <option key={f.id} value={f.id}>{f.name}{f.custom ? " (propia)" : ""}</option>
          ))}
        </select>
        <button className="btn small" onClick={() => setOpen(true)}>✎ Editar formaciones</button>
      </div>
      <FormationDiagram f={cur} slots={slots} />
      {FORMATION_TEXT[cur.id] && !slots && <div className="small muted">{FORMATION_TEXT[cur.id]}</div>}
      {open && <FormationsModal game={game} act={act} startId={cur.id} onClose={() => setOpen(false)} onPick={onChange} slots={slots} />}
    </div>
  );
}

/** Ventana para ver, editar, crear y borrar formaciones. */
export function FormationsModal(props: { game: GameState; act: Act; startId?: string; onClose: () => void; onPick?: (id: string) => void; slots?: FormationSlot[] }) {
  const { game, act } = props;
  const list = formationsOf(game);
  const [selId, setSelId] = useState(props.startId ?? list[0]!.id);
  const sel = list.find((f) => f.id === selId) ?? list[0]!;
  const [draft, setDraft] = useState<Formation>(() => ({ ...sel, rows: { ...sel.rows } }));
  const isDefault = DEFAULT_FORMATIONS.some((d) => d.id === draft.id);
  const pick = (f: Formation) => {
    setSelId(f.id);
    setDraft({ ...f, rows: { ...f.rows } });
  };
  const save = () => {
    let saved: Formation | undefined;
    act((g) => {
      saved = saveFormation(g, draft);
      return true;
    });
    if (saved) {
      setSelId(saved.id);
      setDraft({ ...saved, rows: { ...saved.rows } });
    }
  };
  return (
    <div className="modal-scrim" onClick={props.onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Formaciones" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h2 className="reph">Formaciones de flota</h2>
          <button className="btn ghost small" onClick={props.onClose}>Cerrar</button>
        </div>
        <div className="small muted">
          Cada clase de casco va en una fila. {ROWS.vanguardia.name}: {ROWS.vanguardia.text} {ROWS.retaguardia.name}: {ROWS.retaguardia.text}
        </div>
        <div className="fmodal">
          <div className="flist">
            {list.map((f) => (
              <button key={f.id} className={`fitem ${f.id === draft.id ? "on" : ""}`} onClick={() => pick(f)}>
                <b>{f.name}</b>
                <span className="small muted">{f.custom ? "Propia" : "De serie"}</span>
              </button>
            ))}
            <button
              className="fitem new"
              onClick={() => {
                setSelId("");
                setDraft({ id: "", name: "Nueva formación", rows: { ...DEFAULT_FORMATIONS[0]!.rows }, custom: true });
              }}
            >
              + Nueva formación
            </button>
          </div>
          <div className="feditor">
            <label className="field">
              <span>Nombre</span>
              <input className="sel" value={draft.name} maxLength={32} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            {props.slots && props.slots.length < FORMATION_SLOTS.length && (
              <div className="small muted">Solo se muestran las clases de nave que tienes aquí. Las demás conservan su fila para cuando las tengas.</div>
            )}
            {shown(props.slots).map((s) => (
              <div key={s} className="fslot-row">
                <span className="small">{SLOT_NAMES[s]}</span>
                <div className="seg">
                  {ROW_IDS.map((r) => (
                    <button key={r} className={draft.rows[s] === r ? "on" : ""} onClick={() => setDraft({ ...draft, rows: { ...draft.rows, [s]: r } })} title={ROWS[r].text}>
                      {ROW_ICON[r]} {ROWS[r].name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <FormationDiagram f={draft} slots={props.slots} />
            <div className="row">
              <button className="btn pri" onClick={save}>Guardar</button>
              {props.onPick && draft.id && (
                <button className="btn" onClick={() => { props.onPick!(draft.id); props.onClose(); }}>Usar esta</button>
              )}
              {draft.id && (
                <button
                  className="btn ghost"
                  onClick={() => {
                    act((g) => deleteFormation(g, draft.id));
                    const next = formationsOf(game).find((f) => f.id === draft.id) ?? formationsOf(game)[0]!;
                    pick(next);
                  }}
                >
                  {isDefault ? "Restaurar la de serie" : "Borrar"}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
