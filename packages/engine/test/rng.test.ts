import { describe, expect, it } from "vitest";
import { createRng } from "../src/index";

describe("rng", () => {
  it("misma semilla, misma secuencia", () => {
    const a = createRng(123);
    const b = createRng(123);
    for (let i = 0; i < 100; i++) expect(a.next()).toBe(b.next());
  });
  it("semillas distintas dan secuencias distintas y valores en [0, 1)", () => {
    const a = createRng(1);
    const b = createRng(2);
    let same = 0;
    for (let i = 0; i < 100; i++) {
      const x = a.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      if (x === b.next()) same++;
    }
    expect(same).toBeLessThan(5);
  });
});
