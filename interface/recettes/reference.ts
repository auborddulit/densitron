// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'eau de départ d'une recette et le choix de son matériel. Sans matériel ni eau choisis, rien n'est inventé : la
// fiche dit ce qui manque (décidé le 3 décembre 2026 : plus de matériel ni d'eau d'exemple).
// BeerJSON ne relie pas une recette à un matériel ; Densitron prend le plus petit dont le fermenteur contient le lot.

import { toLiters } from "#adapters";
import type { MaterielBeerJson, RecetteBeerJson } from "./beerjson.ts";
import type { Ions } from "./eau.ts";

export interface EauDepart {
  nom: string;
  source: string;
  ions: Ions;
  /** Les prélèvements Hub'eau d'où elle vient (deux ans, du plus ancien au plus récent) ; absent pour une analyse saisie. */
  historique?: PrelevementEau[];
  /** Ce qui a été repris de l'historique : le dernier résultat de chaque ion, ou leur moyenne. */
  base?: "dernier" | "moyenne";
}

/** Un prélèvement du contrôle sanitaire : sa date (AAAA-MM-JJ) et les ions analysés ce jour-là, en mg/L. */
export interface PrelevementEau { date: string; ions: Partial<Ions> }
/** Le plus petit matériel dont le fermenteur contient le lot ; à défaut, le plus grand. */
export function choisirMateriel(recette: RecetteBeerJson, materiels: MaterielBeerJson[] = []): MaterielBeerJson | null {
  const V = toLiters(recette.batch_size);
  const contenance = (m: MaterielBeerJson) => {
    const f = m.equipment_items.find((e) => e.form === "Fermenter");
    return f ? toLiters(f.maximum_volume) : Infinity;
  };
  const tries = [...materiels].sort((a, b) => contenance(a) - contenance(b));
  return tries.find((m) => contenance(m) >= V) ?? tries.at(-1) ?? null;
}

/** L'eau de départ d'une recette : celle de son fichier (water_additions), sinon votre eau (réglages), sinon aucune. */
export function eauDepart(recette: RecetteBeerJson, parDefaut: EauDepart | null = null): EauDepart | null {
  const w = recette.ingredients.water_additions?.[0];
  if (!w) return parDefaut;
  return {
    nom: w.name,
    source: "Eau du fichier de la recette.",
    ions: { ca: w.calcium.value, mg: w.magnesium.value, na: w.sodium.value, so4: w.sulfate.value, cl: w.chloride.value, hco3: w.bicarbonate.value },
  };
}
