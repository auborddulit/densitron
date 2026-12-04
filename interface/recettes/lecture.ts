// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La lecture d'un fichier BeerJSON. Le schéma officiel se vérifie à l'enregistrement (fichiers.ts, schema.ts).

import type { BeerJsonFile } from "#adapters";
import type { RecetteBeerJson } from "./beerjson.ts";

/**
 * Lit le texte d'un fichier BeerJSON et en rend les recettes.
 * Le schéma officiel se vérifie à l'enregistrement : ici on vérifie seulement que le texte est du JSON et qu'il a la forme d'un fichier BeerJSON.
 */
export function lireRecettes(texte: string): RecetteBeerJson[] {
  let contenu: unknown;
  try {
    contenu = JSON.parse(texte);
  } catch {
    throw new Error("Ce fichier n'est pas du JSON lisible.");
  }
  const racine = (contenu as Partial<BeerJsonFile> | null)?.beerjson;
  if (!racine || typeof racine !== "object") {
    throw new Error("Ce fichier n'est pas un fichier BeerJSON : il lui manque la racine « beerjson ».");
  }
  return (racine.recipes ?? []) as unknown as RecetteBeerJson[];
}
