// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'arborescence des fichiers recettes sur l'appareil, en attendant le Nextcloud (étape 6) : recettes/brouillons/,
// essais/, production/ et archives/, dans le stockage local de la fenêtre (localStorage), sous la forme
// « chemin → texte du fichier ». Le texte est celui qui partira tel quel sur le Nextcloud et s'importera dans le logiciel de brassage.
//
// Au premier lancement, l'arborescence reçoit les six recettes d'exemple, rangées comme dans le prototype, et les
// recettes gardées sur l'appareil aux étapes 3 et 4 (en brouillon, ou à la place de l'exemple qu'elles modifiaient).
//
// Le stockage peut manquer, être plein ou contenir n'importe quoi : la lecture ne fait jamais tomber l'appli, et
// l'écriture dit si elle a réussi.

import { ETAT_DOCUMENTS_VIDE, type EtatDocuments, type SuiviDocument } from "../nextcloud/documents.ts";
import type { Conflit, Suivi, Suppression } from "../nextcloud/synchro.ts";
import type { RecetteBeerJson } from "./beerjson.ts";
import type { RecetteRangee } from "./exemples.ts";
import { cheminDe, LISTE_STATUTS, lireChemin, texteDuFichier, type FichierRecette, type Statut } from "./fichiers.ts";
import { lireRecettes } from "./lecture.ts";
import type { ReglagesEau } from "./reglages-eau.ts";

/** Ce que Densitron utilise du stockage local : de quoi le remplacer dans les essais. */
export interface Stockage {
  getItem(cle: string): string | null;
  setItem(cle: string, valeur: string): void;
  removeItem(cle: string): void;
}

export const CLE_FICHIERS = "densitron.fichiers.v1";
/** Les recettes gardées aux étapes 3 et 4, par nom de fichier, avant l'arborescence. Lues une fois, jamais réécrites. */
export const CLE_DEPOT = "densitron.recettes.v1";

const ressembleAUneRecette = (x: unknown): x is RecetteBeerJson => {
  const r = x as RecetteBeerJson | null;
  return !!r && typeof r === "object" && typeof r.name === "string" && !!r.batch_size && Array.isArray(r.ingredients?.fermentable_additions);
};

/**
 * Les recettes d'exemple : leur fichier et leur statut, comme dans le prototype, par fichier d'origine dans le moteur.
 * Le fichier suit le nom de la recette ; Oatmeal Stout et West Coast IPA sont des versions 2 et 3, pour montrer les
 * versions.
 */
export const RANGEMENT_DES_EXEMPLES: Record<string, { fichier: string; statut: Statut }> = {
  "oatmeal-stout.beerjson": { fichier: "oatmeal-stout-v2.beerjson", statut: "test" },
  "west-coast-ipa.beerjson": { fichier: "west-coast-ipa-v3.beerjson", statut: "production" },
  "cascade-pale-ale.beerjson": { fichier: "cascade-pale-ale.beerjson", statut: "production" },
  "double-ipa-mandarina.beerjson": { fichier: "double-ipa-single-hop-mandarina.beerjson", statut: "brouillon" },
  "mosaic-smash-neipa.beerjson": { fichier: "mosaic-smash-neipa.beerjson", statut: "test" },
  "brewdog-punk-ipa-2007.beerjson": { fichier: "punk-ipa-2007-2010.beerjson", statut: "archivee" },
};

/** Les recettes d'exemple rangées : un fichier et un statut chacune ; un exemple inconnu va dans les brouillons. */
export function exemplesRanges(exemples: RecetteRangee[]): FichierRecette[] {
  return exemples.map((x) => ({ ...(RANGEMENT_DES_EXEMPLES[x.fichier] ?? { fichier: x.fichier, statut: "brouillon" as const }), recette: x.recette }));
}

/** Les recettes gardées aux étapes 3 et 4, par nom de fichier. Ce qui ne se lit pas est laissé de côté. */
export function lireAncienDepot(stockage: Stockage | null): Record<string, RecetteBeerJson> {
  if (!stockage) return {};
  try {
    const brut = JSON.parse(stockage.getItem(CLE_DEPOT) ?? "{}") as unknown;
    if (!brut || typeof brut !== "object" || Array.isArray(brut)) return {};
    return Object.fromEntries(Object.entries(brut as Record<string, unknown>).filter((e): e is [string, RecetteBeerJson] => ressembleAUneRecette(e[1])));
  } catch {
    return {};
  }
}

/** Le contenu d'une arborescence gardée : chaque chemin bien formé dont le texte est un fichier d'une seule recette. */
function lireFichiers(brut: unknown): FichierRecette[] {
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return [];
  const vus = new Set<string>();
  const fichiers: FichierRecette[] = [];
  for (const [chemin, texte] of Object.entries(brut as Record<string, unknown>)) {
    const place = lireChemin(chemin);
    if (!place || typeof texte !== "string" || vus.has(place.fichier)) continue;
    try {
      const recettes = lireRecettes(texte);
      if (recettes.length !== 1 || !ressembleAUneRecette(recettes[0])) continue;
      vus.add(place.fichier);
      fichiers.push({ ...place, recette: recettes[0] });
    } catch {
      // un fichier illisible est laissé de côté
    }
  }
  return fichiers;
}

/**
 * L'arborescence de l'appareil. Au premier lancement (ou sans stockage), elle part des exemples rangés et des recettes
 * gardées aux étapes 3 et 4 ; les réglages de l'eau de ces dernières suivent leur nouveau nom de fichier.
 */
export function lireArborescence(stockage: Stockage | null, exemples: RecetteRangee[]): FichierRecette[] {
  let brut: string | null = null;
  try {
    brut = stockage?.getItem(CLE_FICHIERS) ?? null;
  } catch {
    brut = null;
  }
  if (brut !== null) {
    try {
      return lireFichiers(JSON.parse(brut));
    } catch {
      return [];
    }
  }
  // Premier lancement : les exemples, puis les recettes gardées avant l'arborescence.
  const fichiers = exemplesRanges(exemples);
  const anciennes = lireAncienDepot(stockage);
  const renommes: Record<string, string> = {};
  for (const [ancien, recette] of Object.entries(anciennes)) {
    const exemple = RANGEMENT_DES_EXEMPLES[ancien];
    const place = exemple ? fichiers.find((x) => x.fichier === exemple.fichier) : undefined;
    if (place) {
      place.recette = recette;
      renommes[ancien] = place.fichier;
    } else if (lireChemin(`recettes/brouillons/${ancien}`) && !fichiers.some((x) => x.fichier === ancien)) {
      fichiers.push({ fichier: ancien, statut: "brouillon", recette });
    }
  }
  if (stockage) {
    garderArborescence(stockage, fichiers);
    const reglages = lireReglages(stockage);
    const suivis = Object.fromEntries(Object.entries(reglages).map(([f, g]) => [renommes[f] ?? f, g]));
    if (Object.keys(renommes).length > 0) ecrire(stockage, CLE_REGLAGES, suivis);
  }
  return fichiers;
}

function ecrire(stockage: Stockage, cle: string, valeur: unknown): boolean {
  try {
    stockage.setItem(cle, JSON.stringify(valeur));
    return true;
  } catch {
    return false;
  }
}

/** Garde toute l'arborescence sur l'appareil. Rend faux si le stockage manque ou refuse (plein, interdit). */
export function garderArborescence(stockage: Stockage | null, fichiers: FichierRecette[]): boolean {
  if (!stockage) return false;
  return ecrire(stockage, CLE_FICHIERS, Object.fromEntries(fichiers.map((f) => [cheminDe(f), texteDuFichier(f.recette)])));
}

// ── Les réglages propres à Densitron, à côté des recettes ─────────────────────────────────────────────────────────
// Ce qui n'est pas du BeerJSON (traitement de l'eau automatique ou à la main, rapport sulfates / chlorures voulu) ne va
// jamais dans le fichier de la recette : il se garde ici, par nom de fichier.

export const CLE_REGLAGES = "densitron.reglages-recettes.v1";
export interface ReglagesRecette { eau: ReglagesEau }

const ressembleADesReglages = (x: unknown): x is ReglagesRecette => {
  const g = (x as ReglagesRecette | null)?.eau;
  return !!g && typeof g.auto === "boolean" && (g.rapport === null || (typeof g.rapport === "number" && g.rapport > 0));
};

export function lireReglages(stockage: Stockage | null): Record<string, ReglagesRecette> {
  if (!stockage) return {};
  try {
    const brut = JSON.parse(stockage.getItem(CLE_REGLAGES) ?? "{}") as unknown;
    if (!brut || typeof brut !== "object" || Array.isArray(brut)) return {};
    return Object.fromEntries(Object.entries(brut as Record<string, unknown>).filter((e): e is [string, ReglagesRecette] => ressembleADesReglages(e[1])));
  } catch {
    return {};
  }
}

export function garderReglages(stockage: Stockage | null, fichier: string, reglages: ReglagesRecette): boolean {
  if (!stockage) return false;
  try {
    const tous = lireReglages(stockage);
    tous[fichier] = reglages;
    stockage.setItem(CLE_REGLAGES, JSON.stringify(tous));
    return true;
  } catch {
    return false;
  }
}

/** Le stockage local de la fenêtre, s'il est utilisable (certains contextes le refusent). */
export function stockageLocal(): Stockage | null {
  try {
    const s = globalThis.localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

// ── Le Nextcloud ──────────────────────────────────────────────────────────────────────────────────────────────────
// La connexion (adresse, compte, dossier) et ce que l'appareil sait de chaque fichier sur le Nextcloud. Le mot de passe
// d'application n'est jamais écrit ici : il vit dans la passerelle et dans le coffre du système (demande 6b).

export const CLE_CONNEXION = "densitron.connexion.v1";
export const CLE_SYNCHRO = "densitron.synchro.v1";

export interface Connexion { adresse: string; utilisateur: string; dossier: string }

const lireJson = (stockage: Stockage | null, cle: string): unknown => {
  try {
    const t = stockage?.getItem(cle);
    return t ? (JSON.parse(t) as unknown) : null;
  } catch {
    return null;
  }
};

export function lireConnexion(stockage: Stockage | null): Connexion | null {
  const c = lireJson(stockage, CLE_CONNEXION) as Partial<Connexion> | null;
  return c && typeof c.adresse === "string" && typeof c.utilisateur === "string" && typeof c.dossier === "string" ? { adresse: c.adresse, utilisateur: c.utilisateur, dossier: c.dossier } : null;
}

export const garderConnexion = (stockage: Stockage | null, c: Connexion): boolean => !!stockage && ecrire(stockage, CLE_CONNEXION, c);

const estStatut = (x: unknown): x is Statut => LISTE_STATUTS.includes(x as Statut);
/** Une date gardée : un nombre de millisecondes, positif. */
const estDate = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;
/** Le suivi, sans les dates qui ne se lisent pas : la recette se range alors comme une recette sans date. */
function sansDatesIllisibles(s: Suivi): Suivi {
  const { enregistree, ...reste } = s;
  const net: Suivi = estDate(enregistree) ? { ...reste, enregistree } : reste;
  if (!net.distant || estDate(net.distant.modifie) || !("modifie" in net.distant)) return net;
  const { modifie: _illisible, ...distant } = net.distant;
  return { ...net, distant };
}
const estSuivi = (x: unknown): x is Suivi => {
  const s = x as Suivi | null;
  return !!s && typeof s.aEnvoyer === "boolean" && (s.distant === null || (!!s.distant && estStatut(s.distant.statut) && (s.distant.etag === null || typeof s.distant.etag === "string")));
};
const estConflit = (x: unknown): x is Conflit => {
  const c = x as Conflit | null;
  return !!c && typeof c.fichier === "string" && typeof c.copie === "string" && estStatut(c.statut) && ressembleAUneRecette(c.recette) && typeof c.appareil === "string" && typeof c.date === "string";
};

/** Le conflit, sans la date de sa version si elle ne se lit pas : l'écran dit alors le jour de la copie. */
function sansDateIllisible(c: Conflit): Conflit {
  if (!("modifie" in c) || estDate(c.modifie)) return c;
  const { modifie: _illisible, ...reste } = c;
  return reste;
}

/** Le texte gardé avec une suppression en attente (ticket n° 50), s'il ne se lit pas, est laissé de côté. */
function sansTexteIllisible<T extends { texte?: string }>(x: T): T {
  if (!("texte" in x) || typeof x.texte === "string") return x;
  const { texte: _illisible, ...reste } = x;
  return reste as T;
}

/**
 * Ce que l'appareil sait du Nextcloud ; null s'il n'a jamais rien noté. Le suivi porte aussi les dates des recettes
 * (ticket n° 72) : celle de chaque enregistrement sur l'appareil, même sans Nextcloud, et celle du Nextcloud.
 */
export function lireSynchro(stockage: Stockage | null): { suivis: Record<string, Suivi>; conflits: Conflit[]; supprimes: Suppression[] } | null {
  const brut = lireJson(stockage, CLE_SYNCHRO) as { suivis?: unknown; conflits?: unknown; supprimes?: unknown } | null;
  if (!brut || typeof brut !== "object") return null;
  const suivis = brut.suivis && typeof brut.suivis === "object" ? Object.fromEntries(Object.entries(brut.suivis).filter((e): e is [string, Suivi] => estSuivi(e[1])).map(([f, x]) => [f, sansDatesIllisibles(x)])) : {};
  const conflits = Array.isArray(brut.conflits) ? brut.conflits.filter(estConflit).map(sansDateIllisible) : [];
  const supprimes = Array.isArray(brut.supprimes)
    ? brut.supprimes.filter((x): x is Suppression => !!x && typeof x.nom === "string" && estStatut(x.statut) && (x.etag === null || typeof x.etag === "string")).map(sansTexteIllisible)
    : [];
  return { suivis, conflits, supprimes };
}

export const garderSynchro = (stockage: Stockage | null, e: { suivis: Record<string, Suivi>; conflits: Conflit[]; supprimes?: Suppression[] }): boolean =>
  !!stockage && ecrire(stockage, CLE_SYNCHRO, { suivis: e.suivis, conflits: e.conflits, supprimes: e.supprimes ?? [] });

/**
 * À la première connexion, les recettes d'exemple que l'on n'a jamais touchées quittent l'appareil : seules les
 * vôtres partent sur le Nextcloud (décidé le 3 décembre 2026). Un exemple changé de statut ou modifié est gardé.
 */
export function sansExemplesIntacts(fichiers: FichierRecette[], exemples: RecetteRangee[]): FichierRecette[] {
  // Reconnus à leur statut et à leur texte, quel que soit le nom de leur fichier (il a changé d'une version à l'autre).
  const intacts = new Set(exemplesRanges(exemples).map((x) => `${x.statut} ${texteDuFichier(x.recette)}`));
  return fichiers.filter((f) => !intacts.has(`${f.statut} ${texteDuFichier(f.recette)}`));
}

/** Les réglages de l'eau suivent le renommage de leurs fichiers. */
export function renommerReglages(stockage: Stockage | null, noms: Map<string, string>): boolean {
  if (!stockage) return false;
  const tous = lireReglages(stockage);
  return ecrire(stockage, CLE_REGLAGES, Object.fromEntries(Object.entries(tous).map(([f, g]) => [noms.get(f) ?? f, g])));
}

// ── Les documents : le matériel et les réglages (étape 7) ─────────────────────────────────────────────────────────
export const CLE_DOCUMENTS = "densitron.documents.v1";

const estSuiviDocument = (x: unknown): x is SuiviDocument => {
  const s = x as SuiviDocument | null;
  return !!s && typeof s.aEnvoyer === "boolean" && (s.etag === null || typeof s.etag === "string");
};

/** Le matériel et les réglages gardés sur l'appareil ; ce qui ne se lit pas est laissé de côté. */
export function lireDocuments(stockage: Stockage | null): EtatDocuments {
  const brut = lireJson(stockage, CLE_DOCUMENTS) as { textes?: unknown; suivis?: unknown } | null;
  if (!brut || typeof brut !== "object" || !brut.textes || typeof brut.textes !== "object" || !brut.suivis || typeof brut.suivis !== "object") return ETAT_DOCUMENTS_VIDE;
  const textes = Object.fromEntries(Object.entries(brut.textes).filter((e): e is [string, string] => typeof e[1] === "string"));
  const suivis = Object.fromEntries(Object.entries(brut.suivis).filter((e): e is [string, SuiviDocument] => estSuiviDocument(e[1])).map(([c, x]) => [c, sansTexteIllisible(x)]));
  return { textes, suivis };
}

export const garderDocuments = (stockage: Stockage | null, e: EtatDocuments): boolean => !!stockage && ecrire(stockage, CLE_DOCUMENTS, e);

/** Se déconnecter : les recettes de l'appareil, ce qu'il savait du Nextcloud et la connexion sont effacés. */
export function effacerLAppareil(stockage: Stockage | null): void {
  for (const cle of [CLE_FICHIERS, CLE_SYNCHRO, CLE_CONNEXION, CLE_REGLAGES, CLE_DEPOT, CLE_DOCUMENTS]) {
    try {
      stockage?.removeItem(cle);
    } catch {
      // rien à faire : le stockage refuse, il n'y a rien à effacer
    }
  }
}
