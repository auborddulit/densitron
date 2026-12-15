// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le volume sous le faux fond en entrée du calcul des volumes d'eau (`false_bottom_volume_l`). Essai neuf de Densitron
// (ticket n° 105) : la modification est notée dans moteur/LISEZMOI.md.

import { describe, it } from "node:test";
import { expect } from "../../essais/attendre.ts";
import { computeWater } from "../src/water.ts";
import type { WaterInput } from "#types";

// 115 kg de malt à 3 L/kg : 345 L d'eau sur le grain.
const base: WaterInput = {
  batch_size_l: 800,
  total_grain_kg: 115,
  boil_time_min: 60,
  mash_thickness_l_per_kg: 3,
  grain_absorption_l_per_kg: 1,
  mash_dead_space_l: 25,
  evaporation_rate_l_per_hour: 50,
  kettle_to_fermenter_loss_l: 0,
};

describe("computeWater, volume sous le faux fond", () => {
  it("l'eau d'empâtage remplit le faux fond et la perte en plus du grain : 345 + 100 + 25 = 470 L", () => {
    const out = computeWater({ ...base, false_bottom_volume_l: 100 });
    expect(out.mash_water_l).toBeCloseTo(470, 9);
  });

  it("le rinçage vaut 125 L de moins que sans faux fond, et l'eau totale ne change pas", () => {
    const avant = computeWater(base);
    const apres = computeWater({ ...base, false_bottom_volume_l: 100 });
    expect(apres.sparge_water_l).toBeCloseTo(avant.sparge_water_l - 125, 9);
    expect(apres.total_water_l).toBeCloseTo(avant.total_water_l, 9);
    // volume avant ébullition + absorption + perte
    expect(apres.total_water_l).toBeCloseTo(apres.pre_boil_volume_l + apres.grain_absorption_l + 25, 9);
  });

  it("à 0 L sous le faux fond, la perte passe de l'eau de rinçage à l'eau d'empâtage", () => {
    const avant = computeWater(base);
    const apres = computeWater({ ...base, false_bottom_volume_l: 0 });
    expect(apres.mash_water_l).toBeCloseTo(345 + 25, 9);
    expect(apres.sparge_water_l).toBeCloseTo(avant.sparge_water_l - 25, 9);
    expect(apres.total_water_l).toBeCloseTo(avant.total_water_l, 9);
  });

  it("sans le champ, le calcul reste celui de Werb ; les volumes de la chaudière ne bougent pas", () => {
    const sans = computeWater(base);
    expect(sans.mash_water_l).toBeCloseTo(345, 9);
    const avec = computeWater({ ...base, false_bottom_volume_l: 100 });
    expect(avec.pre_boil_volume_l).toBe(sans.pre_boil_volume_l);
    expect(avec.post_boil_volume_l).toBe(sans.post_boil_volume_l);
    expect(avec.grain_absorption_l).toBe(sans.grain_absorption_l);
  });

  it("en BIAB, le faux fond ne change rien : toute l'eau est déjà dans la cuve", () => {
    const biab = computeWater({ ...base, biab: true });
    expect(computeWater({ ...base, biab: true, false_bottom_volume_l: 100 })).toEqual(biab);
  });
});
