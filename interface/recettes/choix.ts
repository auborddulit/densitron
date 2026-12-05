// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le choix d'un ingrédient, rangé en sections (liste de relecture, 3 décembre 2026) : d'abord ceux de vos recettes,
// puis les courants, puis le catalogue (Brewtarget et BeerProto, nommés dans « À propos »), dont on ne montre
// qu'une partie tant qu'on ne cherche pas.
// Des filtres (ticket n° 10) s'y combinent avec la recherche : le genre d'un fermentescible, la forme et le type d'une
// levure en pastilles ; le fabricant, le pays ou le laboratoire dans une liste qu'ouvre un bouton.
// « Mes fournisseurs » (ticket n° 11) s'y ajoute sans les remplacer : quand des fabricants ou des laboratoires sont
// cochés dans les Réglages, le catalogue ne montre plus que leurs ingrédients et ceux sans marque ; les courants et
// ceux de vos recettes restent. Un lien montre « Tout le catalogue » le temps d'une ouverture.

import type { RecetteBeerJson } from "./beerjson.ts";
import type { FermentescibleCatalogue, LevureCatalogue } from "./catalogue.ts";
import type { EntreeCatalogue } from "./editeur.ts";
import { sansAccents } from "./fiche.ts";
import type { QuoiAjouter } from "../navigation.ts";
import type { Fournisseurs } from "./reglages.ts";

/** Les noms des ingrédients de ce genre dans vos recettes, du plus employé au moins employé. */
export function ingredientsUtilises(recettes: Iterable<RecetteBeerJson>, quoi: QuoiAjouter): string[] {
  const compte = new Map<string, { nom: string; n: number }>();
  for (const r of recettes) {
    const i = r.ingredients;
    const noms = quoi === "fermentescible" ? i.fermentable_additions.map((x) => x.name)
      : quoi === "houblon" ? (i.hop_additions ?? []).map((x) => x.name)
      : quoi === "levure" ? (i.culture_additions ?? []).map((x) => x.name)
      : (i.miscellaneous_additions ?? []).map((x) => x.name);
    // Une recette compte une fois par ingrédient, même s'il y revient plusieurs fois.
    for (const nom of new Set(noms.map((n) => n.trim()).filter(Boolean))) {
      const k = sansAccents(nom);
      const x = compte.get(k) ?? { nom, n: 0 };
      x.n++;
      compte.set(k, x);
    }
  }
  return [...compte.values()].sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom, "fr")).map((x) => x.nom);
}

export interface SectionDuChoix { titre: string; entrees: EntreeCatalogue[]; autres: number }

// ── Les filtres ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Le genre d'un fermentescible : les « other » (flocons, balles de riz) vont avec les grains, le miel avec les sucres. */
export type GenreDuChoix = "grains" | "sucres" | "extraits" | "fruits";
export type FormeDuChoix = "seche" | "liquide";
/** Le type d'une levure : wheat va avec Ale ; brett, lacto, cultures mixtes, vin, champagne, bactéries et other avec Autres. */
export type TypeDuChoix = "ale" | "lager" | "kveik" | "autres";
/** Le choix du bouton : un fabricant, un pays ou un laboratoire, ou les grains sans fabricant. `null` : tous. */
export type Provenance = { nom: string } | { generiques: true } | null;

export interface Filtres {
  genre: GenreDuChoix | null;
  forme: FormeDuChoix | null;
  type: TypeDuChoix | null;
  provenance: Provenance;
}

/** Les filtres à l'ouverture du choix : tout est montré (rien n'est gardé d'une ouverture à l'autre). */
export const SANS_FILTRE: Filtres = { genre: null, forme: null, type: null, provenance: null };

const GENRES: Record<FermentescibleCatalogue["type"], GenreDuChoix> = {
  grain: "grains", other: "grains", sugar: "sucres", honey: "sucres", extract: "extraits", "dry extract": "extraits", fruit: "fruits", juice: "fruits",
};
const TYPES: Partial<Record<LevureCatalogue["type"], TypeDuChoix>> = { ale: "ale", wheat: "ale", lager: "lager", kveik: "kveik" };

const genreDe = (f: FermentescibleCatalogue): GenreDuChoix => GENRES[f.type] ?? "grains";
const formeDe = (l: LevureCatalogue): FormeDuChoix => (l.form === "dry" ? "seche" : "liquide");
const typeDe = (l: LevureCatalogue): TypeDuChoix => TYPES[l.type] ?? "autres";

/** Le fabricant d'un fermentescible, le pays d'un houblon, le laboratoire d'une levure ; vide s'il n'est pas connu. */
function provenanceDe(x: EntreeCatalogue): string {
  switch (x.quoi) {
    case "fermentescible": return ((x.entree as { producer?: string }).producer ?? "").trim();
    case "houblon": return (x.entree.origin ?? "").trim();
    case "levure": return (x.entree.producer ?? "").trim();
    case "divers": return "";
  }
}

/** Un grain générique : un grain (flocons compris) dont le fabricant est vide (ticket n° 7). */
const generique = (x: EntreeCatalogue) => x.quoi === "fermentescible" && genreDe(x.entree) === "grains" && provenanceDe(x) === "";

/** Les pastilles seules, sans le bouton. */
function passePastilles(x: EntreeCatalogue, f: Filtres): boolean {
  if (x.quoi === "fermentescible") return !f.genre || genreDe(x.entree) === f.genre;
  if (x.quoi === "levure") return (!f.forme || formeDe(x.entree) === f.forme) && (!f.type || typeDe(x.entree) === f.type);
  return true;
}

function passe(x: EntreeCatalogue, f: Filtres): boolean {
  if (!passePastilles(x, f)) return false;
  if (!f.provenance) return true;
  return "generiques" in f.provenance ? generique(x) : provenanceDe(x) === f.provenance.nom;
}

// ── Mes fournisseurs (ticket n° 11) ────────────────────────────────────────────────────────────────────────────────

/** Les noms cochés pour ce genre d'ingrédient ; `null` : tout le catalogue. */
export type MesFournisseurs = ReadonlySet<string> | null;

/** Un ingrédient que « Mes fournisseurs » laisse voir : sans marque, ou d'un fournisseur coché. */
const chezMesFournisseurs = (x: EntreeCatalogue, mes: MesFournisseurs) => !mes || provenanceDe(x) === "" || mes.has(provenanceDe(x));

export interface PorteeDuChoix {
  /** Les fournisseurs qui restreignent le catalogue ; `null` : tout le catalogue. */
  mes: MesFournisseurs;
  /** Le lien qui change de portée : « Tout le catalogue », « Mes fournisseurs seulement » ; `null` quand rien n'est coché. */
  lien: string | null;
}

/**
 * Ce que le choix montre : les fabricants cochés valent pour les fermentescibles, les laboratoires pour les levures ;
 * les houblons et les divers n'ont pas de fournisseur. Rien de coché : tout le catalogue, sans lien. `tout` : le lien
 * « Tout le catalogue » a été suivi, pour cette ouverture ; le réglage, lui, ne change pas.
 */
export function porteeDuChoix(quoi: QuoiAjouter, fournisseurs: Fournisseurs, tout: boolean): PorteeDuChoix {
  const noms = quoi === "fermentescible" ? fournisseurs.fabricants : quoi === "levure" ? fournisseurs.laboratoires : [];
  if (noms.length === 0) return { mes: null, lien: null };
  return tout ? { mes: null, lien: "Mes fournisseurs seulement" } : { mes: new Set(noms), lien: "Tout le catalogue" };
}

/** Revenir à vos fournisseurs : un fabricant ou un laboratoire choisi au bouton qui n'est pas coché revient à « tous ». */
export function filtresDeMesFournisseurs(f: Filtres, mes: MesFournisseurs): Filtres {
  return mes && f.provenance && "nom" in f.provenance && !mes.has(f.provenance.nom) ? { ...f, provenance: null } : f;
}

export interface FournisseurDuCatalogue { nom: string; nombre: number; coche: boolean }

/**
 * Une liste des Réglages : les fabricants (ou les laboratoires) du catalogue, par ordre alphabétique, avec le nombre de
 * leurs ingrédients. Un nom coché que le catalogue ne connaît plus garde sa ligne, à 0, pour pouvoir le décocher.
 */
export function fournisseursDuCatalogue(liste: EntreeCatalogue[], coches: readonly string[]): FournisseurDuCatalogue[] {
  const compte = new Map<string, number>(coches.map((n) => [n, 0]));
  for (const x of liste) {
    const p = provenanceDe(x);
    if (p) compte.set(p, (compte.get(p) ?? 0) + 1);
  }
  const c = new Set(coches);
  return [...compte].sort(([a], [b]) => a.localeCompare(b, "fr")).map(([nom, nombre]) => ({ nom, nombre, coche: c.has(nom) }));
}

/** Les entrées que les filtres laissent passer, sans la recherche. */
export function filtrer(liste: EntreeCatalogue[], filtres: Filtres): EntreeCatalogue[] {
  return liste.filter((x) => passe(x, filtres));
}

/** Vrai si un filtre retire quelque chose : l'écran propose alors « Retirer les filtres ». */
export function filtresActifs(f: Filtres): boolean {
  return f.genre !== null || f.forme !== null || f.type !== null || f.provenance !== null;
}

/** Le bouton n'est montré, pour les fermentescibles, qu'avec « Tous » et « Grains ». */
const avecBouton = (quoi: QuoiAjouter, f: Filtres) => quoi === "houblon" || quoi === "levure" || (quoi === "fermentescible" && (f.genre === null || f.genre === "grains"));

export interface PastilleDuChoix {
  texte: string;
  /** « Tous » se sépare des genres ; pour les levures, la forme se sépare du type. */
  groupe: "tout" | "genre" | "forme" | "type";
  choisie: boolean;
  /** Les filtres après un appui. */
  appui: Filtres;
}

/** La rangée de pastilles : un seul genre à la fois pour les fermentescibles ; une forme et un type pour les levures. */
export function pastillesDuChoix(quoi: QuoiAjouter, f: Filtres): PastilleDuChoix[] {
  if (quoi === "fermentescible") {
    const genre = (texte: string, g: GenreDuChoix): PastilleDuChoix => ({
      texte, groupe: "genre", choisie: f.genre === g,
      // Un second appui sur le genre choisi le retire et revient à « Tous ». Le bouton du fabricant disparaît avec les
      // sucres, les extraits et les fruits : son choix revient alors à « tous ».
      appui: f.genre === g ? { ...f, genre: null } : { ...f, genre: g, provenance: g === "grains" ? f.provenance : null },
    });
    return [
      { texte: "Tous", groupe: "tout", choisie: f.genre === null, appui: { ...f, genre: null } },
      genre("Grains", "grains"), genre("Sucres", "sucres"), genre("Extraits", "extraits"), genre("Fruits", "fruits"),
    ];
  }
  if (quoi === "levure") {
    // Appuyer de nouveau sur une pastille choisie la retire.
    const forme = (texte: string, v: FormeDuChoix): PastilleDuChoix => ({ texte, groupe: "forme", choisie: f.forme === v, appui: { ...f, forme: f.forme === v ? null : v } });
    const type = (texte: string, v: TypeDuChoix): PastilleDuChoix => ({ texte, groupe: "type", choisie: f.type === v, appui: { ...f, type: f.type === v ? null : v } });
    return [
      { texte: "Toutes", groupe: "tout", choisie: f.forme === null && f.type === null, appui: { ...f, forme: null, type: null } },
      forme("Sèches", "seche"), forme("Liquides", "liquide"),
      type("Ale", "ale"), type("Lager", "lager"), type("Kveik", "kveik"), type("Autres", "autres"),
    ];
  }
  return [];
}

const TITRES_DU_BOUTON: Partial<Record<QuoiAjouter, string>> = { fermentescible: "Fabricant", houblon: "Pays", levure: "Laboratoire" };

/** Le bouton qui ouvre la liste : « Fabricant : tous ▾ », « Pays : Tchéquie ▾ »… `null` quand il n'est pas montré. */
export function boutonDuChoix(quoi: QuoiAjouter, f: Filtres): { titre: string; valeur: string } | null {
  const titre = TITRES_DU_BOUTON[quoi];
  if (!titre || !avecBouton(quoi, f)) return null;
  const valeur = !f.provenance ? "tous" : "generiques" in f.provenance ? "génériques" : f.provenance.nom;
  return { titre, valeur };
}

export interface LigneDuBouton { texte: string; nombre: number; choisie: boolean; appui: Filtres }

/**
 * La liste du bouton : « Tous », puis « Génériques (sans marque) » pour les fermentescibles, puis les noms par ordre
 * alphabétique. Chaque ligne compte ce que le filtre montre ensuite : les pastilles comptent, la recherche non. Un nom
 * sans entrée n'a pas de ligne ; une entrée sans provenance ne se voit qu'avec « Tous ». Avec vos fournisseurs, la
 * liste ne nomme qu'eux.
 */
export function listeDuBouton(liste: EntreeCatalogue[], f: Filtres, mes: MesFournisseurs = null): LigneDuBouton[] {
  const visibles = liste.filter((x) => passePastilles(x, f) && chezMesFournisseurs(x, mes));
  const compte = new Map<string, number>();
  let generiques = 0;
  for (const x of visibles) {
    const p = provenanceDe(x);
    if (p) compte.set(p, (compte.get(p) ?? 0) + 1);
    if (generique(x)) generiques++;
  }
  const quoi = liste[0]?.quoi;
  const choisi = f.provenance && "nom" in f.provenance ? f.provenance.nom : null;
  const lignes: LigneDuBouton[] = [{ texte: "Tous", nombre: visibles.length, choisie: f.provenance === null, appui: { ...f, provenance: null } }];
  if (quoi === "fermentescible" && generiques > 0) {
    lignes.push({ texte: "Génériques (sans marque)", nombre: generiques, choisie: f.provenance !== null && "generiques" in f.provenance, appui: { ...f, provenance: { generiques: true } } });
  }
  for (const [nom, nombre] of [...compte].sort(([a], [b]) => a.localeCompare(b, "fr"))) {
    lignes.push({ texte: nom, nombre, choisie: nom === choisi, appui: { ...f, provenance: { nom } } });
  }
  return lignes;
}

/** Le nombre du titre du catalogue : ce que les filtres en laissent passer (tout le catalogue sans filtre), sans la recherche. */
export function nombreDuCatalogue(liste: EntreeCatalogue[], courants: number, filtres: Filtres, mes: MesFournisseurs = null): number {
  return filtrer(liste.slice(courants), filtres).filter((x) => chezMesFournisseurs(x, mes)).length;
}

/** Le catalogue montre ses premières entrées seulement, tant qu'on ne précise pas la recherche. */
export const MONTREES_DU_CATALOGUE = 60;

/**
 * Les sections du choix : « Dans vos recettes », « Courants », « Catalogue ». Une entrée n'apparaît qu'une fois ; une
 * recherche filtre les trois ; une section vide n'est pas rendue. Vos fournisseurs ne restreignent que le catalogue.
 */
export function sectionsDuChoix(liste: EntreeCatalogue[], courants: number, utilises: string[], recherche: string, filtres: Filtres = SANS_FILTRE, mes: MesFournisseurs = null): SectionDuChoix[] {
  const q = sansAccents(recherche.trim());
  const garde = (x: EntreeCatalogue) => (!q || sansAccents(x.entree.name).includes(q)) && passe(x, filtres);
  const rang = new Map(utilises.map((n, i) => [sansAccents(n), i]));
  const dansVos = liste.filter((x) => rang.has(sansAccents(x.entree.name)) && garde(x))
    .sort((a, b) => rang.get(sansAccents(a.entree.name))! - rang.get(sansAccents(b.entree.name))!);
  const vus = new Set(dansVos.map((x) => x.entree));
  const courantes = liste.slice(0, courants).filter((x) => !vus.has(x.entree) && garde(x));
  const catalogue = liste.slice(courants).filter((x) => !vus.has(x.entree) && garde(x) && chezMesFournisseurs(x, mes));
  return [
    { titre: "Dans vos recettes", entrees: dansVos, autres: 0 },
    { titre: "Courants", entrees: courantes, autres: 0 },
    { titre: "Catalogue", entrees: catalogue.slice(0, MONTREES_DU_CATALOGUE), autres: Math.max(0, catalogue.length - MONTREES_DU_CATALOGUE) },
  ].filter((s) => s.entrees.length > 0);
}
