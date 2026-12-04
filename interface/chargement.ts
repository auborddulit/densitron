// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'animation de chargement (ticket n° 56), celle du kit d'identité (docs/densitron-logo-kit/animation/chargement.html),
// et ce que l'écran en décide, hors des composants.
//
// Le tourbillon tourne dans le sens inverse des aiguilles d'une montre. Chaque bulle tourne sur son propre cercle
// autour du noyau : elle arrive en tournant jusqu'à sa place, du centre vers le bord, puis repart en tournant, aspirée
// vers le centre, dans le même ordre. Les trois bulles échappées sortent du bout du bras du haut, puis montent tout
// droit à la fin du cycle. Comme dans le kit, l'animation change directement la position et le rayon des bulles, sans
// transformation CSS, pour que le dessin reste net même en tout petit. Pour qui a demandé moins d'animations, rien ne
// bouge : le symbole est posé entier, et la feuille de style le fait pulser doucement (opacité seule).
//
// La grande animation ne paraît que pendant la première lecture des recettes après la connexion, et seulement si
// l'attente dépasse une demi-seconde (PremiereLecture). L'indicateur compact accompagne les attentes courtes (pendant).

import { hoteDe } from "./nextcloud/affichage.ts";
import type { Cercle } from "./logo.ts";

/** Le rythme d'un tourbillon, en millisecondes et en radians : les paramètres du kit. */
export interface Parametres {
  cycle: number; inSpread: number; inDur: number; holdAt: number; outSpread: number; outDur: number; spin: number; suck: number; lift: number;
}
/** La grande animation (3,6 secondes). */
export const GRAND: Readonly<Parametres> = { cycle: 3600, inSpread: 1100, inDur: 600, holdAt: 2300, outSpread: 650, outDur: 520, spin: -1.05, suck: 0.45, lift: 60 };
/** L'indicateur compact, sur la version petite taille (2,7 secondes, sans bulle échappée). */
export const PETIT: Readonly<Parametres> = { cycle: 2700, inSpread: 600, inDur: 380, holdAt: 1700, outSpread: 420, outDur: 340, spin: -1.05, suck: 0.45, lift: 0 };
/** Le symbole détaillé finit par ses trois bulles échappées. */
export const BULLES_ECHAPPEES = 3;

/** Une bulle et son horaire : arrivée de `a` à `b`, forme complète, départ de `o` à `e`. */
export interface Bulle extends Cercle {
  sorte: "corps" | "echappee";
  a: number; b: number; o: number; e: number;
  /** Le corps : le noyau, la distance au noyau et l'angle de la bulle. */
  noyauX: number; noyauY: number; rho: number; th: number;
  /** Une bulle échappée : le bout du bras d'où elle sort. */
  boutX: number; boutY: number;
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeIn = (x: number) => x * x * x;

/**
 * L'horaire de chaque bulle, dans l'ordre du dessin. `echappees` : le nombre de bulles échappées, à la fin du dessin
 * (trois pour le symbole détaillé, aucune pour la petite taille). La première bulle est le noyau.
 */
export function preparerTourbillon(cercles: readonly Cercle[], echappees: number, P: Readonly<Parametres>): Bulle[] {
  const corps = cercles.slice(0, cercles.length - echappees);
  const { cx: noyauX, cy: noyauY } = corps[0]!;
  const polaires = corps.map((c, i) => ({ i, rho: Math.hypot(c.cx - noyauX, c.cy - noyauY), th: Math.atan2(c.cy - noyauY, c.cx - noyauX) }));
  // Les bulles arrivent du centre vers le bord : l'ordre de passage suit la distance au noyau.
  const parDistance = [...polaires].sort((x, y) => x.rho - y.rho);
  const n = parDistance.length;
  const bulles: Bulle[] = new Array(cercles.length);
  parDistance.forEach((p, rang) => {
    const k = n > 1 ? rang / (n - 1) : 0;
    const c = corps[p.i]!;
    bulles[p.i] = {
      ...c, sorte: "corps", a: k * P.inSpread, b: k * P.inSpread + P.inDur, o: P.holdAt + k * P.outSpread, e: P.holdAt + k * P.outSpread + P.outDur,
      noyauX, noyauY, rho: p.rho, th: p.th, boutX: c.cx, boutY: c.cy,
    };
  });
  const lancees = cercles.slice(corps.length);
  if (lancees.length) {
    // Le bout du bras qui lance : la bulle du corps la plus proche de la première bulle échappée.
    const premiere = lancees[0]!;
    const distance = (c: Cercle) => Math.hypot(c.cx - premiere.cx, c.cy - premiere.cy);
    const bout = corps.reduce((m, c) => (distance(c) < distance(m) ? c : m));
    lancees.forEach((c, j) => {
      const a = P.inSpread + P.inDur * 0.4 + j * 110, o = P.holdAt - 60 + j * 70;
      bulles[corps.length + j] = { ...c, sorte: "echappee", a, b: a + P.inDur, o, e: o + P.outDur, noyauX, noyauY, rho: 0, th: 0, boutX: bout.cx, boutY: bout.cy };
    });
  }
  return bulles;
}

const arrondi = (x: number) => Math.round(x * 100) / 100;

/** Les bulles à l'instant `t` (en millisecondes depuis le début), dans l'ordre du dessin, arrondies au centième. */
export function imageDuTourbillon(bulles: readonly Bulle[], P: Readonly<Parametres>, t: number): Cercle[] {
  const temps = ((t % P.cycle) + P.cycle) % P.cycle;
  return bulles.map((s) => {
    let x = s.cx, y = s.cy, r = s.r;
    if (temps < s.a || temps >= s.e) r = 0;
    else if (temps < s.b) {
      const p = easeOut((temps - s.a) / (s.b - s.a));
      r = s.r * p;
      if (s.sorte === "corps") { const th = s.th - P.spin * (1 - p); x = s.noyauX + s.rho * Math.cos(th); y = s.noyauY + s.rho * Math.sin(th); }
      else { x = s.boutX + (s.cx - s.boutX) * p; y = s.boutY + (s.cy - s.boutY) * p; }
    } else if (temps >= s.o) {
      const p = easeIn((temps - s.o) / (s.e - s.o));
      r = s.r * (1 - p);
      if (s.sorte === "corps") { const th = s.th + P.spin * p, rho = s.rho * (1 - P.suck * p); x = s.noyauX + rho * Math.cos(th); y = s.noyauY + rho * Math.sin(th); }
      else y = s.cy - P.lift * p; // les bulles échappées montent tout droit
    }
    return { cx: arrondi(x), cy: arrondi(y), r: arrondi(Math.max(0, r)) };
  });
}

export interface Tourbillon {
  cercles: readonly Cercle[];
  echappees: number;
  parametres: Readonly<Parametres>;
  /** « Réduire les animations » est demandé dans le système : rien ne bouge. */
  reduit: boolean;
  /** Pose une image : toutes les bulles, dans l'ordre du dessin. */
  poser: (cercles: Cercle[]) => void;
  demanderImage: (f: (t: number) => void) => number;
  annulerImage: (id: number) => void;
}

/**
 * Fait tourner un tourbillon, image après image, jusqu'à l'appel de la fonction rendue. La première image est posée
 * tout de suite (aucune bulle : pas d'éclair du symbole entier). Avec `reduit`, le symbole est posé entier, une fois,
 * et aucune image n'est demandée.
 */
export function lancerTourbillon(o: Tourbillon): () => void {
  if (o.reduit) { o.poser(o.cercles.map((c) => ({ ...c }))); return () => {}; }
  const bulles = preparerTourbillon(o.cercles, o.echappees, o.parametres);
  o.poser(imageDuTourbillon(bulles, o.parametres, 0));
  let depart: number | null = null;
  let id: number | null = null;
  const image = (t: number) => {
    depart ??= t;
    o.poser(imageDuTourbillon(bulles, o.parametres, t - depart));
    id = o.demanderImage(image);
  };
  // Le temps compte depuis la première image demandée : elle reçoit l'instant 0.
  id = o.demanderImage((t) => { depart = t; image(t); });
  return () => { if (id !== null) o.annulerImage(id); id = null; };
}

// ── La grande animation : seulement pour une première lecture de plus d'une demi-seconde ──

export const DELAI_GRANDE_ANIMATION = 500;

export interface Minuteur { poser: (f: () => void, ms: number) => unknown; retirer: (id: unknown) => void }
const MINUTEUR_DE_LA_PAGE: Minuteur = { poser: (f, ms) => setTimeout(f, ms), retirer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>) };

/**
 * La première lecture des recettes après la connexion. `commencer` pose un minuteur d'une demi-seconde : s'il sonne
 * avant `finir`, la grande animation paraît (`surChange(true)`) ; `finir`, réussie ou non, la retire. Une lecture plus
 * courte ne montre rien : pas d'éclair à l'ouverture, pas d'attente ajoutée.
 */
export class PremiereLecture {
  #surChange: (visible: boolean) => void;
  #minuteur: Minuteur;
  #attente: unknown = null;
  #visible = false;
  constructor(surChange: (visible: boolean) => void, minuteur: Minuteur = MINUTEUR_DE_LA_PAGE) {
    this.#surChange = surChange;
    this.#minuteur = minuteur;
  }
  get visible(): boolean { return this.#visible; }
  commencer(): void {
    if (this.#attente !== null) this.#minuteur.retirer(this.#attente);
    this.#attente = this.#minuteur.poser(() => {
      this.#attente = null;
      if (!this.#visible) { this.#visible = true; this.#surChange(true); }
    }, DELAI_GRANDE_ANIMATION);
  }
  finir(): void {
    if (this.#attente !== null) { this.#minuteur.retirer(this.#attente); this.#attente = null; }
    if (this.#visible) { this.#visible = false; this.#surChange(false); }
  }
}

/** La ligne sous « Ça tourbillonne… » : ce qui se lit, et où. */
export const texteDeLecture = (adresse: string): string => `Lecture des recettes sur ${hoteDe(adresse)}`;

// ── L'indicateur compact : le temps d'une attente courte ──

/**
 * Suit une attente : `signaler(true)` tout de suite, `signaler(false)` à la fin, réussie ou non. Rend le résultat, ou
 * l'erreur, de l'attente.
 */
export async function pendant<T>(attente: Promise<T>, signaler: (enCours: boolean) => void): Promise<T> {
  signaler(true);
  try {
    return await attente;
  } finally {
    signaler(false);
  }
}
