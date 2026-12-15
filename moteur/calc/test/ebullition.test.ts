// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le point d'ébullition en entrée du calcul de l'amertume (`boiling_point_c`), au lieu de 100 °C en dur. Essai neuf de
// Densitron (ticket n° 98) : la modification est notée dans moteur/LISEZMOI.md.

import { describe, it } from "node:test";
import { expect } from "../../essais/attendre.ts";
import { computeIbu } from "../src/ibu.ts";
import type { IbuInput } from "#types";

const base = (hop: IbuInput["hops"][0], plus: Partial<IbuInput> = {}): IbuInput => ({ og: 1.05, batch_size_l: 20, hops: [hop], ...plus });
const ibu = (hop: IbuInput["hops"][0], plus: Partial<IbuInput> = {}) => computeIbu(base(hop, plus)).total_ibu;

/** Malowicki, à la main : la part isomérisée à une température et une durée données. */
function malowicki(tempC: number, t: number): number {
  const T = tempC + 273.15;
  const k1 = 7.9e11 * Math.exp(-11858 / T), k2 = 4.1e12 * Math.exp(-12994 / T);
  return (k1 / (k1 - k2)) * (Math.exp(-k2 * t) - Math.exp(-k1 * t));
}

describe("computeIbu : le point d'ébullition", () => {
  it("à 100 °C, rien ne change, refroidissement compris", () => {
    for (const method of ["Tinseth", "Rager"] as const) {
      for (const post_boil_minutes_to_80c of [0, 30]) {
        for (const hop of [
          { amount_g: 30, alpha_acid_pct: 10, time_min: 60 },
          { amount_g: 30, alpha_acid_pct: 10, time_min: 0 },
          { amount_g: 30, alpha_acid_pct: 10, time_min: 20, temperature_c: 80 },
        ]) {
          const sans = computeIbu(base(hop, { method, post_boil_minutes_to_80c }));
          expect(computeIbu(base(hop, { method, post_boil_minutes_to_80c, boiling_point_c: 100 }))).toEqual(sans);
        }
      }
    }
  });

  it("sous 100 °C, Tinseth et Rager se corrigent par le rapport de Malowicki à durée égale", () => {
    for (const method of ["Tinseth", "Rager"] as const) {
      for (const t of [5, 15, 60, 90]) {
        const hop = { amount_g: 30, alpha_acid_pct: 10, time_min: t };
        const rapport = ibu(hop, { method, boiling_point_c: 96.7 }) / ibu(hop, { method });
        expect(rapport).toBeCloseTo(malowicki(96.7, t) / malowicki(100, t), 9);
      }
    }
  });

  it("un hopstand garde sa propre température, et un houblon au point d'ébullition ou au-dessus compte comme à l'ébullition", () => {
    const stand = { amount_g: 30, alpha_acid_pct: 10, time_min: 20, temperature_c: 80 };
    expect(ibu(stand, { boiling_point_c: 90 })).toBe(ibu(stand));
    const bouillant = { amount_g: 30, alpha_acid_pct: 10, time_min: 20 };
    expect(ibu({ ...bouillant, temperature_c: 96.7 }, { boiling_point_c: 96.7 })).toBe(ibu(bouillant, { boiling_point_c: 96.7 }));
  });

  it("le refroidissement part du point d'ébullition", () => {
    const flameout = { amount_g: 30, alpha_acid_pct: 10, time_min: 0 };
    const a100 = ibu(flameout, { post_boil_minutes_to_80c: 30 });
    const a967 = ibu(flameout, { post_boil_minutes_to_80c: 30, boiling_point_c: 96.7 });
    expect(a100).toBeGreaterThan(0);
    expect(a967).toBeLessThan(a100);
    expect(a967).toBeGreaterThan(0);
  });
});
