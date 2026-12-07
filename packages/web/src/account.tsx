import { useEffect, useState } from "react";
import type { GameState } from "@nova/engine";
import { clock } from "./format";
import { sendPasswordReset, setNewPassword, signIn, signUp } from "./supabase";
import type { CloudDoc } from "./cloud";

type Mode = "entrar" | "crear" | "olvido";

/** Pantalla para entrar con correo y contraseña (Supabase). */
export function LoginScreen({ onDone, onSkip, canSkip }: { onDone: () => void; onSkip: () => void; canSkip: string }) {
  const [mode, setMode] = useState<Mode>("entrar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const go = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const mail = email.trim();
      if (mode === "entrar") {
        await signIn(mail, password);
        onDone();
      } else if (mode === "crear") {
        const mustConfirm = await signUp(mail, password);
        if (mustConfirm) {
          setInfo(`Te enviamos un correo a ${mail}. Abre el enlace que trae y volverás aquí ya dentro.`);
          setMode("entrar");
        } else onDone();
      } else {
        await sendPasswordReset(mail);
        setInfo(`Si ${mail} tiene cuenta, le llegará un correo con un enlace para poner una contraseña nueva.`);
        setMode("entrar");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo conectar");
    } finally {
      setBusy(false);
    }
  };

  const valid = /.+@.+\..+/.test(email.trim()) && (mode === "olvido" || password.length >= 6);
  return (
    <div className="newgame">
      <div className="newgame-card">
        <div className="brand big">NOVA COMMAND</div>
        <h2>{mode === "crear" ? "Crear cuenta" : mode === "olvido" ? "Recuperar contraseña" : "Entrar"}</h2>
        <p className="small muted">
          Con tu cuenta, la partida se guarda en la nube y la sigues desde cualquier ordenador o móvil.
        </p>
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !busy) void go();
          }}
        >
          <label className="field">
            <span>Correo</span>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {mode !== "olvido" && (
            <label className="field">
              <span>Contraseña{mode === "crear" ? " (mínimo 6 caracteres)" : ""}</span>
              <input
                type="password"
                autoComplete={mode === "crear" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}
          {error && <p className="warn">{error}</p>}
          {info && <p className="good small">{info}</p>}
          <button className="btn pri wide" type="submit" disabled={!valid || busy}>
            {busy ? "Un momento…" : mode === "crear" ? "Crear cuenta" : mode === "olvido" ? "Enviar correo" : "Entrar"}
          </button>
        </form>
        <div className="row small">
          {mode !== "entrar" && <button className="btn ghost" onClick={() => setMode("entrar")}>Ya tengo cuenta</button>}
          {mode !== "crear" && <button className="btn ghost" onClick={() => setMode("crear")}>Crear cuenta nueva</button>}
          {mode === "entrar" && <button className="btn ghost" onClick={() => setMode("olvido")}>Olvidé la contraseña</button>}
        </div>
        <button className="btn ghost wide" onClick={onSkip}>{canSkip}</button>
      </div>
    </div>
  );
}

/** Pantalla para poner contraseña nueva al volver del correo de recuperación. */
export function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="newgame">
      <div className="newgame-card">
        <div className="brand big">NOVA COMMAND</div>
        <h2>Contraseña nueva</h2>
        <form
          className="account-form"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            setNewPassword(password)
              .then(onDone)
              .catch((err: unknown) => setError(err instanceof Error ? err.message : "No se pudo cambiar"))
              .finally(() => setBusy(false));
          }}
        >
          <label className="field">
            <span>Contraseña nueva (mínimo 6 caracteres)</span>
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="warn">{error}</p>}
          <button className="btn pri wide" type="submit" disabled={password.length < 6 || busy}>Guardar y jugar</button>
        </form>
      </div>
    </div>
  );
}

/** Hay una partida en este dispositivo y otra distinta en la cuenta: el jugador elige. */
export function ChooseGameScreen({
  local,
  cloud,
  onPick,
}: {
  local: GameState;
  cloud: CloudDoc;
  onPick: (which: "nube" | "local") => void;
}) {
  return (
    <div className="newgame">
      <div className="newgame-card">
        <div className="brand big">NOVA COMMAND</div>
        <h2>¿Qué partida quieres seguir?</h2>
        <p className="small muted">Tu cuenta tiene una partida y este dispositivo tiene otra distinta. Solo se puede quedar una.</p>
        <div className="choose-game">
          <div className="sync-box nube">
            <b>La de tu cuenta</b>
            <div className="small muted">
              Empezó el {clock(cloud.createdAt)} · última orden {clock(cloud.actedAt)}
            </div>
            <button className="btn pri" onClick={() => onPick("nube")}>Seguir la de mi cuenta</button>
          </div>
          <div className="sync-box">
            <b>La de este dispositivo</b> ({local.player.name})
            <div className="small muted">
              Empezó el {clock(local.createdAt)} · última orden {clock(local.actedAt ?? local.now)}
            </div>
            <button className="btn" onClick={() => onPick("local")}>Seguir esta (sustituye la de la cuenta)</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Aviso cuando la partida se abrió en otra pestaña de este navegador. */
export function OtherTabScreen({ onTake }: { onTake: () => void }) {
  return (
    <div className="newgame">
      <div className="newgame-card">
        <div className="brand big">NOVA COMMAND</div>
        <h2>La partida está abierta en otra pestaña</h2>
        <p className="small muted">
          Para que dos pestañas no se pisen las órdenes, solo se juega en una a la vez. Puedes cerrar esta o seguir aquí.
        </p>
        <button className="btn pri wide" onClick={onTake}>Jugar en esta pestaña</button>
      </div>
    </div>
  );
}

/** Candado entre pestañas: la que abre la partida la "toma" y las demás se apartan. */
const TAB_ID = Math.random().toString(36).slice(2);
let channel: BroadcastChannel | null = null;
try {
  channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("nova-command/pestanas") : null;
} catch {
  channel = null;
}

export function claimTab() {
  channel?.postMessage({ type: "tomo", id: TAB_ID });
}

/** Llama a `onLost` cuando otra pestaña toma la partida. */
export function useTabLock(onLost: () => void) {
  useEffect(() => {
    if (!channel) return;
    const ch = channel;
    const fn = (e: MessageEvent<{ type?: string; id?: string }>) => {
      if (e.data?.type === "tomo" && e.data.id !== TAB_ID) onLost();
    };
    ch.addEventListener("message", fn);
    claimTab();
    return () => ch.removeEventListener("message", fn);
  }, [onLost]);
}
