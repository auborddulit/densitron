// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que montre la fenêtre « Enregistrer la version 4 ? » (ticket n° 5, décidé le 4 décembre 2026) : avant de créer la
// version suivante d'une recette figée, ce qui change par rapport à la version d'où elle part. Les changements viennent
// par partie, dans l'ordre de la fiche (`comparer`) ; une partie sans changement ne s'affiche pas. Sans aucun
// changement, la fenêtre le dit et ne propose pas d'enregistrer : une version identique n'est pas créée.

import type { RecetteBeerJson } from "./beerjson.ts";
import { comparer, type Nature, type Partie } from "./comparaison.ts";
import type { Contexte } from "./fiche.ts";

/** `+` ajouté, `−` retiré, `→` changé (l'ancienne valeur, barrée, puis la nouvelle). */
export type Marque = "+" | "−" | "→";
/** Une ligne qui change ; `avant` est vide pour un ajout, `apres` pour un retrait. `lu` dit la marque en toutes lettres. */
export interface LigneChangee { marque: Marque; libelle: string; avant: string; apres: string; lu: string }
export interface PartieChangee { titre: Partie; lignes: LigneChangee[] }
export interface FenetreVersion {
  titre: string;
  /** « Par rapport à la version 3 » ; null quand rien n'a changé. */
  sousTitre: string | null;
  parties: PartieChangee[];
  /** Ce que la fenêtre dit quand rien n'a changé ; null sinon. */
  rien: string | null;
  retour: string;
  /** Le bouton qui enregistre ; null quand rien n'a changé : une version identique n'est pas créée. */
  enregistrer: string | null;
}

/** Une version d'une recette : son numéro, et le contexte de ses calculs (réglages, goût visé gardé à côté du fichier). */
export interface VersionComparee { recette: RecetteBeerJson; version: number; contexte: Contexte }

const MARQUES: Record<Exclude<Nature, "identique">, [Marque, string]> = { ajoutee: ["+", "ajouté"], retiree: ["−", "retiré"], changee: ["→", "changé"] };

/**
 * L'enregistrement de ce brouillon crée-t-il une nouvelle version ? Oui quand il part d'une version figée (`origine`).
 * Un brouillon ou un essai existant, comme une recette neuve, s'enregistre d'un geste, sans fenêtre.
 */
export const creeUneVersion = (brouillon: { nouvelle: boolean; origine?: string }): boolean => brouillon.nouvelle && brouillon.origine !== undefined;

/** La fenêtre : ce qui change de la version figée (`avant`) à celle qu'on s'apprête à enregistrer (`apres`). */
export function preparerNouvelleVersion(avant: VersionComparee, apres: VersionComparee): FenetreVersion {
  const parties = comparer(avant.recette, apres.recette, avant.contexte, apres.contexte)
    .map((p): PartieChangee => ({
      titre: p.titre,
      lignes: p.lignes.flatMap((l): LigneChangee[] => {
        if (l.nature === "identique") return [];
        const [marque, lu] = MARQUES[l.nature];
        return [{ marque, libelle: l.libelle, avant: l.a, apres: l.b, lu }];
      }),
    }))
    .filter((p) => p.lignes.length > 0);
  const retour = "Revenir à l’éditeur";
  if (parties.length === 0) {
    const titre = `Rien n’a changé depuis la version ${avant.version}`;
    return { titre, sousTitre: null, parties, rien: `${titre} : la version ${apres.version} serait identique, elle n’est pas créée.`, retour, enregistrer: null };
  }
  return { titre: `Enregistrer la version ${apres.version} ?`, sousTitre: `Par rapport à la version ${avant.version}`, parties, rien: null, retour, enregistrer: `Enregistrer la v${apres.version}` };
}
