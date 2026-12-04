// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La conversion d'une couleur vers le SRM (toSrm), pour les fichiers BeerJSON écrits en degrés Lovibond par d'autres
// logiciels, et son inverse (srmToLovibond), par laquelle la couleur de chaque malt entre en Lovibond dans les formules
// de Morey et de Daniels. Essai neuf de Densitron : les deux corrections sont notées dans moteur/LISEZMOI.md.

import { describe, it } from "node:test";
import { expect } from "../../essais/attendre.ts";
import { computeColor, srmToLovibond } from "#calc";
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

describe("srmToLovibond : la couleur d'un malt, du SRM au Lovibond", () => {
  it("suit °L = (SRM + 0,76) ÷ 1,3546", () => {
    expect(srmToLovibond(12.786)).toBeCloseTo(10, 4);
    expect(srmToLovibond(53.424)).toBeCloseTo(40, 4);
    expect(srmToLovibond(2)).toBeCloseTo(2.0375, 4);
  });

  it("convertir dans un sens puis dans l'autre redonne la valeur de départ", () => {
    for (const srm of [0, 0.5, 2, 3.05, 12.7, 60, 456.85, 660]) {
      expect(toSrm({ unit: "Lovi", value: srmToLovibond(srm) })).toBeCloseTo(srm, 9);
    }
    for (const lovibond of [0, 1.6, 2, 10, 40, 60, 500]) {
      expect(srmToLovibond(toSrm({ unit: "Lovi", value: lovibond }))).toBeCloseTo(lovibond, 9);
    }
  });

  it("un sucre sans couleur reste à 0 °L, et ne colore pas la bière", () => {
    expect(srmToLovibond(0)).toBe(0);
    const sucre = { mass_kg: 5, color_srm: 0 };
    const pils = { mass_kg: 4, color_srm: 2 };
    for (const method of ["Morey", "Daniels"] as const) {
      expect(computeColor({ method, batch_size_l: 20, fermentables: [sucre] }).ebc).toBe(0);
      const sans = computeColor({ method, batch_size_l: 20, fermentables: [pils] });
      const avec = computeColor({ method, batch_size_l: 20, fermentables: [pils, sucre] });
      expect(avec.ebc).toBeCloseTo(sans.ebc, 9);
    }
  });

  it("Morey et Daniels reçoivent du Lovibond : 5 kg à 10 °L dans 19 L font 21,96 MCU", () => {
    const malt = { mass_kg: 5, color_srm: toSrm({ unit: "Lovi", value: 10 }) };
    for (const method of ["Morey", "Daniels"] as const) {
      const { mcu } = computeColor({ method, batch_size_l: 19, fermentables: [malt] });
      expect(mcu).toBeCloseTo(21.96, 2);
    }
  });
});
