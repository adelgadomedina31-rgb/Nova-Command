import { advance, deserialize, serialize, SCHEMA_VERSION, type GameState } from "@nova/engine";
import { cloudPossible, connectCloud, deviceId, type CloudDoc, type CloudSlot } from "./cloud";
import { packGame, unpackGame } from "./transfer";

export type SyncStatus = "local" | "conectando" | "nube" | "sin-cuenta";

/** Marca de tiempo con la que se comparan dos copias de la misma partida. */
export const stamp = (g: GameState) => g.actedAt ?? g.now;

/** Abre una copia de la nube y la pone al día con el reloj. null si no se puede abrir. */
export async function openCloudDoc(doc: CloudDoc): Promise<GameState | null> {
  if (doc.schemaVersion > SCHEMA_VERSION) return null; // la escribió una versión más nueva del juego
  try {
    const g = deserialize(await unpackGame(doc.code));
    g.actedAt = doc.actedAt;
    advance(g, Date.now());
    return g;
  } catch {
    return null;
  }
}

/**
 * Sincronización con la nube: sube la partida poco después de cada orden del
 * jugador (y al salir), y trae la de otro dispositivo cuando allí se jugó
 * después. Solo escribe cuando hay órdenes nuevas: el resto lo recalcula el
 * motor con el reloj.
 */
export class GameSync {
  status: SyncStatus = cloudPossible() ? "conectando" : "local";
  lastSync: number | null = null;
  readonly device = deviceId();
  private slot: CloudSlot | null = null;
  private pushed = 0;
  private busy = false;
  private pending: GameState | null = null;
  private timer: number | undefined;
  private listeners = new Set<() => void>();

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** Conecta con la nube (como mucho `timeoutMs`) y devuelve la copia guardada allí. */
  async connect(timeoutMs = 8000): Promise<CloudDoc | null> {
    if (this.status === "local") return null;
    const slot = await Promise.race([connectCloud(), new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
    if (!slot) {
      this.status = "sin-cuenta";
      this.emit();
      return null;
    }
    this.slot = slot;
    this.status = "nube";
    try {
      const doc = await slot.load();
      if (doc) this.pushed = doc.actedAt;
      this.lastSync = Date.now();
      this.emit();
      return doc;
    } catch {
      this.emit();
      return null;
    }
  }

  /** Sube la partida si tiene órdenes que la nube no tiene (con un pequeño retraso). */
  schedule(g: GameState, delayMs = 4000) {
    if (!this.slot) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.push(g), delayMs);
  }

  /** Sube ya (al cerrar la pestaña o pasar a segundo plano). */
  flush(g: GameState) {
    window.clearTimeout(this.timer);
    void this.push(g);
  }

  private async push(g: GameState) {
    if (!this.slot || stamp(g) <= this.pushed) return;
    if (this.busy) {
      this.pending = g;
      return;
    }
    this.busy = true;
    const actedAt = stamp(g);
    try {
      const code = await packGame(serialize(g));
      await this.slot.save({ schemaVersion: g.schemaVersion, createdAt: g.createdAt, actedAt, savedAt: Date.now(), device: this.device, code });
      this.pushed = Math.max(this.pushed, actedAt);
      this.lastSync = Date.now();
    } catch {
      /* se reintenta con la próxima orden */
    } finally {
      this.busy = false;
      this.emit();
      const next = this.pending;
      this.pending = null;
      if (next) void this.push(next);
    }
  }

  /**
   * Avisa cuando otro dispositivo guarda una partida con órdenes más nuevas que
   * la de aquí. `current` da la partida que se está jugando.
   */
  watch(current: () => GameState, adopt: (g: GameState) => void): () => void {
    if (!this.slot) return () => undefined;
    return this.slot.watch((doc) => {
      if (!doc || doc.device === this.device) return;
      this.pushed = Math.max(this.pushed, doc.actedAt);
      if (doc.actedAt <= stamp(current())) return;
      void openCloudDoc(doc).then((g) => {
        if (g && doc.actedAt > stamp(current())) {
          this.lastSync = Date.now();
          adopt(g);
          this.emit();
        }
      });
    });
  }
}
