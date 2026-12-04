// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'écran « Comparer avec une autre version » (ticket n° 6, décidé le 4 décembre 2026) : deux versions d'une même
// recette, côte à côte. Deux sélecteurs en haut (par défaut, la version ouverte et celle d'avant), puis un tableau, une
// ligne par élément et une colonne par version, partie par partie dans l'ordre de la fiche (`comparer`, ticket n° 4).
// Une case qui diffère se surligne ; le filtre « Seulement ce qui diffère », activé à l'ouverture, ne garde qu'elles.
// La comparaison ne porte que sur les versions d'une même recette : comparer deux recettes est un autre ticket.

import { comparer, type Partie } from "./comparaison.ts";
import { STATUTS, familleEtVersion, lireCopieDeConflit, type Statut } from "./fichiers.ts";
import type { VersionComparee } from "./nouvelle-version.ts";

/** Une version de la famille, telle que la propose un sélecteur : « Version 3 · En test ». */
export interface VersionDeLaFamille { fichier: string; version: number; libelle: string }

/** Les versions de la recette d'un fichier (sa famille), la plus récente d'abord. Une copie de conflit n'en est pas. */
export function versionsDeLaFamille(fichier: string, tous: Iterable<{ fichier: string; statut: Statut }>): VersionDeLaFamille[] {
  if (lireCopieDeConflit(fichier)) return [];
  const { famille } = familleEtVersion(fichier);
  return [...tous]
    .filter((f) => !lireCopieDeConflit(f.fichier) && familleEtVersion(f.fichier).famille === famille)
    .map((f) => {
      const { version } = familleEtVersion(f.fichier);
      return { fichier: f.fichier, version, libelle: `Version ${version} · ${STATUTS[f.statut].nom}` };
    })
    .sort((a, b) => b.version - a.version);
}

/** « Comparer avec une autre version » ne se propose qu'à une recette qui en a au moins deux. */
export const peutComparer = (fichier: string, tous: Iterable<{ fichier: string; statut: Statut }>): boolean => versionsDeLaFamille(fichier, tous).length > 1;

/**
 * Les deux versions montrées à l'ouverture : la version ouverte (`a`) et celle d'avant (`b`), la plus proche en
 * dessous. La première version, qui n'a rien avant elle, se compare à celle en production, et à défaut (aucune, ou
 * elle-même) à la plus récente (décidé le 4 décembre 2026, ticket n° 43). Null s'il n'y a qu'une version.
 */
export function versionsParDefaut(fichier: string, tous: Iterable<{ fichier: string; statut: Statut }>): { a: string; b: string } | null {
  const liste = [...tous];
  const versions = versionsDeLaFamille(fichier, liste);
  const ouverte = versions.find((v) => v.fichier === fichier);
  if (!ouverte || versions.length < 2) return null;
  const autres = versions.filter((v) => v.fichier !== fichier);
  const enProduction = autres.find((v) => liste.some((x) => x.fichier === v.fichier && x.statut === "production"));
  const avant = autres.find((v) => v.version < ouverte.version) ?? enProduction ?? autres[0]!;
  return { a: ouverte.fichier, b: avant.fichier };
}

/** Ce que propose un sélecteur : toutes les versions, sauf celle que montre l'autre colonne. */
export const autresChoix = (versions: VersionDeLaFamille[], autre: string): VersionDeLaFamille[] => versions.filter((v) => v.fichier !== autre);

/** Le filtre « Seulement ce qui diffère » est activé à l'ouverture (décidé le 4 décembre 2026). */
export const FILTRE_A_L_OUVERTURE = true;

/** Une ligne du tableau ; une case vide (l'élément manque dans cette version) se lit « — ». */
export interface LigneTableau { libelle: string; a: string; b: string; differe: boolean }
export interface PartieTableau { titre: Partie; lignes: LigneTableau[] }
export interface TableauVersions {
  /** Les en-têtes des deux colonnes : « Version 3 », « Version 2 ». */
  colonnes: [string, string];
  parties: PartieTableau[];
  /** « 3 lignes diffèrent », « 1 ligne diffère », « Aucune différence ». */
  resume: string;
  /** Ce que dit le tableau quand le filtre ne laisse rien ; null sinon. */
  vide: string | null;
}

const VIDE = "—";

/** Le tableau des deux versions ; `seulementCeQuiDiffere` est le filtre. */
export function preparerTableau(a: VersionComparee, b: VersionComparee, seulementCeQuiDiffere: boolean): TableauVersions {
  const toutes = comparer(a.recette, b.recette, a.contexte, b.contexte).map((p): PartieTableau => ({
    titre: p.titre,
    lignes: p.lignes.map((l) => ({ libelle: l.libelle, a: l.a || VIDE, b: l.b || VIDE, differe: l.nature !== "identique" })),
  }));
  const n = toutes.reduce((s, p) => s + p.lignes.filter((l) => l.differe).length, 0);
  const parties = seulementCeQuiDiffere
    ? toutes.map((p) => ({ ...p, lignes: p.lignes.filter((l) => l.differe) })).filter((p) => p.lignes.length > 0)
    : toutes;
  return {
    colonnes: [`Version ${a.version}`, `Version ${b.version}`],
    parties,
    resume: n === 0 ? "Aucune différence" : n === 1 ? "1 ligne diffère" : `${n} lignes diffèrent`,
    vide: parties.length === 0 ? `Les versions ${a.version} et ${b.version} sont identiques.` : null,
  };
}
