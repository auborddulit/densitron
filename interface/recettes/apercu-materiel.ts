// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'aperçu en direct d'un matériel (liste de relecture, 3 décembre 2026) : pendant la saisie, ce qu'il donnerait pour
// une recette type, au volume du fermenteur. On voit tout de suite si les pertes saisies sont réalistes.

import { FERMENTESCIBLES } from "./catalogue.ts";
import { ajouterFermentescible, recetteVide } from "./edition.ts";
import { formaterLitres, formaterMasse, formaterNombre } from "./fiche.ts";
import type { ParametresMateriel } from "./materiel.ts";
import { calculerVolumes } from "./volumes.ts";

/** La recette type : du malt pâle, environ 220 g par litre, pour une bière vers 12 °P. */
const MALT_PAR_LITRE = 0.22;

export interface ApercuMateriel { titre: string; lignes: string[]; alertes: string[] }

/** `pointEbullition` : celui de la brasserie (Réglages › Avancé), comme pour les recettes (ticket n° 109). */
export function apercuDuMateriel(p: ParametresMateriel, pointEbullition: number): ApercuMateriel | null {
  const volume = p.volumeFermenteur ?? 0;
  if (!(volume > 0)) return null;
  const malt = FERMENTESCIBLES.find((f) => f.name === "Malt Pale Ale") ?? FERMENTESCIBLES[0]!;
  const kg = Math.round(volume * MALT_PAR_LITRE * 100) / 100;
  const base = recetteVide("Aperçu");
  const recette = ajouterFermentescible(malt, kg)({ ...base, batch_size: { unit: "l", value: volume } });
  const v = calculerVolumes(recette, p, pointEbullition);
  const nommer = (c: "empatage" | "chaudiere") => (c === "empatage" ? "La cuve d’empâtage-filtration" : "La chaudière");
  return {
    titre: `Pour ${formaterLitres(volume)} en fermenteur, avec ${formaterMasse(kg)} de malt pâle (une bière vers 12 °P) :`,
    lignes: [
      `${formaterLitres(v.eauEmpatage)} d’eau d’empâtage, ${formaterNombre(v.rapport, 1)} L/kg`,
      v.eauRincage > 0 ? `${formaterLitres(v.eauRincage)} d’eau de rinçage` : "pas de rinçage : l’empâtage suffit",
      `${formaterLitres(v.absorption)} absorbés par le grain`,
      `${formaterLitres(v.avantEbullition)} avant ébullition`,
      `${formaterLitres(v.evaporation)} évaporés pendant l’ébullition`,
    ],
    alertes: v.depassements.map((d) => `${nommer(d.cuve)} déborde : ${formaterLitres(d.volume)} pour ${formaterLitres(d.contenance)}.`),
  };
}
