// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'apparence de cet appareil (Réglages › Apparence) : la couleur d'accent (étape 7 : quelques teintes lisibles en clair
// et en sombre, aucune ambre ni bleu) et le thème, clair, sombre ou celui du système (décidé le 3 décembre 2026 :
// propre à chaque appareil). Les couleurs vivent dans les jetons (docs/densitron-logo-kit/tokens/tokens.css,
// `data-accent`, `data-theme`) ; ici, seulement les choix.

import type { Stockage } from "./recettes/depot.ts";

export const ACCENTS = [
  ["taupe", "Taupe"],
  ["houblon", "Houblon"],
  ["brique", "Brique"],
  ["prune", "Prune"],
  ["lie-de-vin", "Lie-de-vin"],
  ["ardoise", "Ardoise"],
] as const;
export type Accent = (typeof ACCENTS)[number][0];
export const CLE_APPARENCE = "densitron.apparence.v1";

export const THEMES = [
  ["systeme", "Système"],
  ["clair", "Clair"],
  ["sombre", "Sombre"],
] as const;
export type Theme = (typeof THEMES)[number][0];

/** Les choix gardés, tels quels ; un fichier illisible ne donne rien. */
function lireChoix(stockage: Stockage | null): Record<string, unknown> {
  try {
    const x = JSON.parse(stockage?.getItem(CLE_APPARENCE) ?? "{}") as unknown;
    return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Garde un choix sans perdre les autres. */
function garderChoix(stockage: Stockage | null, choix: Record<string, unknown>): boolean {
  try {
    stockage?.setItem(CLE_APPARENCE, JSON.stringify({ ...lireChoix(stockage), ...choix }));
    return !!stockage;
  } catch {
    return false;
  }
}

export function lireAccent(stockage: Stockage | null): Accent {
  const a = lireChoix(stockage).accent;
  return ACCENTS.some(([k]) => k === a) ? (a as Accent) : "taupe";
}
export const garderAccent = (stockage: Stockage | null, accent: Accent): boolean => garderChoix(stockage, { accent });

export function lireTheme(stockage: Stockage | null): Theme {
  const t = lireChoix(stockage).theme;
  return THEMES.some(([k]) => k === t) ? (t as Theme) : "systeme";
}
export const garderTheme = (stockage: Stockage | null, theme: Theme): boolean => garderChoix(stockage, { theme });

/** Pose l'accent sur la page : le taupe est celui des jetons, sans attribut. */
export function appliquerAccent(racine: { setAttribute(n: string, v: string): void; removeAttribute(n: string): void }, accent: Accent): void {
  if (accent === "taupe") racine.removeAttribute("data-accent");
  else racine.setAttribute("data-accent", accent);
}

/** Pose le thème sur la page : celui du système sans attribut, sinon `data-theme` (light ou dark, comme les jetons). */
export function appliquerTheme(racine: { setAttribute(n: string, v: string): void; removeAttribute(n: string): void }, theme: Theme): void {
  if (theme === "systeme") racine.removeAttribute("data-theme");
  else racine.setAttribute("data-theme", theme === "clair" ? "light" : "dark");
}
