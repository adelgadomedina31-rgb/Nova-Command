import { MemoryStorage, type StorageAdapter } from "@nova/engine";

/**
 * Guardado en el navegador. Usa localStorage; si el navegador no lo permite
 * (modo privado, vista previa), guarda en memoria mientras la pestaña esté abierta.
 * En la app nativa se cambiará por el almacenamiento de Capacitor sin tocar el motor.
 */
export class BrowserStorage implements StorageAdapter {
  private fallback = new MemoryStorage();
  persistent = true;

  private ls(): Storage | null {
    try {
      const s = window.localStorage;
      const k = "__nova_test__";
      s.setItem(k, "1");
      s.removeItem(k);
      return s;
    } catch {
      this.persistent = false;
      return null;
    }
  }

  async load(key: string) {
    const s = this.ls();
    if (!s) return this.fallback.load(key);
    return s.getItem(key);
  }
  async save(key: string, data: string) {
    const s = this.ls();
    if (!s) return this.fallback.save(key, data);
    try {
      s.setItem(key, data);
    } catch {
      this.persistent = false;
      await this.fallback.save(key, data);
    }
  }
  async remove(key: string) {
    const s = this.ls();
    if (!s) return this.fallback.remove(key);
    s.removeItem(key);
  }
  async list() {
    const s = this.ls();
    if (!s) return this.fallback.list();
    return Object.keys(s);
  }
}
