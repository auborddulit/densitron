// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le choix d'un ingrédient, rangé en sections (liste de relecture, 3 décembre 2026) : d'abord ceux de vos recettes,
// puis les courants, puis le catalogue de Brewtarget, dont on ne montre qu'une partie tant qu'on ne cherche pas.

import type { RecetteBeerJson } from "./beerjson.ts";
import type { EntreeCatalogue } from "./editeur.ts";
import { sansAccents } from "./fiche.ts";
import type { QuoiAjouter } from "../navigation.ts";

/** Les noms des ingrédients de ce genre dans vos recettes, du plus employé au moins employé. */
export function ingredientsUtilises(recettes: Iterable<RecetteBeerJson>, quoi: QuoiAjouter): string[] {
  const compte = new Map<string, { nom: string; n: number }>();
  for (const r of recettes) {
    const i = r.ingredients;
    const noms = quoi === "fermentescible" ? i.fermentable_additions.map((x) => x.name)
      : quoi === "houblon" ? (i.hop_additions ?? []).map((x) => x.name)
      : quoi === "levure" ? (i.culture_additions ?? []).map((x) => x.name)
      : (i.miscellaneous_additions ?? []).map((x) => x.name);
    // Une recette compte une fois par ingrédient, même s'il y revient plusieurs fois.
    for (const nom of new Set(noms.map((n) => n.trim()).filter(Boolean))) {
      const k = sansAccents(nom);
      const x = compte.get(k) ?? { nom, n: 0 };
      x.n++;
      compte.set(k, x);
    }
  }
  return [...compte.values()].sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom, "fr")).map((x) => x.nom);
}

export interface SectionDuChoix { titre: string; entrees: EntreeCatalogue[]; autres: number }

/** Le catalogue montre ses premières entrées seulement, tant qu'on ne précise pas la recherche. */
export const MONTREES_DU_CATALOGUE = 60;

/**
 * Les sections du choix : « Dans vos recettes », « Courants », « Catalogue ». Une entrée n'apparaît qu'une fois ; une
 * recherche filtre les trois ; une section vide n'est pas rendue.
 */
export function sectionsDuChoix(liste: EntreeCatalogue[], courants: number, utilises: string[], recherche: string): SectionDuChoix[] {
  const q = sansAccents(recherche.trim());
  const garde = (x: EntreeCatalogue) => !q || sansAccents(x.entree.name).includes(q);
  const rang = new Map(utilises.map((n, i) => [sansAccents(n), i]));
  const dansVos = liste.filter((x) => rang.has(sansAccents(x.entree.name)) && garde(x))
    .sort((a, b) => rang.get(sansAccents(a.entree.name))! - rang.get(sansAccents(b.entree.name))!);
  const vus = new Set(dansVos.map((x) => x.entree));
  const courantes = liste.slice(0, courants).filter((x) => !vus.has(x.entree) && garde(x));
  const catalogue = liste.slice(courants).filter((x) => !vus.has(x.entree) && garde(x));
  return [
    { titre: "Dans vos recettes", entrees: dansVos, autres: 0 },
    { titre: "Courants", entrees: courantes, autres: 0 },
    { titre: "Catalogue de Brewtarget", entrees: catalogue.slice(0, MONTREES_DU_CATALOGUE), autres: Math.max(0, catalogue.length - MONTREES_DU_CATALOGUE) },
  ].filter((s) => s.entrees.length > 0);
}
