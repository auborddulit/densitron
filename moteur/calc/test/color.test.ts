import { describe, it } from "node:test";
import { expect } from "../../essais/attendre.ts";
import { computeColor } from "../src/color.ts";

describe("computeColor — Morey", () => {
  it("computes a textbook example: 5 kg pale malt @ 4 SRM, 19 L → ~6.1 SRM", () => {
    const out = computeColor({
      batch_size_l: 19,
      fermentables: [{ name: "Pale", mass_kg: 5, color_srm: 4 }],
    });
    // 5 kg = 11.023 lb; 19 L = 5.019 gal; 4 SRM = (4 + 0.76) / 1.3546 = 3.514 °L
    // MCU = 11.023 × 3.514 / 5.019 = 7.72
    // SRM = 1.4922 × 7.72^0.6859 = 1.4922 × 4.062 = 6.06
    expect(out.method).toBe("Morey");
    expect(out.mcu).toBeCloseTo(7.72, 1);
    expect(out.srm).toBeCloseTo(6.06, 1);
    expect(out.ebc).toBeCloseTo(out.srm * 1.97, 4);
  });

  it("sums multiple grains correctly", () => {
    const single = computeColor({
      batch_size_l: 20,
      fermentables: [{ mass_kg: 5, color_srm: 4 }, { mass_kg: 0.5, color_srm: 60 }],
    });
    const split = computeColor({
      batch_size_l: 20,
      fermentables: [
        { mass_kg: 2.5, color_srm: 4 },
        { mass_kg: 2.5, color_srm: 4 },
        { mass_kg: 0.5, color_srm: 60 },
      ],
    });
    expect(single.mcu).toBeCloseTo(split.mcu, 6);
    expect(single.srm).toBeCloseTo(split.srm, 6);
  });

  it("more dark malt → darker beer (monotonicity)", () => {
    const lighter = computeColor({
      batch_size_l: 20,
      fermentables: [{ mass_kg: 5, color_srm: 4 }, { mass_kg: 0.1, color_srm: 200 }],
    });
    const darker = computeColor({
      batch_size_l: 20,
      fermentables: [{ mass_kg: 5, color_srm: 4 }, { mass_kg: 0.5, color_srm: 200 }],
    });
    expect(darker.srm).toBeGreaterThan(lighter.srm);
  });

  it("rejects unimplemented methods", () => {
    expect(() =>
      computeColor({
        method: "Mosher",
        batch_size_l: 20,
        fermentables: [{ mass_kg: 5, color_srm: 4 }],
      }),
    ).toThrow(/not implemented/);
  });
});

describe("computeColor — Daniels", () => {
  it("uses the linear fit for amber-to-dark bills", () => {
    // 5 kg pale + 1 kg crystal-60, 19 L:
    //   4 SRM = 3.514 °L, 60 SRM = 44.855 °L
    //   (5 kg × 2.2046 × 3.514) + (1 kg × 2.2046 × 44.855) = 137.62 °L·lb
    //   batch_gal = 19 × 0.26417 = 5.019 → MCU ≈ 27.42
    //   SRM (Daniels) = 0.2 × 27.42 + 8.4 ≈ 13.88
    const out = computeColor({
      method: "Daniels",
      batch_size_l: 19,
      fermentables: [
        { mass_kg: 5, color_srm: 4 },
        { mass_kg: 1, color_srm: 60 },
      ],
    });
    expect(out.method).toBe("Daniels");
    expect(out.mcu).toBeCloseTo(27.42, 1);
    expect(out.srm).toBeCloseTo(13.88, 1);
  });

  it("falls back to Morey under tiny MCU to avoid the 8.4 SRM floor", () => {
    const morey = computeColor({
      batch_size_l: 20,
      fermentables: [{ mass_kg: 0.05, color_srm: 1 }],
    });
    const daniels = computeColor({
      method: "Daniels",
      batch_size_l: 20,
      fermentables: [{ mass_kg: 0.05, color_srm: 1 }],
    });
    expect(daniels.srm).toBeCloseTo(morey.srm, 4);
  });

  it("returns SRM 0 instead of Infinity when batch_size_l is 0", () => {
    const out = computeColor({
      method: "Daniels",
      batch_size_l: 0,
      fermentables: [{ mass_kg: 5, color_srm: 4 }],
    });
    expect(out.srm).toBe(0);
    expect(out.mcu).toBe(0);
    expect(Number.isFinite(out.srm)).toBe(true);
  });

  it("monotonic in MCU like Morey", () => {
    const lighter = computeColor({
      method: "Daniels",
      batch_size_l: 20,
      fermentables: [{ mass_kg: 5, color_srm: 4 }, { mass_kg: 0.5, color_srm: 60 }],
    });
    const darker = computeColor({
      method: "Daniels",
      batch_size_l: 20,
      fermentables: [{ mass_kg: 5, color_srm: 4 }, { mass_kg: 1.5, color_srm: 60 }],
    });
    expect(darker.srm).toBeGreaterThan(lighter.srm);
  });
});
