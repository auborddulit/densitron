// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les réglages de Densitron (prototype, écran Réglages ; étape 7) : unités et méthodes de calcul, produits pour l'eau,
// votre eau, seuils des alertes, vos fournisseurs, licence proposée au partage. Ils vivent dans un petit fichier sur le Nextcloud, à
// côté des recettes (« reglages-densitron.json »), pour que le téléphone et l'ordinateur partagent les mêmes (décidé
// le 3 décembre 2026) ; jamais dans un fichier recette. La couleur d'accent, elle, reste propre à chaque appareil
// (apparence.ts).
//
// Deux appareils peuvent changer des réglages différents en même temps : chacun note les clés qu'il a changées, et la
// synchronisation fusionne clé par clé (fusionnerReglages) au lieu d'écraser le fichier.

import type { Contexte } from "./analyse.ts";
import type { MaterielBeerJson } from "./beerjson.ts";
import type { ReglagesCalcul } from "./calculs.ts";
import { ACIDES, CALCIUM_MINIMUM, CONCENTRATIONS_PAR_DEFAUT, IONS, PRODUITS_PAR_DEFAUT, SELS, calciumMinimumPermis, concentrationPermise, type Acide, type Concentrations, type Ion, type Ions, type Produits } from "./eau.ts";
import { PLAGES_REGLAGES } from "./amertume.ts";
import type { EauDepart, PrelevementEau } from "./reference.ts";

export type UniteCouleur = "EBC" | "SRM";
export type Licence = "cc0" | "cc-by" | "cc-by-sa" | "aucune";
export const LICENCES: Record<Licence, string> = {
  cc0: "CC0 1.0 : domaine public",
  "cc-by": "CC BY 4.0 : citer l’auteur",
  "cc-by-sa": "CC BY-SA 4.0 : citer, partager à l’identique",
  aucune: "Aucune",
};

/** Le réglage d'une règle d'alerte : active ou non, et ses seuils changés (les autres gardent leur valeur). */
export interface ReglageRegle { actif?: boolean; seuils?: Record<string, number> }
export type ReglagesAlertes = Record<string, ReglageRegle>;

/**
 * Vos fournisseurs (Réglages › Mes fournisseurs, ticket n° 11) : les fabricants de fermentescibles et les laboratoires
 * de levures chez qui vous achetez, par ordre alphabétique. Chaque liste vaut pour elle-même (Coopers et Muntons sont
 * dans les deux) ; vide, le choix d'un ingrédient montre tout le catalogue. Le réglage ne touche que ce choix.
 */
export interface Fournisseurs { fabricants: string[]; laboratoires: string[] }
export type ListeDeFournisseurs = keyof Fournisseurs;

export interface Reglages {
  couleur: UniteCouleur;
  amertume: "Tinseth" | "Rager";
  couleurCalculee: "Morey" | "Daniels";
  /** Part d'une ébullition complète pour le houblon à l'empâtage, en %. */
  houblonEmpatage: number;
  /** Majoration du houblon de premier moût, en %. */
  premierMout: number;
  /** Le point d'ébullition de la brasserie, en °C : 100 au niveau de la mer, moins en altitude (ticket n° 98). */
  pointEbullition: number;
  produits: Produits;
  /** La concentration de vos acides, en % de la masse, comme sur le bidon : leur force en découle. */
  acides: Concentrations;
  /** Le calcium que le calcul des sels atteint au moins, en mg/L : 50 (le bas des plages de « Water ») à 150. */
  calciumMinimum: number;
  /** Le volume en fermenteur d'une recette nouvelle, en litres : elle le prend à sa création, rien d'autre ne le lit. */
  volumeHabituel: number;
  /** Le rendement d'une recette nouvelle, en % : elle le prend à sa création, rien d'autre ne le lit. */
  rendementHabituel: number;
  /** Votre eau : l'analyse utilisée par les recettes qui n'en écrivent pas. Null : aucune, l'eau ne se calcule pas. */
  eau: EauDepart | null;
  alertes: ReglagesAlertes;
  fournisseurs: Fournisseurs;
  licence: Licence;
  /**
   * Le volume sous le faux fond de chaque matériel, en litres (ticket n° 105), rattaché au nom du fichier du matériel
   * (« salle.beerjson ») : BeerJSON n'a pas ce champ, il ne va jamais dans le fichier du matériel. Renommer le matériel
   * garde l'entrée (son fichier ne change pas de nom) ; le supprimer la supprime ; une entrée sans matériel s'ignore.
   */
  sousFauxFond: Record<string, number>;
}

/** Les bornes du volume et du rendement habituels : celles de l'éditeur de recette. */
export const PLAGES_RECETTE_NOUVELLE = { volumeHabituel: [0.5, 100000], rendementHabituel: [20, 100] } as const;

export const REGLAGES_PAR_DEFAUT: Reglages = {
  couleur: "EBC",
  amertume: "Tinseth",
  couleurCalculee: "Morey",
  houblonEmpatage: 20,
  premierMout: 10,
  pointEbullition: 100,
  produits: Object.fromEntries([...Object.keys(SELS), ...Object.keys(ACIDES)].map((k) => [k, !!PRODUITS_PAR_DEFAUT[k as keyof Produits]])) as Produits,
  acides: CONCENTRATIONS_PAR_DEFAUT,
  calciumMinimum: CALCIUM_MINIMUM.defaut,
  volumeHabituel: 20,
  rendementHabituel: 72,
  eau: null,
  alertes: {},
  fournisseurs: { fabricants: [], laboratoires: [] },
  licence: "cc-by",
  sousFauxFond: {},
};

/** Les bornes du volume sous le faux fond, celles des volumes du matériel, en litres. */
export const PLAGE_SOUS_FAUX_FOND = [0, 100000] as const;
/** Le nom du fichier d'un matériel, clé de son volume sous le faux fond : « materiel/salle.beerjson » → « salle.beerjson ». */
export const fichierDuMateriel = (chemin: string): string => chemin.slice(chemin.lastIndexOf("/") + 1);
const NOM_DE_FICHIER_MATERIEL = /^[^/\\]+\.beerjson$/;

export const NOM_DU_FICHIER_REGLAGES = "reglages-densitron.json";

const nombre = (x: unknown, [min, max]: readonly [number, number], defaut: number) =>
  typeof x === "number" && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : defaut;
const objet = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);

function lireEau(x: unknown): EauDepart | null {
  const o = objet(x), ions = objet(o?.ions);
  if (!o || !ions || typeof o.nom !== "string") return null;
  const lu = {} as Ions;
  for (const [k] of IONS) {
    const v = ions[k];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 5000) return null;
    lu[k as Ion] = v;
  }
  const eau: EauDepart = { nom: o.nom.slice(0, 120), source: typeof o.source === "string" ? o.source.slice(0, 200) : "Analyse saisie.", ions: lu };
  const historique = lireHistorique(o.historique);
  if (historique.length) eau.historique = historique;
  if (o.base === "dernier" || o.base === "moyenne") eau.base = o.base;
  return eau;
}

/** Les prélèvements Hub'eau gardés avec votre eau ; une ligne bizarre est laissée, jamais tout le reste. */
function lireHistorique(x: unknown): PrelevementEau[] {
  if (!Array.isArray(x)) return [];
  const out: PrelevementEau[] = [];
  for (const p of x.slice(-200)) {
    const o = objet(p), ions = objet(o?.ions);
    if (!o || !ions || typeof o.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.date)) continue;
    const lu: Partial<Ions> = {};
    for (const [k] of IONS) {
      const v = ions[k];
      if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 5000) lu[k as Ion] = v;
    }
    if (Object.keys(lu).length) out.push({ date: o.date, ions: lu });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

function lireAlertes(x: unknown): ReglagesAlertes {
  const o = objet(x);
  if (!o) return {};
  const out: ReglagesAlertes = {};
  for (const [id, v] of Object.entries(o)) {
    const r = objet(v);
    if (!r) continue;
    const seuils: Record<string, number> = {};
    for (const [cle, s] of Object.entries(objet(r.seuils) ?? {})) if (typeof s === "number" && Number.isFinite(s)) seuils[cle] = s;
    out[id] = { ...(typeof r.actif === "boolean" ? { actif: r.actif } : {}), ...(Object.keys(seuils).length ? { seuils } : {}) };
  }
  return out;
}

/** Une liste de fournisseurs, rangée et sans doublon ; un nom bizarre est laissé, jamais le reste. */
function lireNoms(x: unknown): string[] {
  if (!Array.isArray(x)) return [];
  const noms = new Set<string>();
  for (const n of x.slice(0, 500)) if (typeof n === "string" && n.trim() && n.trim().length <= 120) noms.add(n.trim());
  return rangerNoms(noms);
}
const rangerNoms = (noms: Iterable<string>) => [...noms].sort((a, b) => a.localeCompare(b, "fr"));

function lireFournisseurs(x: unknown): Fournisseurs {
  const o = objet(x);
  return { fabricants: lireNoms(o?.fabricants), laboratoires: lireNoms(o?.laboratoires) };
}

/** Les volumes sous le faux fond ; une entrée bizarre est laissée, jamais le reste ; hors bornes, elle y revient. */
function lireSousFauxFond(x: unknown): Record<string, number> {
  const o = objet(x);
  const out: Record<string, number> = {};
  for (const [fichier, v] of Object.entries(o ?? {}).slice(0, 500)) {
    if (!NOM_DE_FICHIER_MATERIEL.test(fichier) || fichier.length > 200 || typeof v !== "number" || !Number.isFinite(v)) continue;
    out[fichier] = nombre(v, PLAGE_SOUS_FAUX_FOND, 0);
  }
  return rangerCles(out);
}
const rangerCles = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** Les réglages d'un fichier : ce qui manque ou ne se lit pas prend sa valeur par défaut ; rien ne fait tomber l'appli. */
export function lireReglagesDuTexte(texte: string | null): Reglages {
  let o: Record<string, unknown> | null = null;
  try {
    o = objet(texte ? JSON.parse(texte) : null);
  } catch {
    o = null;
  }
  if (!o) return REGLAGES_PAR_DEFAUT;
  const d = REGLAGES_PAR_DEFAUT;
  const produits: Produits = {};
  const p = objet(o.produits);
  for (const k of [...Object.keys(SELS), ...Object.keys(ACIDES)] as (keyof Produits)[]) produits[k] = p && typeof p[k] === "boolean" ? (p[k] as boolean) : !!d.produits[k];
  const a = objet(o.acides);
  const acides = Object.fromEntries((Object.keys(ACIDES) as Acide[]).map((k) => [k, concentrationPermise(k, a?.[k])])) as Concentrations;
  return {
    couleur: o.couleur === "SRM" ? "SRM" : "EBC",
    amertume: o.amertume === "Rager" ? "Rager" : "Tinseth",
    couleurCalculee: o.couleurCalculee === "Daniels" ? "Daniels" : "Morey",
    houblonEmpatage: nombre(o.houblonEmpatage, PLAGES_REGLAGES.houblonEmpatage, d.houblonEmpatage),
    premierMout: nombre(o.premierMout, PLAGES_REGLAGES.premierMout, d.premierMout),
    pointEbullition: nombre(o.pointEbullition, PLAGES_REGLAGES.pointEbullition, d.pointEbullition),
    produits: p ? produits : d.produits,
    acides,
    calciumMinimum: calciumMinimumPermis(o.calciumMinimum),
    volumeHabituel: nombre(o.volumeHabituel, PLAGES_RECETTE_NOUVELLE.volumeHabituel, d.volumeHabituel),
    rendementHabituel: nombre(o.rendementHabituel, PLAGES_RECETTE_NOUVELLE.rendementHabituel, d.rendementHabituel),
    eau: lireEau(o.eau),
    alertes: lireAlertes(o.alertes),
    fournisseurs: lireFournisseurs(o.fournisseurs),
    licence: typeof o.licence === "string" && o.licence in LICENCES ? (o.licence as Licence) : d.licence,
    sousFauxFond: lireSousFauxFond(o.sousFauxFond),
  };
}

/** Le texte du fichier de réglages : stable (clés dans un ordre fixe), pour qu'un même réglage donne le même fichier. */
export function texteDesReglages(r: Reglages): string {
  return `${JSON.stringify({
    format: "densitron-reglages", version: 1,
    couleur: r.couleur, amertume: r.amertume, couleurCalculee: r.couleurCalculee,
    houblonEmpatage: r.houblonEmpatage, premierMout: r.premierMout, pointEbullition: r.pointEbullition,
    produits: r.produits, acides: r.acides, calciumMinimum: r.calciumMinimum,
    volumeHabituel: r.volumeHabituel, rendementHabituel: r.rendementHabituel, eau: r.eau, alertes: r.alertes,
    fournisseurs: r.fournisseurs, licence: r.licence, sousFauxFond: rangerCles(r.sousFauxFond),
  }, null, 2)}\n`;
}

/** Les réglages qui se changent d'un bloc, sous une seule clé. */
export type CleSimple = Exclude<keyof Reglages, "alertes" | "fournisseurs" | "sousFauxFond">;

/** Les clés d'un réglage, pour la fusion : une par réglage, une par règle d'alerte, une par fournisseur, une par matériel. */
export type CleReglage = CleSimple | `alertes.${string}` | `fournisseurs.${ListeDeFournisseurs}.${string}` | `sousFauxFond.${string}`;

/** Change un réglage et note la clé changée. */
export function changerReglage<K extends CleSimple>(r: Reglages, cle: K, valeur: Reglages[K]): { reglages: Reglages; cle: CleReglage } {
  return { reglages: { ...r, [cle]: valeur }, cle };
}
export function changerRegle(r: Reglages, id: string, f: (x: ReglageRegle) => ReglageRegle): { reglages: Reglages; cle: CleReglage } {
  return { reglages: { ...r, alertes: { ...r.alertes, [id]: f(r.alertes[id] ?? {}) } }, cle: `alertes.${id}` };
}

/** Le volume sous le faux fond d'un matériel, d'après son chemin ; null sans entrée. */
export function volumeSousFauxFondDe(r: Reglages, chemin: string): number | null {
  const v = r.sousFauxFond[fichierDuMateriel(chemin)];
  return typeof v === "number" ? v : null;
}

/** Règle (ou retire, avec null) le volume sous le faux fond d'un matériel, et note sa clé : une par matériel. */
export function changerSousFauxFond(r: Reglages, chemin: string, litres: number | null): { reglages: Reglages; cle: CleReglage } {
  const fichier = fichierDuMateriel(chemin);
  const { [fichier]: _ancien, ...autres } = r.sousFauxFond;
  const sousFauxFond = litres === null ? autres : rangerCles({ ...autres, [fichier]: nombre(litres, PLAGE_SOUS_FAUX_FOND, 0) });
  return { reglages: { ...r, sousFauxFond }, cle: `sousFauxFond.${fichier}` };
}

/** Coche ou décoche un fournisseur et note sa clé : deux appareils qui cochent des fournisseurs différents gardent les deux. */
export function changerFournisseur(r: Reglages, liste: ListeDeFournisseurs, nom: string, coche: boolean): { reglages: Reglages; cle: CleReglage } {
  return { reglages: { ...r, fournisseurs: { ...r.fournisseurs, [liste]: avecNom(r.fournisseurs[liste], nom, coche) } }, cle: `fournisseurs.${liste}.${nom}` };
}
function avecNom(noms: string[], nom: string, coche: boolean): string[] {
  const n = new Set(noms);
  if (coche) n.add(nom);
  else n.delete(nom);
  return rangerNoms(n);
}

/**
 * La fusion de deux versions des réglages : celle du Nextcloud, où les clés changées sur l'appareil prennent la valeur
 * de l'appareil. Deux appareils qui changent des réglages différents gardent donc chacun les leurs.
 */
export function fusionnerReglages(distant: Reglages, local: Reglages, changees: Iterable<CleReglage>): Reglages {
  const out: Reglages = { ...distant, alertes: { ...distant.alertes }, sousFauxFond: { ...distant.sousFauxFond } };
  for (const cle of changees) {
    if (cle.startsWith("sousFauxFond.")) {
      const fichier = cle.slice("sousFauxFond.".length);
      const v = local.sousFauxFond[fichier];
      if (typeof v === "number") out.sousFauxFond[fichier] = v;
      else delete out.sousFauxFond[fichier];
      continue;
    }
    const f = /^fournisseurs\.(fabricants|laboratoires)\.(.+)$/s.exec(cle);
    if (f) {
      const liste = f[1] as ListeDeFournisseurs, nom = f[2]!;
      out.fournisseurs = { ...out.fournisseurs, [liste]: avecNom(out.fournisseurs[liste], nom, local.fournisseurs[liste].includes(nom)) };
    } else if (cle.startsWith("alertes.")) {
      const id = cle.slice("alertes.".length);
      if (local.alertes[id]) out.alertes[id] = local.alertes[id];
      else delete out.alertes[id];
    } else {
      const k = cle as CleSimple;
      (out as unknown as Record<string, unknown>)[k] = local[k];
    }
  }
  out.sousFauxFond = rangerCles(out.sousFauxFond);
  return out;
}

/** Ce que les calculs lisent des réglages. */
export const reglagesDeCalcul = (r: Reglages): ReglagesCalcul => ({ methode: r.amertume, couleur: r.couleurCalculee, houblonEmpatage: r.houblonEmpatage, premierMout: r.premierMout, pointEbullition: r.pointEbullition });

/**
 * Le contexte des calculs tiré des réglages et du matériel : méthodes, produits pour l'eau, calcium minimum, votre eau, alertes,
 * unité de couleur. Sans matériel ni eau, rien n'est inventé : la fiche dit ce qui manque. `chemins` : le chemin du
 * fichier de chaque matériel, dans le même ordre, pour son volume sous le faux fond ; sans eux, il compte 0.
 */
export function contexteDesReglages(r: Reglages, materiels: MaterielBeerJson[], chemins: readonly string[] = []): Contexte {
  const sousFauxFond = new Map<MaterielBeerJson, number>();
  materiels.forEach((m, i) => {
    const v = chemins[i] !== undefined ? volumeSousFauxFondDe(r, chemins[i]!) : null;
    if (v !== null) sousFauxFond.set(m, v);
  });
  return {
    sousFauxFond,
    reglages: reglagesDeCalcul(r),
    produits: r.produits,
    acides: r.acides,
    calciumMinimum: r.calciumMinimum,
    eauParDefaut: r.eau,
    alertes: r.alertes,
    uniteCouleur: r.couleur,
    materiels,
  };
}
