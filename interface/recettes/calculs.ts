// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Tous les chiffres d'une recette, réunis : densités, volumes de l'empâtage (si l'on a un matériel), amertume et
// couleur. C'est ce que les écrans affichent ; chaque partie se calcule et se teste dans son propre fichier.

import { recipeToColorInput } from "#adapters";
import type { BeerJsonRecipe } from "#adapters";
import { computeColor } from "#calc";
import { calculerAmertume, REGLAGES_AMERTUME, type Amertume, type ReglagesAmertume } from "./amertume.ts";
import type { RecetteBeerJson } from "./beerjson.ts";
import { calculerDensites, type Densites } from "./densites.ts";
import type { ParametresMateriel } from "./materiel.ts";
import { calculerVolumes, type Volumes } from "./volumes.ts";

export interface ReglagesCalcul extends ReglagesAmertume {
  couleur: "Morey" | "Daniels";
}
export const REGLAGES_CALCUL: ReglagesCalcul = { ...REGLAGES_AMERTUME, couleur: "Morey" };

export interface CalculRecette {
  densites: Densites;
  volumes: Volumes | null;
  amertume: Amertume;
  couleur: { ebc: number; srm: number };
}

export function calculerRecette(recette: RecetteBeerJson, materiel: ParametresMateriel | null, reglages: ReglagesCalcul = REGLAGES_CALCUL): CalculRecette {
  const volumes = materiel ? calculerVolumes(recette, materiel, reglages.pointEbullition) : null;
  const densites = calculerDensites(recette, volumes?.avantEbullition ?? null);
  const amertume = calculerAmertume(recette, densites.sg.di, reglages);
  const c = computeColor({ ...recipeToColorInput(recette as unknown as BeerJsonRecipe), method: reglages.couleur });
  return { densites, volumes, amertume, couleur: { ebc: c.ebc, srm: c.srm } };
}
