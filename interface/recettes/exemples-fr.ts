// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les notes des recettes d'exemple, en français (décidé le 3 décembre 2026). Le moteur garde ses fichiers d'origine,
// en anglais, pour qu'on puisse les comparer à ceux de Werb ; l'appli remplace leurs notes au chargement.

import type { RecetteBeerJson } from "./beerjson.ts";

interface NotesFr { notes?: string; houblons?: Record<string, string> }

export const NOTES_DES_EXEMPLES: Record<string, NotesFr> = {
  "cascade-pale-ale.beerjson": {
    notes: "Une American Pale Ale de référence, bien au centre du style BJCP 18B. Elle porte toutes les plages du style (densités, amertume, couleur, alcool), pour que les repères du style aient de quoi se comparer.",
  },
  "mosaic-smash-neipa.beerjson": {
    notes: "Brassage en sac (BIAB). Eau osmosée, avec 8 g de chlorure de calcium, 2 g de gypse, 1 g de sel d’Epsom et 1 g de sel fin à l’empâtage. Eau calculée par Brewfather : 16,95 L d’empâtage, 12,19 L de rinçage, 29,14 L en tout, 25,12 L avant ébullition à 1,051. Fermentation primaire à 29 °C pendant 4 jours (kveik). Carbonatation visée : 2,5 volumes.",
    houblons: { "Hopstand 10 min @ 80 °C — actual whirlpool, not boil": "Hopstand de 10 min à 80 °C, en tourbillon, hors ébullition." },
  },
  "oatmeal-stout.beerjson": {
    notes: "Un stout à l’avoine, torréfié et ample : le pendant sombre des recettes houblonnées. Flocons d’avoine pour le corps, malt chocolat et orge torréfiée pour la couleur et les notes de café, levure anglaise. Dans le style BJCP 16B, tout au bout sombre du nuancier.",
  },
  "west-coast-ipa.beerjson": {
    notes: "La recette vitrine : empâtage à paliers, ébullition complète puis houblonnage à cru, sels et clarifiant parmi les divers, un sucre à côté des malts de base, crystal et dextrine, et toutes les plages du style BJCP 21A (rapport amertume / densité compris).",
  },
};

/** La recette d'exemple avec ses notes en français ; une autre recette, ou un exemple sans note, reste tel quel. */
export function enFrancais(fichier: string, recette: RecetteBeerJson): RecetteBeerJson {
  const fr = NOTES_DES_EXEMPLES[fichier];
  if (!fr) return recette;
  const houblons = recette.ingredients.hop_additions?.map((h) => {
    const traduite = h.notes ? fr.houblons?.[h.notes] : undefined;
    return traduite ? { ...h, notes: traduite } : h;
  });
  return {
    ...recette,
    ...(fr.notes ? { notes: fr.notes } : {}),
    ingredients: { ...recette.ingredients, ...(houblons ? { hop_additions: houblons } : {}) },
  };
}
