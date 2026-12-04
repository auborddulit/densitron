// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La conversion d'une couleur vers le SRM (toSrm), pour les fichiers BeerJSON écrits en degrés Lovibond par d'autres
// logiciels. Essai neuf de Densitron : la correction est notée dans moteur/LISEZMOI.md.

import { describe, it } from "node:test";
import { expect } from "../../essais/attendre.ts";
import { computeColor } from "#calc";
import { toSrm } from "../src/index.ts";

describe("toSrm : la couleur en degrés Lovibond", () => {
  it("suit SRM = 1,3546 × °L − 0,76", () => {
    expect(toSrm({ unit: "Lovi", value: 2 })).toBeCloseTo(1.9492, 4);
    expect(toSrm({ unit: "Lovi", value: 60 })).toBeCloseTo(80.516, 3);
    expect(toSrm({ unit: "Lovi", value: 500 })).toBeCloseTo(676.54, 2);
  });

  it("ne descend jamais sous 0 : un sucre incolore reste à 0", () => {
    expect(toSrm({ unit: "Lovi", value: 0 })).toBe(0);
    expect(toSrm({ unit: "Lovi", value: 0.3 })).toBe(0);
  });

  it("laisse le SRM tel quel et divise l'EBC par 1,97", () => {
    expect(toSrm({ unit: "SRM", value: 12 })).toBe(12);
    expect(toSrm({ unit: "EBC", value: 19.7 })).toBeCloseTo(10, 6);
  });

  it("un sucre à 0 °L n'éclaircit pas la bière calculée", () => {
    const pils = { mass_kg: 4, color_srm: 2 };
    const sans = computeColor({ batch_size_l: 20, fermentables: [pils] });
    const avec = computeColor({ batch_size_l: 20, fermentables: [pils, { mass_kg: 5, color_srm: toSrm({ unit: "Lovi", value: 0 }) }] });
    expect(avec.srm).toBeCloseTo(sans.srm, 6);
  });
});
