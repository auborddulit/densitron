// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Petit équivalent du `expect` de Vitest, bâti sur `node:assert`.
//
// Les tests du moteur viennent de Werb, qui les fait tourner avec Vitest.
// Densitron les lance avec `node --test`, sans bibliothèque de test : ce module
// fournit les seules assertions que ces tests emploient, avec le même sens que
// chez Vitest, pour que les fichiers de test restent identiques à ceux de Werb,
// à la ligne d'import près.

import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

type Constructeur = abstract new (...args: never[]) => unknown;

export interface Attente {
  toBe(attendu: unknown): void;
  toEqual(attendu: unknown): void;
  toMatchObject(attendu: object): void;
  toBeCloseTo(attendu: number, chiffres?: number): void;
  toBeGreaterThan(borne: number): void;
  toBeGreaterThanOrEqual(borne: number): void;
  toBeLessThan(borne: number): void;
  toBeLessThanOrEqual(borne: number): void;
  toBeNull(): void;
  toBeUndefined(): void;
  toBeDefined(): void;
  toContain(element: unknown): void;
  toHaveLength(longueur: number): void;
  toHaveProperty(chemin: string): void;
  toMatch(motif: RegExp | string): void;
  toThrow(attendu?: RegExp | string | Constructeur): void;
  readonly not: Attente;
}

/** Retire les propriétés `undefined`, comme le fait `toEqual` de Vitest. */
function sansIndefinis(valeur: unknown): unknown {
  if (Array.isArray(valeur)) return valeur.map(sansIndefinis);
  if (valeur !== null && typeof valeur === "object" && Object.getPrototypeOf(valeur) === Object.prototype) {
    const copie: Record<string, unknown> = {};
    for (const [cle, v] of Object.entries(valeur)) {
      if (v !== undefined) copie[cle] = sansIndefinis(v);
    }
    return copie;
  }
  return valeur;
}

/** Vrai si `objet` contient au moins les propriétés de `motif`, récursivement. */
function contientLeMotif(objet: unknown, motif: unknown): boolean {
  if (Array.isArray(motif)) {
    return Array.isArray(objet) && objet.length === motif.length && motif.every((m, i) => contientLeMotif(objet[i], m));
  }
  if (motif !== null && typeof motif === "object") {
    if (objet === null || typeof objet !== "object") return false;
    return Object.entries(motif).every(([cle, m]) => contientLeMotif((objet as Record<string, unknown>)[cle], m));
  }
  return Object.is(objet, motif);
}

function aLaPropriete(objet: unknown, chemin: string): boolean {
  let courant: unknown = objet;
  for (const morceau of chemin.split(".")) {
    if (courant === null || courant === undefined || !Object.prototype.hasOwnProperty.call(Object(courant), morceau)) {
      return false;
    }
    courant = (courant as Record<string, unknown>)[morceau];
  }
  return true;
}

function decrire(valeur: unknown): string {
  try {
    return typeof valeur === "string" ? JSON.stringify(valeur) : String(JSON.stringify(valeur) ?? valeur);
  } catch {
    return String(valeur);
  }
}

function construire(recu: unknown, message: string | undefined, inverse: boolean): Attente {
  const verifier = (reussi: boolean, description: string): void => {
    if (reussi === inverse) {
      const prefixe = message ? `${message} : ` : "";
      assert.fail(`${prefixe}attendu que ${decrire(recu)} ${inverse ? "ne " : ""}${description}`);
    }
  };

  return {
    toBe: (attendu) => verifier(Object.is(recu, attendu), `soit ${decrire(attendu)}`),
    toEqual: (attendu) => verifier(isDeepStrictEqual(sansIndefinis(recu), sansIndefinis(attendu)), `égale ${decrire(attendu)}`),
    toMatchObject: (attendu) => verifier(contientLeMotif(recu, attendu), `contienne ${decrire(attendu)}`),
    toBeCloseTo: (attendu, chiffres = 2) => {
      const n = recu as number;
      // Même règle que Vitest : |attendu − reçu| < 10^(−chiffres) / 2.
      const proche = n === attendu || Math.abs(attendu - n) < 10 ** -chiffres / 2;
      verifier(proche, `soit proche de ${attendu} à ${chiffres} décimales`);
    },
    toBeGreaterThan: (borne) => verifier((recu as number) > borne, `dépasse ${borne}`),
    toBeGreaterThanOrEqual: (borne) => verifier((recu as number) >= borne, `soit au moins ${borne}`),
    toBeLessThan: (borne) => verifier((recu as number) < borne, `soit sous ${borne}`),
    toBeLessThanOrEqual: (borne) => verifier((recu as number) <= borne, `soit au plus ${borne}`),
    toBeNull: () => verifier(recu === null, "soit null"),
    toBeUndefined: () => verifier(recu === undefined, "soit undefined"),
    toBeDefined: () => verifier(recu !== undefined, "soit défini"),
    toContain: (element) => {
      const contient =
        typeof recu === "string" ? recu.includes(String(element)) : Array.isArray(recu) && recu.includes(element);
      verifier(contient, `contienne ${decrire(element)}`);
    },
    toHaveLength: (longueur) => verifier((recu as { length?: unknown } | null)?.length === longueur, `ait une longueur de ${longueur}`),
    toHaveProperty: (chemin) => verifier(aLaPropriete(recu, chemin), `ait la propriété « ${chemin} »`),
    toMatch: (motif) => {
      const texte = String(recu);
      verifier(typeof motif === "string" ? texte.includes(motif) : motif.test(texte), `corresponde à ${String(motif)}`);
    },
    toThrow: (attendu) => {
      let erreur: unknown;
      let leve = false;
      try {
        (recu as () => unknown)();
      } catch (e) {
        leve = true;
        erreur = e;
      }
      let conforme = leve;
      if (leve && attendu !== undefined) {
        const texte = erreur instanceof Error ? erreur.message : String(erreur);
        if (typeof attendu === "string") conforme = texte.includes(attendu);
        else if (attendu instanceof RegExp) conforme = attendu.test(texte);
        else conforme = erreur instanceof attendu;
      }
      verifier(conforme, "lève une erreur conforme");
    },
    get not(): Attente {
      return construire(recu, message, !inverse);
    },
  };
}

/** `expect(valeur, message?)`, comme chez Vitest. */
export function expect(recu: unknown, message?: string): Attente {
  return construire(recu, message, false);
}
