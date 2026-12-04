// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'apparence de cet appareil (Réglages › Apparence) : la couleur d'accent (étape 7 : quelques teintes lisibles en clair
// et en sombre, aucune ambre ni bleu) et le thème, clair, sombre ou celui du système (décidé le 3 décembre 2026 :
// propre à chaque appareil). Les couleurs vivent dans les jetons (docs/densitron-logo-kit/tokens/tokens.css,
// `data-accent`, `data-theme`) ; ici, seulement les choix. Sur Android, les icônes des barres du système (heure,
// batterie, boutons du bas) suivent le thème affiché (décidé le 4 décembre 2026) : le choix se calcule ici, le module
// Kotlin ne fait que l'appliquer (src-tauri/coffre/android/…/AffichagePlugin.kt).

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

/** Les icônes des barres du système d'Android : claires sur un fond sombre, foncées sur un fond clair. */
export type Icones = "claires" | "foncees";

/** Les icônes qui se lisent sur le thème affiché ; avec « Système », celui du téléphone. */
export function iconesDesBarres(theme: Theme, telephoneSombre: boolean): Icones {
  const sombre = theme === "systeme" ? telephoneSombre : theme === "sombre";
  return sombre ? "claires" : "foncees";
}

/** Le thème du téléphone, tel que la page le voit : `matchMedia("(prefers-color-scheme: dark)")`. */
export interface ThemeDuTelephone {
  readonly matches: boolean;
  addEventListener(type: "change", ecoute: () => void): void;
  removeEventListener(type: "change", ecoute: () => void): void;
}

/**
 * Règle les icônes des barres tout de suite, puis, avec « Système », à chaque changement de thème du téléphone. Rend
 * de quoi arrêter l'écoute, pour le prochain thème choisi. Sans thème du téléphone à lire, « Système » vaut clair,
 * comme les jetons.
 */
export function suivreLesBarres(theme: Theme, telephone: ThemeDuTelephone | null, regler: (icones: Icones) => void): () => void {
  const reglerMaintenant = () => regler(iconesDesBarres(theme, telephone?.matches ?? false));
  reglerMaintenant();
  if (theme !== "systeme" || !telephone) return () => undefined;
  telephone.addEventListener("change", reglerMaintenant);
  return () => telephone.removeEventListener("change", reglerMaintenant);
}

/** Le thème du téléphone vu de cette page ; null là où la page ne sait pas le lire. */
export function themeDuTelephone(): ThemeDuTelephone | null {
  try {
    return typeof globalThis.matchMedia === "function" ? globalThis.matchMedia("(prefers-color-scheme: dark)") : null;
  } catch {
    return null;
  }
}
