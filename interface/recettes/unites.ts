// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Densités en degrés Plato, la seule unité que Densitron affiche. Le moteur calcule en densité spécifique (1,054) ;
// ces deux fonctions font le passage, avec le polynôme de l'ASBC et son inverse.

import { isMass, isVolume, toGrams, toLiters } from "#adapters";
import type { AjoutDivers, RecetteBeerJson } from "./beerjson.ts";

/** °P d'un moût de densité spécifique `sg` (ASBC, polynôme du troisième degré). */
export const platoDepuisSg = (sg: number): number => -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg;

/** Densité spécifique d'un moût à `p` °P (inverse usuel, à 0,0005 près sur 0 à 30 °P). */
export const sgDepuisPlato = (p: number): number => 1 + p / (258.6 - (p / 258.2) * 227.1);

// ── Les divers en unités de l'appli (ticket n° 55) ────────────────────────────────────────────────────────────────
// Un fichier venu d'ailleurs peut mesurer un divers en cuillères, en tasses, en onces ou en livres. L'appli affiche et
// écrit des millilitres et des grammes : la quantité se convertit à l'import et à l'ouverture dans l'éditeur, pour que
// le chiffre montré et le chiffre saisi soient dans l'unité du fichier.

/** Les unités que Densitron garde telles quelles : le système métrique, et les nombres (sachets, unités…). */
const UNITES_METRIQUES = new Set(["ml", "l", "mg", "g", "kg"]);
const arrondiDixieme = (v: number) => Math.round(v * 10) / 10;

/** La recette, avec ses divers mesurés hors du système métrique passés en millilitres (volumes) ou en grammes (masses). */
export function diversEnUnitesDeLAppli(recette: RecetteBeerJson): RecetteBeerJson {
  const divers = recette.ingredients.miscellaneous_additions;
  if (!divers?.some((d) => aConvertir(d.amount))) return recette;
  return {
    ...recette,
    ingredients: {
      ...recette.ingredients,
      miscellaneous_additions: divers.map((d) => {
        if (!aConvertir(d.amount)) return d;
        const a = d.amount as never;
        const amount = isMass(a) ? { unit: "g", value: arrondiDixieme(toGrams(a)) } : { unit: "ml", value: arrondiDixieme(toLiters(a) * 1000) };
        return { ...d, amount } as AjoutDivers;
      }),
    },
  };
}

const aConvertir = (a: AjoutDivers["amount"]): boolean => {
  const m = a as { unit: string };
  return !UNITES_METRIQUES.has(m.unit) && (isMass(a as never) || isVolume(a as never));
};
