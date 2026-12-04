// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les chiffres des styles BJCP 2021 (« vital statistics ») : DI, DF, amertume, couleur et alcool. Les styles du
// prototype ; le catalogue complet viendra avec les réglages (étape 7). Le BJCP donne les densités en densité
// spécifique et la couleur en SRM : on les garde ainsi, et on en tire °P et EBC.

import type { RecetteBeerJson } from "./beerjson.ts";
import { codeStyle } from "./eau.ts";
import { platoDepuisSg } from "./unites.ts";

type Plage = readonly [number, number];
export interface StyleBjcp {
  code: string;
  nom: string;
  categorie: string;
  og: Plage;
  fg: Plage;
  ibu: Plage;
  srm: Plage;
  abv: Plage;
}

const CATEGORIES: Record<number, string> = {
  4: "Pale Malty European Lager", 5: "Pale Bitter European Beer", 10: "German Wheat Beer", 16: "Dark British Beer",
  18: "Pale American Ale", 21: "IPA", 22: "Strong American Ale", 25: "Strong Belgian Ale",
};
const s = (code: string, nom: string, og: Plage, fg: Plage, ibu: Plage, srm: Plage, abv: Plage): StyleBjcp =>
  ({ code, nom, categorie: CATEGORIES[parseInt(code, 10)] ?? "", og, fg, ibu, srm, abv });

export const STYLES: StyleBjcp[] = [
  s("4A", "Munich Helles", [1.044, 1.048], [1.006, 1.012], [16, 22], [3, 5], [4.7, 5.4]),
  s("5D", "German Pils", [1.044, 1.05], [1.008, 1.013], [22, 40], [2, 4], [4.4, 5.2]),
  s("10A", "Weissbier", [1.044, 1.053], [1.008, 1.014], [8, 15], [2, 6], [4.3, 5.6]),
  s("16B", "Oatmeal Stout", [1.045, 1.065], [1.01, 1.018], [25, 40], [22, 40], [4.2, 5.9]),
  s("18A", "Blonde Ale", [1.038, 1.054], [1.008, 1.013], [15, 28], [3, 6], [3.8, 5.5]),
  s("18B", "American Pale Ale", [1.045, 1.06], [1.01, 1.015], [30, 50], [5, 10], [4.5, 6.2]),
  s("21A", "American IPA", [1.056, 1.07], [1.008, 1.014], [40, 70], [6, 14], [5.5, 7.5]),
  s("21C", "Hazy IPA", [1.06, 1.085], [1.01, 1.015], [25, 60], [3, 7], [6, 9]),
  s("22A", "Double IPA", [1.065, 1.085], [1.008, 1.018], [60, 100], [6, 14], [7.5, 10]),
  s("25B", "Saison", [1.048, 1.065], [1.002, 1.008], [20, 35], [5, 14], [5, 7]),
];

/** Les plages d'un style dans les unités de Densitron : °P, IBU, EBC, % vol. */
export interface PlagesStyle { di: Plage; df: Plage; ibu: Plage; ebc: Plage; abv: Plage }
export function plagesDe(st: StyleBjcp): PlagesStyle {
  const p = (x: Plage): Plage => [platoDepuisSg(x[0]), platoDepuisSg(x[1])];
  return { di: p(st.og), df: p(st.fg), ibu: st.ibu, ebc: [st.srm[0] * 1.97, st.srm[1] * 1.97], abv: st.abv };
}

/** Le style de la recette, s'il est dans la liste. */
export function styleDe(recette: RecetteBeerJson): StyleBjcp | null {
  const code = codeStyle(recette);
  return (code && STYLES.find((x) => x.code === code)) || null;
}

/** Le style tel que BeerJSON l'écrit dans une recette (RecipeStyleType). */
export function styleBeerJson(st: StyleBjcp): NonNullable<RecetteBeerJson["style"]> {
  // Les plages ne s'écrivent pas dans la recette : le RecipeStyleType de BeerJSON n'en a pas.
  return {
    name: st.nom,
    category: st.categorie,
    category_number: parseInt(st.code, 10),
    style_letter: st.code.replace(/^\d+/, ""),
    style_guide: "BJCP 2021",
    type: "beer",
  };
}
