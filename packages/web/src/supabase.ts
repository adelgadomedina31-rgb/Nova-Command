/**
 * Guardado en la nube con Supabase (fuera de claude.ai).
 *
 * El jugador entra con su correo y contraseña; su partida vive en una fila de
 * la tabla `partidas` que solo él puede leer o escribir (supabase/partidas.sql).
 * La librería de Supabase se carga solo cuando hace falta, así que dentro del
 * artefacto de claude.ai no pesa nada.
 */
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import type { CloudDoc, CloudSlot } from "./cloud";
import { SUPABASE_KEY, SUPABASE_URL } from "./supabase-config";

export const supabaseConfigured = () => !!SUPABASE_URL && !!SUPABASE_KEY;

/** Cada cuánto se mira si otro dispositivo guardó algo más nuevo (mientras la pestaña está a la vista). */
const POLL_MS = 30_000;

let clientP: Promise<SupabaseClient> | null = null;

/** fetch con keepalive: así el último guardado llega aunque se cierre la pestaña. */
const keepaliveFetch: typeof fetch = (input, init) => {
  const body = init?.body;
  const small = typeof body === "string" && body.length < 60_000;
  return fetch(input, small ? { ...init, keepalive: true } : init);
};

export function supabase(): Promise<SupabaseClient> {
  if (!clientP)
    clientP = import("@supabase/supabase-js").then(({ createClient }) =>
      createClient(SUPABASE_URL, SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "nova-command/sesion" },
        global: { fetch: keepaliveFetch },
      }),
    );
  return clientP;
}

/** Dirección a la que vuelve el jugador desde los correos de confirmación o de nueva contraseña. */
const backHere = () => window.location.origin + window.location.pathname;

export async function currentSession(): Promise<Session | null> {
  const sb = await supabase();
  const { data } = await sb.auth.getSession();
  return data.session;
}

export async function signIn(email: string, password: string) {
  const sb = await supabase();
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(authMessage(error.message));
}

/** Crea la cuenta. Devuelve true si hay que confirmar el correo antes de entrar. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const sb = await supabase();
  const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: backHere() } });
  if (error) throw new Error(authMessage(error.message));
  return !data.session;
}

export async function sendPasswordReset(email: string) {
  const sb = await supabase();
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: backHere() });
  if (error) throw new Error(authMessage(error.message));
}

export async function setNewPassword(password: string) {
  const sb = await supabase();
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw new Error(authMessage(error.message));
}

export async function signOut() {
  const sb = await supabase();
  await sb.auth.signOut();
}

/** Avisa cuando el jugador llega desde el correo de "nueva contraseña". */
export async function onPasswordRecovery(fn: () => void): Promise<() => void> {
  const sb = await supabase();
  const { data } = sb.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") fn();
  });
  return () => data.subscription.unsubscribe();
}

function authMessage(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("invalid login")) return "Correo o contraseña incorrectos.";
  if (m.includes("email not confirmed")) return "Falta confirmar el correo: abre el enlace que te enviamos.";
  if (m.includes("already registered")) return "Ese correo ya tiene cuenta: entra con tu contraseña.";
  if (m.includes("password should be")) return "La contraseña debe tener al menos 6 caracteres.";
  if (m.includes("rate limit") || m.includes("too many")) return "Demasiados intentos seguidos. Espera unos minutos.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Sin conexión con el servidor. Revisa internet.";
  return msg;
}

type Row = {
  schema_version: number;
  created_at: number;
  acted_at: number;
  saved_at: number;
  device: string;
  code: string;
};

const toDoc = (r: Row | null): CloudDoc | null =>
  r && typeof r.code === "string"
    ? {
        schemaVersion: Number(r.schema_version),
        createdAt: Number(r.created_at),
        actedAt: Number(r.acted_at),
        savedAt: Number(r.saved_at),
        device: r.device,
        code: r.code,
      }
    : null;

/** Hueco de guardado del jugador que ha entrado, o null si no hay sesión. */
export async function connectSupabase(): Promise<CloudSlot | null> {
  if (!supabaseConfigured()) return null;
  const sb = await supabase();
  const session = await currentSession();
  if (!session) return null;
  const uid = session.user.id;

  const load = async () => {
    const { data, error } = await sb
      .from("partidas")
      .select("schema_version, created_at, acted_at, saved_at, device, code")
      .eq("user_id", uid)
      .maybeSingle<Row>();
    if (error) throw error;
    return toDoc(data);
  };

  return {
    load,
    save: async (doc) => {
      const { error } = await sb.rpc("guardar_partida", {
        p_schema_version: doc.schemaVersion,
        p_created_at: doc.createdAt,
        p_acted_at: doc.actedAt,
        p_saved_at: doc.savedAt,
        p_device: doc.device,
        p_code: doc.code,
      });
      if (error) throw error;
    },
    watch: (fn) => {
      let last = 0;
      const check = () => {
        if (document.visibilityState !== "visible") return;
        void load()
          .then((doc) => {
            if (doc && doc.actedAt !== last) {
              last = doc.actedAt;
              fn(doc);
            }
          })
          .catch(() => undefined);
      };
      const id = window.setInterval(check, POLL_MS);
      document.addEventListener("visibilitychange", check);
      window.addEventListener("focus", check);
      return () => {
        window.clearInterval(id);
        document.removeEventListener("visibilitychange", check);
        window.removeEventListener("focus", check);
      };
    },
  };
}

/** Correo del jugador que ha entrado (para mostrarlo). */
export async function signedInEmail(): Promise<string | null> {
  if (!supabaseConfigured()) return null;
  return (await currentSession())?.user.email ?? null;
}
