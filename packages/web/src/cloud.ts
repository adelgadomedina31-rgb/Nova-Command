/**
 * Guardado en la nube cuando el juego se abre como artefacto de claude.ai.
 *
 * Cada jugador tiene un documento privado (data/users/<id>/partida) en la base
 * de datos del artefacto: nadie más lo puede leer, ni siquiera el dueño del
 * artefacto. Abriendo el mismo enlace con la misma cuenta desde el móvil u
 * otro ordenador se carga la misma partida.
 *
 * Fuera de claude.ai (GitHub Pages, la app) no hay nube: connectCloud()
 * devuelve null y la partida se pasa con el código de partida.
 */

export interface CloudDoc {
  schemaVersion: number;
  createdAt: number;
  /** Última orden del jugador (ms): gana la copia con la orden más reciente. */
  actedAt: number;
  savedAt: number;
  /** Dispositivo que escribió (para ignorar el eco de lo propio). */
  device: string;
  /** Partida en código de partida (transfer.ts). */
  code: string;
}

export interface CloudSlot {
  load(): Promise<CloudDoc | null>;
  save(doc: CloudDoc): Promise<void>;
  /** Avisa de cada cambio del documento (también los de otros dispositivos). */
  watch(fn: (doc: CloudDoc | null) => void): () => void;
}

type Snap = { exists: boolean; data(): Record<string, unknown> | undefined; metadata: { fromCache: boolean } };
interface DocRef {
  get(): Promise<Snap>;
  set(data: Record<string, unknown>): Promise<void>;
  onSnapshot(next: (s: Snap) => void, error?: (e: unknown) => void): () => void;
}
interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}

const asDoc = (s: Snap): CloudDoc | null => {
  if (!s.exists) return null;
  const d = s.data() as Partial<CloudDoc> | undefined;
  if (!d || typeof d.code !== "string" || typeof d.actedAt !== "number") return null;
  return d as CloudDoc;
};

/** true si la página corre dentro de claude.ai (puede haber nube). */
export const cloudPossible = () => typeof (window as { claude?: ClaudeRuntime }).claude?.use === "function";

export async function connectCloud(): Promise<CloudSlot | null> {
  const rt = (window as { claude?: ClaudeRuntime }).claude;
  if (!rt || typeof rt.use !== "function") return null;
  try {
    const [db, user] = (await Promise.all([rt.use("db"), rt.use("user")])) as [
      { doc(path: string): DocRef } | null,
      { id(): Promise<string | null> } | null,
    ];
    if (!db || !user) return null;
    const uid = await user.id();
    if (!uid) return null;
    const ref = db.doc(`data/users/${uid}/partida`);
    return {
      load: async () => asDoc(await ref.get()),
      save: (doc) => ref.set({ ...doc }),
      watch: (fn) => ref.onSnapshot((s) => fn(asDoc(s)), () => undefined),
    };
  } catch {
    return null;
  }
}

/** Id de este dispositivo (se guarda en el navegador). */
export function deviceId(): string {
  const key = "nova-command/dispositivo";
  try {
    let id = window.localStorage.getItem(key);
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      window.localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return "sin-almacen-" + Math.random().toString(36).slice(2);
  }
}
