"""
Pasa un modelo OBJ a un GLB ligero para el mapa: colores por vértice (sacados
de sus texturas o de una paleta), pocas caras y coordenadas de 16 bits.

  python3 convertir.py nave.obj salida.glb --caras 6000 --texturas carpeta/ --frente +x
  python3 convertir.py nave.obj salida.glb --caras 6000 --pintura pirata

Queda con el morro hacia +Z, la cubierta hacia +Y, centrado y con 1 de largo.
Necesita: pip install numpy scipy pillow fast-simplification
"""
import argparse, json, pathlib, re, struct
import numpy as np
import fast_simplification
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

Image.MAX_IMAGE_PIXELS = 300_000_000


def leer_obj(ruta):
    v, vt, mats, nombres = [], [], [], ["-"]
    fv, ft, fm, actual = [], [], [], 0
    with open(ruta, encoding="latin-1") as f:
        for linea in f:
            if linea.startswith("v "):
                v.append(linea.split()[1:4])
            elif linea.startswith("vt "):
                vt.append(linea.split()[1:3])
            elif linea.startswith("usemtl"):
                n = linea[6:].strip()
                if n not in nombres:
                    nombres.append(n)
                actual = nombres.index(n)
            elif linea.startswith("f "):
                c = [p.split("/") for p in linea.split()[1:]]
                a = [int(p[0]) for p in c]
                a = [i - 1 if i > 0 else len(v) + i for i in a]
                b = [int(p[1]) if len(p) > 1 and p[1] else 0 for p in c]
                b = [i - 1 if i >= 0 else len(vt) + i for i in b]
                for i in range(1, len(a) - 1):
                    fv.append((a[0], a[i], a[i + 1]))
                    ft.append((b[0], b[i], b[i + 1]))
                    fm.append(actual)
    return np.array(v, np.float64), np.array(vt, np.float64).reshape(-1, 2), np.array(fv), np.array(ft), np.array(fm), nombres


def material_de(nombre, ruta_mtl):
    """El trozo del MTL que describe un material."""
    bloque = ruta_mtl.exists() and re.search(r"newmtl " + re.escape(nombre) + r"\s(.*?)(?=newmtl|\Z)", ruta_mtl.read_text("latin-1"), re.S)
    return bloque.group(1) if bloque else ""


def color_liso(nombre, ruta_mtl):
    """El color de un material sin textura. Las luces y los motores, encendidos."""
    n = nombre.lower()
    if re.search("light|lamp|glow|ngine", n):
        return [0.35, 0.75, 1.0] if re.search("blue|ngine", n) else [1.0, 0.45, 0.15] if "rear" in n else [1.0, 0.85, 0.55]
    m = re.search(r"\bKd ([\d.]+) ([\d.]+) ([\d.]+)", material_de(nombre, ruta_mtl))
    return [float(x) for x in m.groups()] if m else [0.4, 0.4, 0.42]


def textura_de(nombre, ruta_mtl, carpeta):
    """El color base de un material: por el nombre de archivo del MTL, buscado en la carpeta de texturas."""
    if not carpeta:
        return None
    m = re.search(r"map_Kd (.+)", material_de(nombre, ruta_mtl))
    if not m:
        return None
    base = re.split(r"[\\/]+", m.group(1).strip())[-1].lower()
    hallado = [p for p in pathlib.Path(carpeta).rglob("*") if p.name.lower() == base]
    return hallado[0] if hallado else None


def soldar(v, f, tol, minimo):
    """Une los vértices que caen en la misma celda y quita las piezas sueltas menores que `minimo`."""
    _, inv = np.unique(np.round(v / tol).astype(np.int64), axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    n = inv.max() + 1
    w = np.stack([np.bincount(inv, v[:, k], n) for k in range(3)], 1) / np.bincount(inv, minlength=n)[:, None]
    g = inv[f]
    if minimo:
        _, pieza = connected_components(coo_matrix((np.ones(2 * len(g)), (g[:, :2].T.reshape(-1), g[:, 1:].T.reshape(-1))), shape=(n, n)), directed=False)
        lo, hi = np.full((n, 3), np.inf), np.full((n, 3), -np.inf)
        np.minimum.at(lo, pieza[g].reshape(-1), w[g].reshape(-1, 3))
        np.maximum.at(hi, pieza[g].reshape(-1), w[g].reshape(-1, 3))
        g = g[np.linalg.norm(hi - lo, axis=1)[pieza[g[:, 0]]] >= minimo]
    g = g[(g[:, 0] != g[:, 1]) & (g[:, 1] != g[:, 2]) & (g[:, 0] != g[:, 2])]
    _, unicas = np.unique(np.sort(g, axis=1), axis=0, return_index=True)
    return w, g[np.sort(unicas)]


def lineal(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def pintar(pintura, p, normales, material):
    """Pintura para los modelos que vienen sin texturas. `p` va de -0,5 a 0,5 en el eje largo."""
    ruido = np.sin(p[:, 0] * 61) * np.sin(p[:, 2] * 47) * np.sin(p[:, 1] * 83)
    if pintura == "pirata":
        c = np.tile([0.44, 0.42, 0.44], (len(p), 1)) * (1 + 0.08 * np.sign(ruido))[:, None]
        c[np.abs(p[:, 2] - 0.18) < 0.03] = [0.86, 0.36, 0.10]
        c[np.abs(p[:, 2] + 0.22) < 0.05] = [0.80, 0.32, 0.09]
        c[p[:, 2] > 0.44] = [0.62, 0.20, 0.10]
        c[p[:, 2] < -0.47] = [1.0, 0.62, 0.25]
    elif pintura == "acorazado":
        c = np.tile([0.66, 0.67, 0.70], (len(p), 1)) * (1 + 0.08 * np.sign(ruido))[:, None]
        c[(np.abs(p[:, 0]) < 0.018) & (normales[:, 1] > 0.3)] = [0.80, 0.62, 0.25]
        c[np.abs(p[:, 0]) > 0.24] = [0.30, 0.36, 0.46]
        c[np.abs(p[:, 2] - 0.30) < 0.02] = [0.80, 0.62, 0.25]
        c[p[:, 1] > 0.075] = [0.46, 0.52, 0.60]
        c[p[:, 2] < -0.48] = [0.45, 0.85, 1.0]
    elif pintura == "crucero":
        c = np.tile([0.50, 0.54, 0.62], (len(p), 1)) * (1 + 0.06 * np.sign(ruido))[:, None]
        c[np.abs(p[:, 0]) < 0.012] = [0.20, 0.42, 0.72]
        c[(np.abs(np.mod(p[:, 1] * 26, 1) - 0.5) < 0.1) & (np.abs(normales[:, 0]) > 0.5)] = [0.75, 0.92, 1.0]
        c[p[:, 2] > 0.36] *= 0.8
        c[p[:, 2] < -0.475] = [0.45, 0.85, 1.0]
    else:
        tonos = np.array([[0.62, 0.66, 0.72], [0.55, 0.60, 0.68], [0.36, 0.42, 0.52], [0.78, 0.80, 0.84]])
        c = tonos[material % 4] * (1 + 0.14 * np.sign(ruido))[:, None]
        c[np.abs(np.mod(p[:, 1] * 24, 1) - 0.5) < 0.07] = [1.0, 0.82, 0.45]
    return np.clip(c, 0, 1)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("obj"); a.add_argument("glb")
    a.add_argument("--caras", type=int, default=6000)
    a.add_argument("--texturas"); a.add_argument("--pintura", default="estacion")
    a.add_argument("--frente", default="+z", help="hacia dónde mira el morro en el original")
    a.add_argument("--quitar", nargs="*", default=[], help="materiales que no son de la nave (un suelo, un fondo)")
    a.add_argument("--brillo", type=float, default=1, help="aclara las texturas oscuras")
    a.add_argument("--arriba", default="+y")
    o = a.parse_args()
    ruta = pathlib.Path(o.obj)
    v, vt, f, ft, fm, nombres = leer_obj(ruta)

    queda = ~np.isin(fm, [nombres.index(n) for n in o.quitar])
    f, ft, fm = f[queda], ft[queda], fm[queda]

    eje = lambda s: np.eye(3)["xyz".index(s[1])] * (1 if s[0] == "+" else -1)
    y, z = eje(o.arriba), eje(o.frente)
    v = v @ np.stack([np.cross(y, z), y, z]).T
    lo, hi = v[np.unique(f)].min(0), v[np.unique(f)].max(0)
    v = (v - (lo + hi) / 2) / (hi - lo).max()

    # Muestras de color: el centro y los puntos medios de cada cara.
    pesos = np.array([[1 / 3] * 3, [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]])
    puntos = np.einsum("kj,fjd->kfd", pesos, v[f]).reshape(-1, 3)
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    n = np.tile(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12), (len(pesos), 1))
    mat = np.tile(fm, len(pesos))
    color = lineal(pintar(o.pintura, puntos, n, mat)) if not o.texturas else np.full((len(puntos), 3), 0.4)
    if o.texturas:
        for i, nombre in enumerate(nombres):
            caras = np.where(fm == i)[0]
            t = textura_de(nombre, ruta.with_suffix(".mtl"), o.texturas) if len(caras) else None
            if t is None:
                liso = np.array(color_liso(nombre, ruta.with_suffix(".mtl")))
                for k in range(len(pesos)):
                    color[k * len(f) + caras] = liso if liso.max() > 0.9 else liso * o.brillo
                continue
            img = lineal(np.asarray(Image.open(t).convert("RGB").resize((256, 256), Image.BOX)) / 255)
            uv = np.mod(np.einsum("kj,fjd->kfd", pesos, vt[ft[caras]]), 1)
            muestra = o.brillo * img[((1 - uv[..., 1]) * 255).astype(int), (uv[..., 0] * 255).astype(int)]
            for k in range(len(pesos)):
                color[k * len(f) + caras] = muestra[k]

    # Simplificar. Un modelo hecho de miles de piezas sueltas se resiste: se quitan las más
    # pequeñas y se sueldan los vértices cada vez más separados hasta llegar al número de caras.
    for tol in (1e-5, 1e-3, 2e-3, 3e-3, 4e-3, 5e-3, 6.5e-3, 8e-3, 1e-2, 1.3e-2):
        w, g = soldar(v, f, tol, minimo=0 if tol < 1e-4 else 0.02)
        if len(g) > o.caras:
            w, g = fast_simplification.simplify(w.astype(np.float32), g.astype(np.int32), target_count=o.caras, agg=7)
        if len(g) <= o.caras * 1.1:
            break
    usados, g = np.unique(g, return_inverse=True)
    w, g = w[usados], g.reshape(-1, 3)
    # Un color por cara (la media de lo que tenía cerca): cantos nítidos, sin emborronar.
    centro = w[g].mean(1)
    d, cerca = cKDTree(puntos).query(centro, k=6)
    cc = color[cerca].mean(1)
    pos = np.round(w[g].reshape(-1, 3) * 2 * 32767).astype(np.int16)
    rgb = np.repeat(np.round(np.clip(cc, 0, 1) * 255).astype(np.uint8), 3, axis=0)
    # Se comparten los vértices que coinciden en sitio y color.
    todo = np.hstack([pos.astype(np.int32), rgb.astype(np.int32)])
    unicos, indice = np.unique(todo, axis=0, return_inverse=True)
    P = np.zeros((len(unicos), 4), np.int16); P[:, :3] = unicos[:, :3]
    C = np.full((len(unicos), 4), 255, np.uint8); C[:, :3] = unicos[:, 3:]
    I = indice.reshape(-1).astype(np.uint16 if len(unicos) < 65535 else np.uint32)

    trozos, vistas = b"", []
    for datos, destino, paso in ((P, 34962, 8), (C, 34962, 4), (I, 34963, None)):
        b = datos.tobytes(); b += b"\0" * (-len(b) % 4)
        vistas.append({"buffer": 0, "byteOffset": len(trozos), "byteLength": len(b), "target": destino, **({"byteStride": paso} if paso else {})})
        trozos += b
    js = {
        "asset": {"version": "2.0", "generator": "nova-command/tools/modelos"},
        "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "scale": [0.5, 0.5, 0.5]}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "COLOR_0": 1}, "indices": 2, "material": 0}]}],
        "materials": [{"pbrMetallicRoughness": {"metallicFactor": 0.2, "roughnessFactor": 0.65}, "doubleSided": True}],
        "buffers": [{"byteLength": len(trozos)}], "bufferViews": vistas,
        "accessors": [
            {"bufferView": 0, "componentType": 5122, "normalized": True, "count": len(P), "type": "VEC3", "min": (P[:, :3].min(0) / 32767).tolist(), "max": (P[:, :3].max(0) / 32767).tolist()},
            {"bufferView": 1, "componentType": 5121, "normalized": True, "count": len(C), "type": "VEC4"},
            {"bufferView": 2, "componentType": 5123 if I.dtype == np.uint16 else 5125, "count": len(I), "type": "SCALAR"},
        ],
    }
    j = json.dumps(js, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    pathlib.Path(o.glb).write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(j) + len(trozos)) + struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(trozos), 0x4E4942) + trozos)
    print(f"{ruta.name}: {len(f)} -> {len(g)} caras (soldado a {tol}), medidas {np.round(hi - lo, 2)}, {pathlib.Path(o.glb).stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
