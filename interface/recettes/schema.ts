// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le contrôle d'un fichier recette par le schéma officiel BeerJSON, avant de l'enregistrer.
//
// Le validateur est compilé d'avance (outils/generer-validateur.ts) : l'appli ne fabrique aucun code à la volée, ce
// que sa politique de sécurité interdit. Il juge comme `#validate`, le validateur du moteur, et un test le vérifie.

import valider, { type ErreurAjv } from "./schema/valider-beerjson.genere.js";

export type Verdict = { valide: true } | { valide: false; message: string };

// Les mots-clés qui disent seulement qu'une erreur plus précise existe plus bas.
const COMBINAISONS = new Set(["anyOf", "oneOf", "allOf", "if", "not"]);
const RANG = ["required", "additionalProperties", "enum", "const", "type"];

const guillemets = (v: unknown) => `« ${String(v)} »`;

/** L'erreur la plus parlante, en français : l'endroit du fichier, puis ce qui ne va pas. */
export function decrireErreur(erreurs: ErreurAjv[]): string {
  const precises = erreurs.filter((e) => !COMBINAISONS.has(e.keyword));
  const choix = precises.length > 0 ? precises : erreurs;
  const rang = (e: ErreurAjv) => (RANG.includes(e.keyword) ? RANG.indexOf(e.keyword) : RANG.length);
  const profondeur = (e: ErreurAjv) => e.instancePath.split("/").length;
  const e = [...choix].sort((a, b) => profondeur(b) - profondeur(a) || rang(a) - rang(b))[0];
  if (!e) return "le fichier ne passe pas le schéma BeerJSON.";
  const ou = e.instancePath || "/";
  const p = e.params;
  switch (e.keyword) {
    case "required": return `${ou} : il manque ${guillemets(p.missingProperty)}.`;
    case "additionalProperties": return `${ou} : ${guillemets(p.additionalProperty)} n’existe pas en BeerJSON.`;
    case "enum": return `${ou} : valeur refusée ; valeurs permises : ${(p.allowedValues as unknown[]).map(guillemets).join(", ")}.`;
    case "type": return `${ou} : ${guillemets(p.type)} attendu.`;
    case "minimum": case "exclusiveMinimum": return `${ou} : valeur trop petite (limite ${String(p.limit)}).`;
    case "maximum": case "exclusiveMaximum": return `${ou} : valeur trop grande (limite ${String(p.limit)}).`;
    case "minItems": return `${ou} : liste trop courte.`;
    case "minLength": return `${ou} : texte vide.`;
    default: return `${ou} : refusé par le schéma (${e.keyword}).`;
  }
}

/** Le contenu d'un fichier BeerJSON (déjà lu en objet) passe-t-il le schéma officiel ? */
export function verifierSchema(contenu: unknown): Verdict {
  if (valider(contenu)) return { valide: true };
  return { valide: false, message: decrireErreur(valider.errors ?? []) };
}
