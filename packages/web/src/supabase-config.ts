/**
 * Proyecto de Supabase donde se guarda la partida cuando el juego se abre
 * fuera de claude.ai (GitHub Pages, otro hosting, la app).
 *
 * Las dos son públicas por diseño: lo que protege cada partida es el login y
 * el candado (RLS) de la tabla `partidas` (supabase/partidas.sql). Nunca pongas
 * aquí la clave "secret" ni la "service_role".
 *
 * Si se dejan vacías, el juego funciona como antes (solo en el navegador).
 * También se pueden dar al compilar con VITE_SUPABASE_URL y VITE_SUPABASE_KEY.
 */
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL || "https://bzfeegkwvqinpttkfeza.supabase.co";
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_KEY || "sb_publishable_DLz1_516bTW3hYFV5mBIXQ_lAHXoTjW";
