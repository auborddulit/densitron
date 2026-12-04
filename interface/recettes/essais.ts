// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce dont les essais de `interface/recettes/` ont besoin : les recettes d'exemple du moteur, lues sur le disque, un
// matériel fictif (le « Pilote 25 L » du prototype), au format BeerJSON, et le contexte des essais : deux matériels et
// une eau fictifs, passés comme le feraient vos réglages (l'appli n'a plus d'exemple, décidé le 3 décembre 2026).

import { readFileSync } from "node:fs";
import type { MaterielBeerJson, RecetteBeerJson } from "./beerjson.ts";
import type { EauDepart } from "./reference.ts";

export function exemple(nom: string): RecetteBeerJson {
  const texte = readFileSync(new URL(`../../moteur/exemples/${nom}.beerjson`, import.meta.url), "utf8");
  return structuredClone((JSON.parse(texte) as { beerjson: { recipes: RecetteBeerJson[] } }).beerjson.recipes[0]!);
}

/**
 * L'Oatmeal Stout d'exemple, avec 400 g d'orge torréfiée au lieu de 250 : 82 EBC, au-dessus de son style (79 EBC au
 * plus). L'exemple lui-même y est revenu (68 EBC) depuis que le moteur convertit la couleur des malts en Lovibond.
 */
export function stoutTropFonce(): RecetteBeerJson {
  const r = exemple("oatmeal-stout");
  const orge = r.ingredients.fermentable_additions.find((f) => f.name === "Roasted Barley")!;
  orge.amount = { unit: "kg", value: 0.4 };
  return r;
}

const l = (value: number) => ({ unit: "l" as const, value });
export const PILOTE: MaterielBeerJson = {
  name: "Pilote 25 L",
  equipment_items: [
    { name: "Cuve d’empâtage-filtration", form: "Mash Tun", maximum_volume: l(30), loss: l(1), grain_absorption_rate: { unit: "l/kg", value: 1 } },
    { name: "Chaudière", form: "Brew Kettle", maximum_volume: l(30), loss: l(1.2), boil_rate_per_hour: l(3) },
    { name: "Fermenteur", form: "Fermenter", maximum_volume: l(30), loss: l(0.5) },
  ],
};

/** Un fichier BeerJSON qui ne contient que cette recette. */
export const fichier = (recette: RecetteBeerJson) => ({ beerjson: { version: 1, recipes: [recette] } });

export const MATERIELS_ESSAI: MaterielBeerJson[] = [
  {
    name: "Pilote 25 L",
    equipment_items: [
      { name: "Cuve d’empâtage-filtration", form: "Mash Tun", maximum_volume: l(30), loss: l(1), grain_absorption_rate: { unit: "l/kg", value: 1 } },
      { name: "Chaudière", form: "Brew Kettle", maximum_volume: l(30), loss: l(1.2), boil_rate_per_hour: l(3) },
      { name: "Fermenteur", form: "Fermenter", maximum_volume: l(30), loss: l(0.5) },
    ],
  },
  {
    name: "Salle de brassage 10 hL",
    equipment_items: [
      { name: "Cuve d’empâtage-filtration", form: "Mash Tun", maximum_volume: l(1200), loss: l(40), grain_absorption_rate: { unit: "l/kg", value: 1 } },
      { name: "Chaudière-whirlpool", form: "Brew Kettle", maximum_volume: l(1300), loss: l(35), boil_rate_per_hour: l(50) },
      { name: "Fermenteur", form: "Fermenter", maximum_volume: l(1200), loss: l(20) },
    ],
  },
];

export const EAU_ESSAI: EauDepart = {
  nom: "Robinet · Val-Claire (00000)",
  source: "Eau d’essai, fictive.",
  ions: { ca: 92, mg: 8, na: 12, so4: 38, cl: 24, hco3: 268 },
};

/** Le contexte des essais : les deux matériels et l'eau d'essai, comme des réglages remplis. */
export const CONTEXTE_ESSAI = { materiels: MATERIELS_ESSAI, eauParDefaut: EAU_ESSAI };
