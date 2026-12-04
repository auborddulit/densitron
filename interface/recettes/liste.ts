// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que la liste des recettes ajoute aux cartes : le filtre « Afficher » par statut, les boutons de tri, et les
// badges de chaque carte (statut, points d'attention, hors style), comme dans le prototype.

import { pointsDAttention } from "./alertes.ts";
import type { Contexte } from "./analyse.ts";
import type { RecetteBeerJson } from "./beerjson.ts";
import { familleEtVersion, STATUTS, type Statut } from "./fichiers.ts";

export const FILTRES = [
  ["actives", "Brouillons, essais et production"],
  ["brouillon", "Brouillons"],
  ["test", "En test"],
  ["production", "En production"],
  ["archivee", "Archivées"],
  ["toutes", "Toutes"],
] as const;
export type Filtre = (typeof FILTRES)[number][0];

/**
 * Les boutons de tri, dans l'ordre du prototype. Le premier, « Récentes », est le tri d'ouverture de la liste : les
 * dernières modifiées d'abord (ticket n° 72). Le tri lui-même est dans `filtrerEtTrier` (fiche.ts).
 */
export const TRIS = [
  ["recentes", "Récentes"],
  ["nom", "Nom"],
  ["style", "Style"],
] as const;
export type Tri = (typeof TRIS)[number][0];

/** Les recettes que le filtre garde ; par défaut, tout sauf les archives. */
export function filtrerParStatut<T extends { statut: Statut }>(liste: T[], filtre: Filtre): T[] {
  if (filtre === "toutes") return liste;
  if (filtre === "actives") return liste.filter((x) => x.statut !== "archivee");
  return liste.filter((x) => x.statut === filtre);
}

export interface Badge { niveau: "info" | "attente" | "bon" | "mauvais"; texte: string }

/** Les badges d'une carte : le statut, puis le plus grave des points d'attention, puis « Hors style ». */
export function badgesCarte(f: { fichier: string; statut: Statut; recette: RecetteBeerJson }, contexte: Contexte = {}): Badge[] {
  const a = pointsDAttention(f.recette, contexte);
  const n = (niv: string) => a.filter((x) => x.niveau === niv).length;
  const badges: Badge[] = [{ niveau: STATUTS[f.statut].badge, texte: STATUTS[f.statut].nom }];
  if (n("mauvais")) badges.push({ niveau: "mauvais", texte: `${n("mauvais")} à corriger` });
  else if (n("attente")) badges.push({ niveau: "attente", texte: `${n("attente")} à vérifier` });
  if (a.some((x) => x.etiquette === "Hors style")) badges.push({ niveau: "info", texte: "Hors style" });
  return badges;
}

/**
 * Dans la liste, seul le statut reste un badge ; les points d'attention et « Hors style » deviennent un petit signe
 * avec leur nombre (décidé le 3 décembre 2026). `texte` reste pour le lecteur d'écran et l'info-bulle.
 */
export interface Signe { symbole: string; nombre: string; niveau: Badge["niveau"]; texte: string }
export function signeDuBadge(b: Badge): Signe {
  if (b.texte === "Hors style") return { symbole: "≠", nombre: "", niveau: b.niveau, texte: "Hors style" };
  const n = /^(\d+)/.exec(b.texte)?.[1] ?? "";
  return { symbole: "⚠", nombre: n, niveau: b.niveau, texte: b.texte };
}

/** « v2 » à côté du nom, à partir de la deuxième version ; rien pour la première. */
export const marqueVersion = (fichier: string): string => {
  const { version } = familleEtVersion(fichier);
  return version > 1 ? `v${version}` : "";
};
