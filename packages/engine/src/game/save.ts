/**
 * Guardado de partidas. El motor solo sabe convertir la partida a texto y
 * de vuelta; dónde se guarda lo decide un `StorageAdapter` (memoria en las
 * pruebas, IndexedDB en el navegador, almacenamiento nativo en la app y,
 * más adelante, el servidor). Así el paso de navegador a app no toca el motor.
 */
import { advance } from "./economy";
import { SCHEMA_VERSION, type GameState } from "./state";

export interface StorageAdapter {
  load(key: string): Promise<string | null>;
  save(key: string, data: string): Promise<void>;
  remove(key: string): Promise<void>;
  list(): Promise<string[]>;
}

export class MemoryStorage implements StorageAdapter {
  private data = new Map<string, string>();
  async load(key: string) {
    return this.data.get(key) ?? null;
  }
  async save(key: string, data: string) {
    this.data.set(key, data);
  }
  async remove(key: string) {
    this.data.delete(key);
  }
  async list() {
    return [...this.data.keys()];
  }
}

/** Migraciones: de la versión N a la N+1. Vacío mientras solo exista la versión 1. */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {};

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

export function deserialize(json: string): GameState {
  let raw = JSON.parse(json) as Record<string, unknown>;
  let v = raw.schemaVersion as number;
  if (typeof v !== "number") throw new Error("Partida no válida: falta schemaVersion");
  if (v > SCHEMA_VERSION) throw new Error(`La partida es de una versión más nueva (${v}) que el juego (${SCHEMA_VERSION})`);
  while (v < SCHEMA_VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`No hay migración desde la versión ${v}`);
    raw = m(raw);
    v = raw.schemaVersion as number;
  }
  if (!Array.isArray(raw.planets) || typeof raw.now !== "number") throw new Error("Partida no válida");
  return raw as unknown as GameState;
}

const slotKey = (slot: string) => `nova-command/partida/${slot}`;

export async function saveGame(storage: StorageAdapter, slot: string, state: GameState): Promise<void> {
  await storage.save(slotKey(slot), serialize(state));
}

/** Carga una partida y la pone al día con el reloj real (lo que pasó sin conexión). */
export async function loadGame(storage: StorageAdapter, slot: string, nowMs: number): Promise<GameState | null> {
  const json = await storage.load(slotKey(slot));
  if (json === null) return null;
  return advance(deserialize(json), nowMs);
}
