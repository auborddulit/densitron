// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Lire un nombre saisi à la française : virgule ou point, espaces de milliers permises. Une saisie qui ne se lit pas
// rend null ; l'écran la garde telle quelle et la signale, il ne la vide ni ne la tronque.

export function lireNombre(texte: string): number | null {
  const t = texte.replace(/[\s  ]/g, "").replace(",", ".");
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/** Une saisie lue et bornée : null si elle ne se lit pas ou sort des bornes. */
export function lireNombreEntre(texte: string, min: number, max: number): number | null {
  const v = lireNombre(texte);
  return v !== null && v >= min && v <= max ? v : null;
}

/** Un nombre à mettre dans un champ : virgule, sans zéros inutiles ni espace de milliers (« 3,8 », « 1200 »). */
export const formaterSaisie = (valeur: number, decimalesMax: number): string =>
  new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: decimalesMax, useGrouping: false }).format(valeur);
