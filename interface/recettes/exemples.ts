// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les recettes d'exemple livrées avec le moteur. Elles remplissent la liste
// tant que la connexion au Nextcloud n'existe pas (phase 2 de la feuille de route).

/// <reference types="vite/client" />

import type { RecetteBeerJson } from "./beerjson.ts";
import { enFrancais } from "./exemples-fr.ts";
import { lireRecettes } from "./lecture.ts";

const fichiers = import.meta.glob<string>("../../moteur/exemples/*.beerjson", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Une recette et le nom du fichier dont elle vient. */
export interface RecetteRangee {
  fichier: string;
  recette: RecetteBeerJson;
}

export const recettesExemples: RecetteRangee[] = Object.entries(fichiers)
  .flatMap(([chemin, texte]) => {
    const fichier = chemin.split("/").at(-1) ?? chemin;
    return lireRecettes(texte).map((recette) => ({ fichier, recette: enFrancais(fichier, recette) }));
  })
  .sort((a, b) => a.recette.name.localeCompare(b.recette.name, "fr", { sensitivity: "base" }));
