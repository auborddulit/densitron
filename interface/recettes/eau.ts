// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'eau de brassage : ce que demande le style, les sels qui y mènent avec les produits qu'on a, l'acide qui amène le
// pH d'empâtage voulu. Repris du prototype (`docs/prototype.html`), sur la recette BeerJSON.
//
// Recommandations : tableaux 18 et 19 de « Water: A Comprehensive Guide for Brewers » (John Palmer et Colin Kaminski,
// Brewers Publications, 2013). Seize rangées croisent la fermentation, la force (DI en points : légère 30 à 45,
// moyenne 45 à 65, forte au-delà), la couleur (pâle sous 9 SRM, ambrée de 9 à 18, foncée au-delà) et, pour les ales
// moyennes et pâles, l'amertume. Les auteurs les donnent comme un point de départ, pas une règle. Leurs autres repères :
// 50 mg/L au moins de sulfates et de chlorures pour qu'on les goûte, au plus 500 et 200 ; sodium sous 100 ; magnésium
// supposé à 15 (30 pour les porters et stouts). Le calcul vise le bas des plages, comme monEauDeBrassage : le moins
// de sels possible. La NEIPA, que le livre ignore, garde le rapport 1:2 de Brewfather.
//
// Calcium minimum (Réglages › Produits pour l'eau, décidé le 4 décembre 2026) : 50 mg/L par défaut, le bas des plages
// du livre, que le calcul tient déjà ; jusqu'à 150 pour qui suit les sources qui en conseillent davantage. Aucun sel
// n'apporte du calcium seul : pour l'atteindre, sulfates et chlorures montent ensemble, au rapport du goût choisi.
//
// pH d'empâtage : modèle simplifié de Troester (pH de chaque malt à l'eau distillée selon sa nature et sa couleur,
// pondéré par sa masse, déplacé par l'alcalinité résiduelle de l'eau et par l'acide, pouvoir tampon de 35 mEq par kg
// et par unité de pH). À contrôler contre des mesures.
//
// Acides : leur concentration se règle (Réglages › Produits pour l'eau), en % de la masse, comme sur le bidon. Leur
// force en découle : mEq/mL = % × densité × 10 / masse molaire, un proton par molécule (au pH d'un empâtage, l'acide
// phosphorique n'en cède guère qu'un). Les densités sont celles des solutions dans l'eau à 20 °C. Recoupé avec le
// tableau de Larry Sayre (Mash Made Easy) : 88 % lactique = 11,78 mEq/mL ; ses valeurs « à pH 5,40 » comptent en plus
// la part dissociée (0,97 pour le lactique, 1,015 pour le phosphorique), que ce modèle simplifié laisse de côté.

import { toSrm } from "#adapters";
import type { AjoutFermentescible, RecetteBeerJson } from "./beerjson.ts";
import { grainsEmpates, lireFermentescibles } from "./densites.ts";
import { codeStyle, styleDe } from "./styles.ts";

export type Ion = "ca" | "mg" | "na" | "so4" | "cl" | "hco3";
export type Ions = Record<Ion, number>;
export const IONS: [Ion, string][] = [["ca", "Calcium"], ["mg", "Magnésium"], ["na", "Sodium"], ["so4", "Sulfates"], ["cl", "Chlorures"], ["hco3", "Bicarbonates"]];

/** Ions apportés par 1 g de sel dans 1 L, en mg/L (sels hydratés, comme on les achète). */
export const SELS = {
  gypse: { nom: "Gypse", formule: "CaSO₄·2H₂O", ions: { ca: 232.8, so4: 557.9 } },
  chlorure: { nom: "Chlorure de calcium", formule: "CaCl₂·2H₂O", ions: { ca: 272.6, cl: 482.3 } },
  epsom: { nom: "Sel d’Epsom", formule: "MgSO₄·7H₂O", ions: { mg: 98.6, so4: 389.6 } },
  sel: { nom: "Sel de table", formule: "NaCl", ions: { na: 393.4, cl: 606.6 } },
  bicarbonate: { nom: "Bicarbonate de soude", formule: "NaHCO₃", ions: { na: 273.7, hco3: 726.4 } },
  // Le carbonate compte pour deux bicarbonates : 1,219 g de HCO₃ par gramme de craie (Bru'n Water).
  craie: { nom: "Craie", formule: "CaCO₃", ions: { ca: 400.4, hco3: 1219.2 } },
} as const satisfies Record<string, { nom: string; formule: string; ions: Partial<Ions> }>;
export type Sel = keyof typeof SELS;
export const SELS_DU_GOUT: Sel[] = ["gypse", "chlorure", "epsom", "sel"];

/**
 * Les acides : leur concentration par défaut et la plage qu'on peut régler (en % de la masse), leur masse molaire
 * (g/mol) et la densité de leurs solutions (% → g/mL à 20 °C, entre deux points la droite).
 */
export const ACIDES = {
  lactique: { nom: "Acide lactique", concentration: 80, plage: [10, 90], masseMolaire: 90.08, densites: [[0, 0.998], [90, 1.2104]] },
  phosphorique: {
    nom: "Acide phosphorique", concentration: 75, plage: [5, 85], masseMolaire: 97.99,
    densites: [[0, 0.998], [10, 1.053], [20, 1.113], [30, 1.181], [40, 1.254], [50, 1.335], [60, 1.426], [70, 1.526], [75, 1.579], [80, 1.633], [85, 1.689]],
  },
} as const satisfies Record<string, { nom: string; concentration: number; plage: readonly [number, number]; masseMolaire: number; densites: readonly (readonly [number, number])[] }>;
export type Acide = keyof typeof ACIDES;

/** La concentration de chaque acide, en % de la masse : celle du bidon. */
export type Concentrations = Record<Acide, number>;
export const CONCENTRATIONS_PAR_DEFAUT: Concentrations = { lactique: ACIDES.lactique.concentration, phosphorique: ACIDES.phosphorique.concentration };

/** Une concentration ramenée dans la plage de son acide ; ce qui n'est pas un nombre prend la valeur par défaut. */
export function concentrationPermise(acide: Acide, pourcent: unknown): number {
  const [min, max] = ACIDES[acide].plage;
  return typeof pourcent === "number" && Number.isFinite(pourcent) ? Math.min(max, Math.max(min, pourcent)) : ACIDES[acide].concentration;
}

/** La force d'un acide à cette concentration, en mEq par mL. */
export function forceDeLAcide(acide: Acide, pourcent: number): number {
  const a = ACIDES[acide];
  const p = concentrationPermise(acide, pourcent);
  const i = Math.max(1, a.densites.findIndex(([x]) => x >= p));
  const [x0, d0] = a.densites[i - 1]!, [x1, d1] = a.densites[i]!;
  const densite = d0 + ((d1 - d0) * (p - x0)) / (x1 - x0);
  return (p * densite * 10) / a.masseMolaire;
}

/** Le nom d'un acide avec sa concentration, tel qu'il s'affiche et s'écrit dans la recette : « Acide lactique 80 % ». */
export const nomDeLAcide = (acide: Acide, pourcent: number): string =>
  `${ACIDES[acide].nom} ${String(Math.round(concentrationPermise(acide, pourcent) * 10) / 10).replace(".", ",")} %`;

/** La concentration qu'un nom d'ingrédient annonce (« Lactic Acid 88% », « Acide lactique 87,5 % »), ou null. */
export function concentrationDuNom(acide: Acide, nom: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(nom);
  if (!m) return null;
  const p = Number(m[1]!.replace(",", "."));
  const [min, max] = ACIDES[acide].plage;
  return p >= min && p <= max ? p : null;
}

/** Le calcium minimum que le calcul des sels atteint, en mg/L : sa valeur par défaut et la plage qu'on peut régler. */
export const CALCIUM_MINIMUM = { defaut: 50, plage: [50, 150] } as const;

/** Un calcium minimum ramené dans sa plage ; ce qui n'est pas un nombre prend la valeur par défaut. */
export function calciumMinimumPermis(x: unknown): number {
  const [min, max] = CALCIUM_MINIMUM.plage;
  return typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : CALCIUM_MINIMUM.defaut;
}

export type Produits = Partial<Record<Sel | Acide, boolean>>;
export const PRODUITS_PAR_DEFAUT: Produits = { gypse: true, chlorure: true, epsom: true, sel: true, bicarbonate: true, lactique: true };

// ── Ce que demande le style ────────────────────────────────────────────────────────────────────────────────────────
type Plage = readonly [number, number];
export interface Rangee {
  id: string;
  fermentation: "lager" | "ale";
  force: "légère" | "moyenne" | "forte";
  couleur: "pâle" | "ambrée" | "foncée";
  ca: Plage; alc: Plage; so4: Plage; cl: Plage; ra: Plage;
  acidifier: "oui" | "peut-être" | "non";
}
const r = (id: string, fermentation: Rangee["fermentation"], force: Rangee["force"], couleur: Rangee["couleur"], ca: Plage, alc: Plage, so4: Plage, cl: Plage, ra: Plage, acidifier: Rangee["acidifier"]): Rangee =>
  ({ id, fermentation, force, couleur, ca, alc, so4, cl, ra, acidifier });
export const RANGEES: Rangee[] = [
  r("lager-legere-pale", "lager", "légère", "pâle", [50, 50], [0, 40], [0, 50], [50, 100], [-60, 0], "oui"),
  r("lager-moyenne-pale", "lager", "moyenne", "pâle", [50, 75], [0, 40], [50, 150], [50, 100], [-60, 0], "oui"),
  r("lager-moyenne-ambree", "lager", "moyenne", "ambrée", [50, 75], [40, 120], [0, 100], [50, 150], [0, 60], "peut-être"),
  r("lager-moyenne-foncee", "lager", "moyenne", "foncée", [50, 75], [80, 120], [0, 50], [50, 150], [40, 80], "non"),
  r("lager-forte-ambree", "lager", "forte", "ambrée", [50, 75], [40, 80], [0, 100], [50, 150], [0, 60], "peut-être"),
  r("lager-forte-foncee", "lager", "forte", "foncée", [50, 100], [80, 150], [0, 100], [50, 100], [60, 120], "non"),
  r("ale-legere-pale", "ale", "légère", "pâle", [50, 100], [0, 80], [100, 200], [50, 100], [-60, 0], "oui"),
  r("ale-legere-ambree", "ale", "légère", "ambrée", [50, 150], [40, 120], [100, 200], [50, 100], [0, 60], "peut-être"),
  r("ale-legere-foncee", "ale", "légère", "foncée", [50, 75], [80, 150], [50, 150], [50, 100], [30, 90], "peut-être"),
  r("ale-moyenne-pale-douce", "ale", "moyenne", "pâle", [50, 100], [0, 80], [0, 50], [0, 100], [-30, 0], "oui"),
  r("ale-moyenne-pale-amere", "ale", "moyenne", "pâle", [50, 150], [40, 120], [100, 400], [0, 100], [-30, 30], "peut-être"),
  r("ale-moyenne-ambree", "ale", "moyenne", "ambrée", [50, 150], [40, 120], [100, 300], [50, 100], [0, 60], "non"),
  r("ale-moyenne-foncee", "ale", "moyenne", "foncée", [50, 75], [80, 160], [50, 150], [50, 150], [60, 120], "non"),
  r("ale-forte-pale", "ale", "forte", "pâle", [50, 100], [0, 40], [50, 100], [50, 100], [-30, 0], "peut-être"),
  r("ale-forte-ambree", "ale", "forte", "ambrée", [50, 100], [40, 120], [50, 100], [50, 150], [0, 60], "non"),
  r("ale-forte-foncee", "ale", "forte", "foncée", [50, 75], [120, 200], [50, 150], [50, 150], [120, 200], "non"),
];
const rangee = (id: string): Rangee => RANGEES.find((x) => x.id === id)!;

// Les styles que le livre nomme (tableaux 18b et 19b), en codes BJCP 2021. Un style nommé dans deux rangées (une
// version claire et une foncée) est départagé par la couleur de la recette.
const STYLES_DU_LIVRE: Record<string, string[]> = {
  "1A": ["lager-legere-pale"], "1B": ["lager-legere-pale"], "4A": ["lager-legere-pale"], "3B": ["lager-legere-pale"],
  "2A": ["lager-moyenne-pale"], "5D": ["lager-moyenne-pale"], "5C": ["lager-moyenne-pale"],
  "7A": ["lager-moyenne-ambree"], "6A": ["lager-moyenne-ambree"],
  "2C": ["lager-moyenne-foncee"], "8A": ["lager-moyenne-foncee"], "8B": ["lager-moyenne-foncee"],
  "4C": ["lager-forte-ambree"], "6C": ["lager-forte-ambree", "lager-forte-foncee"], "9A": ["lager-forte-ambree", "lager-forte-foncee"],
  "9B": ["lager-forte-foncee"], "9C": ["lager-forte-foncee"],
  "18A": ["ale-moyenne-pale-douce", "ale-legere-pale"], "1D": ["ale-legere-pale"], "11A": ["ale-legere-pale", "ale-legere-ambree"], "11B": ["ale-legere-pale", "ale-legere-ambree"],
  "13A": ["ale-legere-ambree"], "14A": ["ale-legere-ambree"], "14B": ["ale-legere-ambree"], "14C": ["ale-legere-ambree"],
  "13B": ["ale-legere-foncee", "ale-moyenne-foncee"], "13C": ["ale-legere-foncee", "ale-moyenne-foncee"], "15B": ["ale-legere-foncee", "ale-moyenne-foncee"],
  "10A": ["ale-moyenne-pale-douce"], "24A": ["ale-moyenne-pale-douce"], "1C": ["ale-moyenne-pale-douce"], "5B": ["ale-moyenne-pale-douce"],
  "18B": ["ale-moyenne-pale-amere"], "21A": ["ale-moyenne-pale-amere"], "22A": ["ale-moyenne-pale-amere"], "25B": ["ale-moyenne-pale-amere", "ale-moyenne-ambree"],
  "7B": ["ale-moyenne-ambree"], "19B": ["ale-moyenne-ambree"], "11C": ["ale-moyenne-ambree"], "15A": ["ale-moyenne-ambree"], "19A": ["ale-moyenne-ambree"], "12C": ["ale-moyenne-ambree"], "24B": ["ale-moyenne-ambree"],
  "19C": ["ale-moyenne-foncee"], "20A": ["ale-moyenne-foncee"], "16A": ["ale-moyenne-foncee"], "16B": ["ale-moyenne-foncee"], "16D": ["ale-moyenne-foncee", "ale-forte-foncee"], "20B": ["ale-moyenne-foncee", "ale-forte-foncee"], "10B": ["ale-moyenne-foncee"],
  "25A": ["ale-forte-pale"], "25C": ["ale-forte-pale"], "26C": ["ale-forte-pale"],
  "17C": ["ale-forte-ambree"], "24C": ["ale-forte-ambree"], "26B": ["ale-forte-ambree"], "17B": ["ale-forte-ambree", "ale-forte-foncee"], "17D": ["ale-forte-ambree"], "22C": ["ale-forte-ambree"],
  "20C": ["ale-forte-foncee"], "10C": ["ale-forte-foncee"], "26D": ["ale-forte-foncee"],
};
/** Le livre (2013) ignore la NEIPA : Brewfather lui donne deux fois plus de chlorures que de sulfates. */
const RAPPORT_IMPOSE: Record<string, number> = { "21C": 0.5 };

export { codeStyle };

const couleurDe = (srm: number): Rangee["couleur"] => (srm < 9 ? "pâle" : srm < 18 ? "ambrée" : "foncée");

/**
 * D'où vient la rangée : `livre` (le style y est nommé), `style` (le milieu des plages du style, lues dans le fichier ou
 * retrouvées par l'appli d'après le style) ou `recette` (le style n'a pas de plages : les chiffres de la recette).
 */
export type RangeeChoisie = Rangee & {
  selon: "livre" | "style" | "recette";
  /** Le livre range ce style dans deux rangées, une claire et une foncée : la couleur de la recette a départagé. */
  deuxRangees: boolean;
};

/** Le milieu des plages du style : celles du fichier, ou celles du style quand l'appli le connaît (ticket n° 51). */
function milieuDuStyle(recette: RecetteBeerJson): { points: number | null; ibu: number | null; srm: number | null } {
  const ecrit = recette.style, connu = styleDe(recette);
  const milieu = <T>(p: { minimum?: T; maximum?: T } | undefined, val: (x: T) => number) =>
    p?.minimum && p.maximum ? (val(p.minimum) + val(p.maximum)) / 2 : null;
  return {
    points: milieu(ecrit?.original_gravity, platoVersPoints) ?? (connu ? ((connu.og[0] + connu.og[1]) / 2 - 1) * 1000 : null),
    ibu: milieu(ecrit?.international_bitterness_units, (x) => x.value) ?? (connu ? (connu.ibu[0] + connu.ibu[1]) / 2 : null),
    srm: milieu(ecrit?.color, toSrm) ?? (connu ? (connu.srm[0] + connu.srm[1]) / 2 : null),
  };
}

/**
 * La rangée du livre pour cette recette. Un style que le livre nomme est rangé comme lui (deux rangées, une claire et
 * une foncée : la couleur de la recette départage). Un autre se range d'après le milieu des plages de son style, que la
 * recette n'y entre pas ou qu'elle en sorte (ticket n° 51) ; sans plages de style, d'après `chiffres` : la DI (°P), les
 * IBU et la couleur (SRM) de la recette. `lager` : la levure est une levure de lager, pour une recette sans style connu.
 */
export function rangeeDe(recette: RecetteBeerJson, chiffres: { di: number; ibu: number; srm: number }, lager = false): RangeeChoisie {
  const code = codeStyle(recette);
  const nommees = code ? STYLES_DU_LIVRE[code] : undefined;
  if (nommees) {
    const couleur = couleurDe(chiffres.srm);
    return { ...rangee(nommees.find((id) => rangee(id).couleur === couleur) ?? nommees[0]!), selon: "livre", deuxRangees: nommees.length > 1 };
  }
  const style = milieuDuStyle(recette);
  const selon = style.points !== null && style.ibu !== null && style.srm !== null ? "style" : "recette";
  const points = style.points ?? platoVersPoints({ unit: "plato", value: chiffres.di });
  const ibu = style.ibu ?? chiffres.ibu;
  const couleur = couleurDe(style.srm ?? chiffres.srm);
  const n = code ? parseInt(code, 10) : NaN;
  const estLager = code ? (n >= 1 && n <= 9 && code !== "5B" && code !== "7B") || code === "19B" : lager;
  const force = points < 45 ? "legere" : points < 65 ? "moyenne" : "forte";
  const c = couleur === "pâle" ? "pale" : couleur === "ambrée" ? "ambree" : "foncee";
  const id = estLager
    ? (c === "pale" ? (force === "legere" ? "lager-legere-pale" : "lager-moyenne-pale") : `lager-${force === "forte" ? "forte" : "moyenne"}-${c}`)
    : force === "moyenne" && c === "pale" ? (ibu > 35 ? "ale-moyenne-pale-amere" : "ale-moyenne-pale-douce") : `ale-${force}-${c}`;
  return { ...rangee(id), selon, deuxRangees: false };
}
function platoVersPoints(g: { unit: string; value: number }): number {
  const sg = g.unit === "sg" ? g.value : 1 + g.value / (258.6 - (g.value / 258.2) * 227.1);
  return (sg - 1) * 1000;
}

export const LIMITES = { mg: [0, 30] as Plage, na: [0, 100] as Plage, so4: 500, cl: 200, gout: 50 };

export interface Objectif {
  rangee: Rangee;
  /** Rapport sulfates / chlorures du style, et celui visé (le curseur peut s'en écarter). */
  recommande: number;
  rapport: number;
  suitLeStyle: boolean;
  so4: number;
  cl: number;
  plages: Record<Ion, Plage>;
}

/** L'objectif d'eau : le bas des plages, 50 mg/L au moins de sulfates et de chlorures, au rapport voulu. */
export function objectifEau(recette: RecetteBeerJson, rg: Rangee, rapportVoulu: number | null = null): Objectif {
  const bas = (p: Plage) => Math.min(Math.max(LIMITES.gout, p[0]), p[1]);
  const code = codeStyle(recette);
  const recommande: number = (code ? RAPPORT_IMPOSE[code] : undefined) ?? bas(rg.so4) / bas(rg.cl);
  const rapport = rapportVoulu ?? recommande;
  const suitLeStyle = rapportVoulu === null || Math.abs(rapportVoulu - recommande) < 0.05;
  const niveau = rapport >= 1 ? { so4: LIMITES.gout * rapport, cl: LIMITES.gout } : { so4: LIMITES.gout, cl: LIMITES.gout / rapport };
  const so4: Plage = suitLeStyle ? [rg.so4[0], Math.max(rg.so4[1], niveau.so4)] : [LIMITES.gout, LIMITES.so4];
  const cl: Plage = suitLeStyle ? [rg.cl[0], Math.max(rg.cl[1], niveau.cl)] : [LIMITES.gout, LIMITES.cl];
  return { rangee: rg, recommande, rapport, suitLeStyle, ...niveau, plages: { ca: rg.ca, mg: LIMITES.mg, na: LIMITES.na, so4, cl, hco3: [rg.alc[0] * 1.22, rg.alc[1] * 1.22] } };
}

// ── Sels et ions ───────────────────────────────────────────────────────────────────────────────────────────────────
export type Sels = Partial<Record<Sel, number>>;

/** Ions d'une eau après les sels (`grammes` de chaque sel dans `litres`). */
export function ionsApres(depart: Ions, grammes: Sels, litres: number): Ions {
  const ions = { ...depart };
  if (!(litres > 0)) return ions;
  for (const [sel, g] of Object.entries(grammes) as [Sel, number][]) {
    if (!(g > 0)) continue;
    for (const [ion, mg] of Object.entries(SELS[sel].ions) as [Ion, number][]) ions[ion] += (g / litres) * mg;
  }
  return ions;
}

/**
 * Concentrations de sels (g/L) qui approchent l'objectif avec les seuls produits cochés : recherche coordonnée,
 * chaque sortie de plage coûtant 25 fois plus qu'un écart à la cible. `depuis` : d'où part la recherche (de rien, sinon).
 */
function approcher(depart: Ions, o: Objectif, produits: Produits, depuis: Sels = {}): Sels {
  const sels = SELS_DU_GOUT.filter((k) => produits[k]);
  const c: Sels = Object.fromEntries(sels.map((k) => [k, depuis[k] ?? 0]));
  const hors = (v: number, bas: number, haut: number) => (Math.max(0, bas - v, v - haut) / Math.max(bas, 1)) ** 2;
  const ecart = (cc: Sels) => {
    const i = ionsApres(depart, cc, 1);
    return ((i.so4 - o.so4) / o.so4) ** 2 + ((i.cl - o.cl) / o.cl) ** 2
      + 25 * (hors(i.ca, ...o.plages.ca) + hors(i.mg, ...LIMITES.mg) + hors(i.na, ...LIMITES.na) + hors(i.so4, 0, LIMITES.so4) + hors(i.cl, 0, LIMITES.cl)
        + (o.suitLeStyle ? hors(i.so4, ...o.plages.so4) + hors(i.cl, ...o.plages.cl) : 0))
      + 1e-4 * Object.values(cc).reduce((a, v) => a + (v ?? 0) ** 2, 0);
  };
  for (let tour = 0; tour < 40; tour++) for (const k of sels) {
    let a = 0, b = 2;
    for (let n = 0; n < 40; n++) {
      const m1 = a + (b - a) / 3, m2 = b - (b - a) / 3;
      if (ecart({ ...c, [k]: m1 }) <= ecart({ ...c, [k]: m2 })) b = m2; else a = m1;
    }
    c[k] = (a + b) / 2 < 1e-4 ? 0 : (a + b) / 2;
  }
  return c;
}

/**
 * Les sels proposés (g/L), avec les seuls produits cochés : l'objectif du style, puis, si le calcium reste sous le
 * minimum réglé, des sulfates et des chlorures visés plus haut, ensemble, juste assez pour qu'il l'atteigne. Le rapport
 * du goût choisi ne change pas ; les plafonds du livre (`LIMITES`) tiennent toujours. Un minimum au bas de la plage du
 * style (50, la valeur par défaut) ne change rien : le calcul tient déjà le calcium dans cette plage. Sans sel de
 * calcium coché, rien ne s'ajoute pour lui.
 */
export function proposerSels(depart: Ions, o: Objectif, produits: Produits, calciumMinimum: number = CALCIUM_MINIMUM.defaut): Sels {
  const base = approcher(depart, o, produits);
  const minimum = calciumMinimumPermis(calciumMinimum);
  // Atteint au demi-milligramme près : l'écran arrondit au milligramme.
  if (minimum <= o.plages.ca[0] || ionsApres(depart, base, 1).ca >= minimum - 0.5) return base;
  // Le calcium que donnent, au plus, des sulfates et des chlorures visés `f` fois plus haut : tout ce qui manque de
  // sulfates en gypse, tout ce qui manque de chlorures en chlorure de calcium, si on les a.
  if (!produits.gypse && !produits.chlorure) return base;
  const gypse = (f: number) => (produits.gypse ? Math.max(0, o.so4 * f - depart.so4) / SELS.gypse.ions.so4 : 0);
  const chlorure = (f: number) => (produits.chlorure ? Math.max(0, o.cl * f - depart.cl) / SELS.chlorure.ions.cl : 0);
  const calcium = (f: number) => depart.ca + gypse(f) * SELS.gypse.ions.ca + chlorure(f) * SELS.chlorure.ions.ca;
  // Le plus petit `f` qui y mène, de 1 (le goût du style suffit, en changeant de sels) aux plafonds du livre.
  let f = 1, haut = Math.max(1, Math.min(LIMITES.so4 / o.so4, LIMITES.cl / o.cl));
  if (calcium(haut) <= minimum) f = haut;
  else if (calcium(1) < minimum) {
    for (let n = 0; n < 40; n++) { const m = (f + haut) / 2; if (calcium(m) < minimum) f = m; else haut = m; }
    f = haut;
  }
  // Le calcium se tient désormais au-dessus du minimum, et les plages s'ouvrent jusqu'aux nouvelles cibles, pour que
  // le calcul n'y résiste pas. La recherche part de ces deux sels de calcium ; les autres complètent le goût.
  const ouvert = (p: Plage, v: number): Plage => [p[0], Math.max(p[1], v)];
  return approcher(depart, {
    ...o, so4: o.so4 * f, cl: o.cl * f,
    plages: { ...o.plages, ca: [minimum, Math.max(o.plages.ca[1], minimum)], so4: ouvert(o.plages.so4, o.so4 * f), cl: ouvert(o.plages.cl, o.cl * f) },
  }, produits, { gypse: gypse(f), chlorure: chlorure(f) });
}

/** Grammes à peser : au gramme près dès 100 L d'eau, au dixième de gramme en dessous. */
export const arrondiSel = (g: number, litres: number): number => (litres >= 100 ? Math.round(g) : Math.round(g * 10) / 10);

/**
 * Les grammes à peser pour des sels exacts : `arrondiSel`, sauf quand l'arrondi le plus proche fait passer un ion sous
 * le bas de sa plage (il y était avec les grammes exacts). Un seul sel monte alors d'un cran de l'arrondi (0,1 g sous
 * 100 L d'eau, 1 g à partir de 100 L) : un sel que la proposition contient déjà, qui apporte cet ion, et qui ne fait
 * sortir aucun ion du haut de sa plage, lue au sens strict ; entre plusieurs, celui qui change le moins les autres ions.
 * Sans sel qui convienne, l'arrondi au plus proche reste (ticket n° 105, réponses de l'administrateur du 15 décembre
 * 2026). Les bicarbonates, que l'acide règle, n'y entrent pas.
 */
export function arrondirLesSels(exacts: Sels, litres: number, depart: Ions, plages: Record<Ion, Plage>): Sels {
  const g: Sels = {};
  for (const [k, x] of Object.entries(exacts) as [Sel, number][]) g[k] = arrondiSel(x, litres);
  if (litres > 0) {
    const cran = litres >= 100 ? 1 : 0.1;
    const exact = ionsApres(depart, exacts, litres);
    const ions = Object.keys(plages) as Ion[];
    for (const ion of ["ca", "mg", "na", "so4", "cl"] as const) {
      const bas = plages[ion][0], avant = ionsApres(depart, g, litres);
      // Le calcul vise le bas de la plage : les grammes exacts y sont, au centième de mg/L près.
      if (exact[ion] < bas - 0.01 || avant[ion] >= bas) continue;
      let choisi: { sel: Sel; ecart: number } | null = null;
      for (const k of Object.keys(exacts) as Sel[]) {
        if (!(ion in SELS[k].ions) || !(g[k]! > 0)) continue;
        const essai = { ...g, [k]: Math.round((g[k]! + cran) * 10) / 10 }, apres = ionsApres(depart, essai, litres);
        // La plage au sens strict : aucun ion qui monte ne finit au-dessus du haut de la sienne.
        if (ions.some((i) => apres[i] > avant[i] && apres[i] > plages[i][1])) continue;
        const ecart = ions.reduce((t, i) => (i === ion ? t : t + Math.abs(apres[i] - avant[i])), 0);
        if (!choisi || ecart < choisi.ecart) choisi = { sel: k, ecart };
      }
      if (choisi) g[choisi.sel] = Math.round((g[choisi.sel]! + cran) * 10) / 10;
    }
  }
  return Object.fromEntries(Object.entries(g).filter(([, x]) => x > 0));
}

// ── pH d'empâtage ──────────────────────────────────────────────────────────────────────────────────────────────────
export const TAMPON = 35;   // mEq par kg de grain et par unité de pH

/** pH d'un malt à l'eau distillée, d'après sa nature (devinée de son nom) et sa couleur en EBC. */
export function phDistille(f: AjoutFermentescible): number {
  const ebc = f.color ? toSrm(f.color) * 1.97 : 5;
  const nom = f.name;
  if (/acid|acide|sauer/i.test(nom)) return 3.4;
  if (ebc >= 400 || /torr|roast|chocolat|black|noir|carafa/i.test(nom)) return 4.7;
  if (/crystal|cara|caramel/i.test(nom)) return 5.22 - 0.00245 * ebc;
  if (/flocon|flake/i.test(nom)) return 6.0;
  return 5.78 - 0.0035 * ebc;
}

/** Alcalinité résiduelle de Kolbach, en mEq/L. */
export const alcaliniteResiduelle = (i: Ions): number => i.hco3 / 61.02 - i.ca / 20.04 / 3.5 - i.mg / 12.15 / 7;

export interface TraitementEau {
  empatage: Sels;
  rincage: Sels;
  acide: Acide;
  /**
   * La concentration de cet acide, en % : celle que la recette écrit dans le nom de l'ingrédient, sinon celle du bidon
   * (Réglages). Absente : la concentration par défaut.
   */
  concentration?: number;
  /** mL d'acide dans l'eau d'empâtage et dans l'eau de rinçage. */
  acideEmpatage: number;
  acideRincage: number;
}

export interface CalculEau {
  empatage: Ions;
  /** Eau d'empâtage après les sels et l'acide (l'acide neutralise les bicarbonates). */
  empatageTraitee: Ions;
  rincageTraitee: Ions;
  phDistille: number | null;
  alcaliniteResiduelle: number;
  phSansAcide: number | null;
  ph: number | null;
  /** mL d'acide qui amènent le pH visé ; pour le rinçage, qui neutralisent 85 % de l'alcalinité. */
  acidePropose: number;
  acideRincagePropose: number;
  /** g de bicarbonate de soude si le pH reste trop bas sans acide. */
  bicarbonatePropose: number;
}

export function calculerEau(recette: RecetteBeerJson, eauEmpatage: number, eauRincage: number, depart: Ions, t: TraitementEau, phVise: number): CalculEau {
  const grains = grainsEmpates(lireFermentescibles(recette));
  const kg = grains.reduce((a, f) => a + f.kg, 0);
  const force = forceDeLAcide(t.acide, t.concentration ?? CONCENTRATIONS_PAR_DEFAUT[t.acide]);
  const empatage = ionsApres(depart, t.empatage, eauEmpatage), rincage = ionsApres(depart, t.rincage, eauRincage);
  const phDI = kg > 0 ? grains.reduce((a, f) => a + f.kg * phDistille(f.ajout), 0) / kg : null;
  const ra = alcaliniteResiduelle(empatage);
  const rapport = kg > 0 ? eauEmpatage / kg : 0;
  const phSansAcide = phDI !== null ? phDI + (ra * rapport) / TAMPON : null;
  const ph = phSansAcide !== null ? phSansAcide - (t.acideEmpatage * force) / (TAMPON * kg) : null;
  const neutralise = (i: Ions, ml: number, v: number): Ions => ({ ...i, hco3: v > 0 ? Math.max(0, i.hco3 - ((ml * force) / v) * 61.02) : i.hco3 });
  return {
    empatage,
    empatageTraitee: neutralise(empatage, t.acideEmpatage, eauEmpatage),
    rincageTraitee: neutralise(rincage, t.acideRincage, eauRincage),
    phDistille: phDI,
    alcaliniteResiduelle: ra,
    phSansAcide,
    ph,
    acidePropose: phSansAcide !== null ? Math.max(0, ((phSansAcide - phVise) * TAMPON * kg) / force) : 0,
    acideRincagePropose: Math.max(0, (0.85 * (rincage.hco3 / 61.02) * eauRincage) / force),
    bicarbonatePropose: phSansAcide !== null && phSansAcide < phVise - 0.02 ? ((phVise - phSansAcide) * TAMPON * kg) / (1000 / 84.01) : 0,
  };
}

/**
 * Le traitement automatique : sels du goût proposés avec les produits cochés, jusqu'au calcium minimum réglé, même
 * concentration au rinçage (le minimum y vaut donc aussi),
 * bicarbonate (ou craie) si le pH reste trop bas sans acide, puis l'acide qui vise le pH choisi, à la concentration
 * du bidon (`acides`).
 */
export function traitementAutomatique(recette: RecetteBeerJson, eauEmpatage: number, eauRincage: number, depart: Ions, o: Objectif, produits: Produits, phVise: number, acide: Acide = "lactique", acides: Concentrations = CONCENTRATIONS_PAR_DEFAUT, calciumMinimum: number = CALCIUM_MINIMUM.defaut): TraitementEau {
  const c = proposerSels(depart, o, produits, calciumMinimum);
  const grammes = (v: number): Sels => arrondirLesSels(Object.fromEntries(Object.entries(c).map(([k, cc]) => [k, (cc ?? 0) * v])), v, depart, o.plages);
  const choisi: Acide = produits[acide] ? acide : (Object.keys(ACIDES) as Acide[]).find((a) => produits[a]) ?? acide;
  const t: TraitementEau = { empatage: grammes(eauEmpatage), rincage: grammes(eauRincage), acide: choisi, concentration: concentrationPermise(choisi, acides[choisi]), acideEmpatage: 0, acideRincage: 0 };
  let w = calculerEau(recette, eauEmpatage, eauRincage, depart, t, phVise);
  if (w.bicarbonatePropose > 0 && (produits.bicarbonate || produits.craie)) {
    const sel: Sel = produits.bicarbonate ? "bicarbonate" : "craie";
    const g = sel === "bicarbonate" ? w.bicarbonatePropose : w.bicarbonatePropose * (100.09 / 2 / 84.01);
    t.empatage = { ...t.empatage, [sel]: arrondiSel(g, eauEmpatage) };
    w = calculerEau(recette, eauEmpatage, eauRincage, depart, t, phVise);
  }
  if (produits[choisi]) {
    t.acideEmpatage = Math.round(w.acidePropose * 10) / 10;
    t.acideRincage = Math.round(w.acideRincagePropose * 10) / 10;
  }
  return t;
}

