/**
 * Código de partida: la partida comprimida (gzip) en texto base64url, para
 * pasarla a otro dispositivo con un enlace o copiando y pegando. También es
 * el formato con el que se guarda en la nube.
 *
 * "g1." + gzip en base64url; "j1." + JSON sin comprimir (navegadores sin
 * CompressionStream).
 */

const toB64url = (bytes: Uint8Array) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromB64url = (s: string) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function packGame(json: string): Promise<string> {
  const raw = new TextEncoder().encode(json);
  if (typeof CompressionStream === "function") {
    try {
      return "g1." + toB64url(await pipe(raw, new CompressionStream("gzip")));
    } catch {
      /* sigue sin comprimir */
    }
  }
  return "j1." + toB64url(raw);
}

export async function unpackGame(code: string): Promise<string> {
  const clean = code.trim().replace(/\s+/g, "");
  const body = clean.slice(3);
  if (clean.startsWith("j1.")) return new TextDecoder().decode(fromB64url(body));
  if (clean.startsWith("g1.")) {
    if (typeof DecompressionStream !== "function") throw new Error("Este navegador no puede abrir códigos comprimidos");
    return new TextDecoder().decode(await pipe(fromB64url(body), new DecompressionStream("gzip")));
  }
  if (clean.startsWith("{")) return clean; // partida en JSON (exportación antigua)
  throw new Error("Ese código no es una partida de Nova Command");
}

/** Código de partida que viene en el enlace (#partida=...), si lo hay. */
export function codeFromHash(): string | null {
  const m = /[#&]partida=([A-Za-z0-9._-]+)/.exec(window.location.hash);
  return m ? m[1]! : null;
}

export function clearHash() {
  try {
    history.replaceState(null, "", window.location.pathname + window.location.search);
  } catch {
    window.location.hash = "";
  }
}

/** Enlace que abre esta partida en otro dispositivo. */
export function transferLink(code: string): string {
  const base = window.location.href.split("#")[0]!;
  return `${base}#partida=${code}`;
}
