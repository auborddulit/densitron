// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le logo dans l'appli (ticket n° 56, décidé le 4 décembre 2026). Les dessins sont ceux des fichiers du kit
// (docs/densitron-logo-kit/), lus tels quels : leurs bulles et le nom en tracés, jamais retapés. L'écran les colore par
// les jetons (--dn-brand-symbol, noir ou blanc pour le nom), jamais par l'accent.
//
// Ce qui se décide ici, hors des composants : la taille du logo à chaque endroit de l'appli, et la version du symbole
// qui en découle (sous 48 px, la version petite taille, GUIDE-IDENTITE.md § 3).

export interface Cercle { cx: number; cy: number; r: number }
export interface Groupe {
  /** La transformation du groupe dans le fichier, telle quelle (null : aucune). */
  transform: string | null;
  cercles: Cercle[];
  chemins: string[];
}
export interface Dessin {
  viewBox: string;
  largeur: number;
  hauteur: number;
  /** Les bulles. */
  symbole: Groupe;
  /** Le nom, en tracés (null pour le symbole seul). */
  nom: Groupe | null;
}

const nombre = (attributs: string, nom: string): number => Number(new RegExp(`\\b${nom}="(-?[\\d.]+)"`).exec(attributs)?.[1] ?? NaN);

/**
 * Lit un fichier SVG du kit : son cadre, le groupe des bulles (le symbole) et celui des tracés (le nom). Les couleurs
 * du fichier sont laissées de côté : l'écran les prend dans les jetons.
 */
export function lireDessin(svg: string): Dessin {
  const viewBox = /<svg\b[^>]*\bviewBox="([^"]+)"/.exec(svg)?.[1] ?? "";
  const [, , largeur = NaN, hauteur = NaN] = viewBox.split(/\s+/).map(Number);
  const groupes: Groupe[] = [...svg.matchAll(/<g\b([^>]*)>([\s\S]*?)<\/g>/g)].map(([, attributs, contenu]) => ({
    transform: /\btransform="([^"]+)"/.exec(attributs!)?.[1] ?? null,
    cercles: [...contenu!.matchAll(/<circle\b([^>]*)\/?>/g)].map(([, a]) => ({ cx: nombre(a!, "cx"), cy: nombre(a!, "cy"), r: nombre(a!, "r") })),
    chemins: [...contenu!.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map((m) => m[1]!),
  }));
  const symbole = groupes.find((g) => g.cercles.length > 0);
  if (!symbole || !viewBox) throw new Error("Ce fichier n’a pas de symbole : aucun groupe de bulles.");
  return { viewBox, largeur, hauteur, symbole, nom: groupes.find((g) => g.chemins.length > 0) ?? null };
}

/** Le symbole détaillé ne descend pas sous 48 px ; la version petite taille, pas sous 16 px (guide, § 3). */
export const TAILLE_MIN_DETAILLE = 48;
export const TAILLE_MIN_PETIT = 16;
/** Le carré du symbole dans les fichiers du kit (viewBox 0 0 256 256). */
const COTE_DU_SYMBOLE = 256;

export type Version = "detaille" | "petit";
export const versionDuSymbole = (px: number): Version => (px < TAILLE_MIN_DETAILLE ? "petit" : "detaille");

/** Le cadre du symbole animé : celui de l'animation du kit (animation/chargement.html), resserré autour des bulles. */
export const CADRES: Record<Version, string> = { detaille: "24 34 208 187", petit: "28 24 200 208" };
const hauteurDuCadre = (v: Version) => Number(CADRES[v].split(" ")[3]);

export type Sorte = "symbole" | "vertical" | "horizontal";
export interface Endroit {
  sorte: Sorte;
  /** La mesure fixée à l'écran : la hauteur du symbole, ou la largeur d'un logo. */
  mesure: "hauteur" | "largeur";
  px: number;
  /** Les bulles tournent-elles ? Seulement pendant une attente. */
  anime: boolean;
}

/** Les endroits de l'appli où paraît le logo (ticket n° 56), et l'indicateur compact des attentes courtes. */
export const ENDROITS = {
  /** L'écran de connexion au Nextcloud, quand rien n'est branché : le symbole au-dessus du nom. */
  connexion: { sorte: "vertical", mesure: "largeur", px: 128, anime: false },
  /** La première lecture des recettes : la grande animation (prototype : 128 px de haut). */
  chargement: { sorte: "symbole", mesure: "hauteur", px: 128, anime: true },
  /** Grand écran, sans recette ouverte : le même symbole, fixe (rien n'attend). */
  invitation: { sorte: "symbole", mesure: "hauteur", px: 128, anime: false },
  /** Réglages › À propos : le logo horizontal, en tête. */
  aPropos: { sorte: "horizontal", mesure: "largeur", px: 200, anime: false },
  /** L'indicateur compact (kit : 24 px), dans une ligne. */
  indicateur: { sorte: "symbole", mesure: "hauteur", px: 24, anime: true },
} as const satisfies Record<string, Endroit>;
export type NomEndroit = keyof typeof ENDROITS;

export interface Dessins { detaille: Dessin; petit: Dessin; vertical: Dessin; horizontal: Dessin }

const echelle = (transform: string | null) => Number(/scale\(([\d.]+)\)/.exec(transform ?? "")?.[1] ?? 1);

/** La taille à l'écran, en pixels, du carré du symbole à cet endroit, dans la version qui y paraît. */
export function tailleDuSymbole(e: Endroit, dessins: Pick<Dessins, "vertical" | "horizontal">): number {
  if (e.sorte === "symbole") return (e.px * COTE_DU_SYMBOLE) / hauteurDuCadre(versionA(e));
  const d = dessins[e.sorte];
  const total = e.mesure === "largeur" ? d.largeur : d.hauteur;
  return (e.px * COTE_DU_SYMBOLE * echelle(d.symbole.transform)) / total;
}

/**
 * La version du symbole à cet endroit. Les logos (symbole et nom) n'existent qu'avec le symbole détaillé ; un
 * symbole seul trop petit prend la version petite taille.
 */
export function versionA(e: Endroit): Version {
  // Le cadre de la version petite taille est plus large : à hauteur égale, elle est plus petite encore.
  return e.sorte === "symbole" ? versionDuSymbole((e.px * COTE_DU_SYMBOLE) / hauteurDuCadre("detaille")) : "detaille";
}
