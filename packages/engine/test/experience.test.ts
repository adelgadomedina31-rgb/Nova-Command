import { describe, expect, it } from "vitest";
import { OFFICER_MAX_LEVEL, PILOT_MAX_LEVEL, academyCap, addXp, officerRank, xpForLevel, xpForStar } from "../src/index";

describe("experiencia", () => {
  it("cada estrella cuesta un 35 % más que la anterior", () => {
    expect(xpForStar(0, 2) / xpForStar(0, 1)).toBeCloseTo(1.35);
    expect(xpForStar(1, 1) / xpForStar(0, 6)).toBeCloseTo(1.35);
  });
  it("6 estrellas suben un nivel", () => {
    const e = addXp({ level: 0, stars: 0, xp: 0 }, xpForLevel(0), OFFICER_MAX_LEVEL);
    expect(e.level).toBe(1);
    expect(e.stars).toBe(0);
    expect(e.xp).toBeCloseTo(0);
  });
  it("una estrella a medias no cuenta", () => {
    const e = addXp({ level: 2, stars: 3, xp: 0 }, xpForStar(2, 4) * 0.5, OFFICER_MAX_LEVEL);
    expect(e).toMatchObject({ level: 2, stars: 3 });
  });
  it("los pilotos se quedan en el nivel 5 con 6 estrellas", () => {
    const e = addXp({ level: 0, stars: 0, xp: 0 }, 1e12, PILOT_MAX_LEVEL);
    expect(e).toEqual({ level: PILOT_MAX_LEVEL, stars: 6, xp: 0 });
  });
  it("llegar a Élite es raro: cuesta mucho más que los primeros niveles", () => {
    expect(xpForLevel(4) / xpForLevel(0)).toBeGreaterThan(1000);
  });
  it("el rango sale del nivel", () => {
    expect(officerRank(0)).toBe("Líder de escuadrón");
    expect(officerRank(3)).toBe("Capitán");
    expect(officerRank(8)).toBe("Almirante");
    expect(officerRank(10)).toBe("Mariscal");
  });
  it("la academia tiene tope", () => {
    expect(academyCap("piloto", 10)).toBe(2);
    expect(academyCap("oficial", 5)).toBe(2);
    expect(academyCap("oficial", 12)).toBe(4);
  });
});
