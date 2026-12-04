// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La synchronisation entre l'arborescence de l'appareil et le dossier du Nextcloud (cahier, « Stockage sur Nextcloud »,
// demande 6a). L'appareil garde, pour chaque fichier, ce qu'il sait du Nextcloud : le dossier et l'ETag de la dernière
// version vue là-bas, et s'il a des modifications à envoyer. Une synchronisation :
//
// 1. liste les quatre dossiers de recettes/ par PROPFIND (profondeur 1), et les crée s'ils manquent ;
// 2. pour chaque fichier de l'appareil : l'envoie s'il est nouveau (PUT If-None-Match: *), envoie ses modifications
//    (PUT If-Match), le déplace s'il a changé de statut (MOVE If-Match), reçoit la version du Nextcloud si elle a changé
//    ailleurs, ou le retire de l'appareil s'il a été supprimé ailleurs et n'a rien à envoyer ;
// 3. reçoit les fichiers venus d'ailleurs ;
// 4. relève les copies de conflit.
//
// Rien n'est jamais écrasé : si le fichier a changé ailleurs pendant qu'on le modifiait ici, la version de l'appareil
// est enregistrée à côté, sous « <nom> (conflit <appareil> AAAA-MM-JJ).beerjson », l'appareil prend celle du Nextcloud,
// et l'utilisateur choisit (resoudreConflit). Tant que ce choix attend, la recette ne quitte pas l'appareil : si elle
// disparaît du Nextcloud (un choix arrêté au milieu), elle y est renvoyée (ticket n° 48). Sans ETag connu, on ne peut pas savoir si le fichier a changé : la
// version de l'appareil ne part pas par-dessus, elle va elle aussi à côté.
//
// Aucun DELETE ni aucun MOVE ne part sans If-Match (ticket n° 50). Sans ETag connu, le fichier est d'abord lu (GET) et
// comparé à ce que l'appareil a : le même texte, la requête part avec l'ETag de la version lue ; un autre, rien n'est
// supprimé ni déplacé. Une recette supprimée ici revient alors sur l'appareil ; une recette déplacée ici prend le
// contenu du Nextcloud puis se déplace, ou part en copie de conflit si elle a aussi été modifiée ici ; une copie de
// conflit qui n'est plus celle que l'écran a montrée ne bouge pas, et l'appli demande de synchroniser. Si le Nextcloud
// ne donne aucun ETag, rien ne part, et la synchronisation suivante réessaie.
//
// Rien ne quitte l'appareil en masse sans qu'on le demande : quand beaucoup de recettes ont disparu du Nextcloud d'un
// coup (un dossier supprimé ou déplacé là-bas, un mauvais dossier choisi ici), aucune n'est retirée ; le rapport les
// nomme, et l'utilisateur choisit de les retirer ou de les renvoyer (`disparues`, `retraitEnMasse`).
//
// L'état local se lit et s'écrit par un « magasin », à chaque étape : une modification faite pendant la
// synchronisation n'est pas perdue, et un fichier modifié entre son envoi et la réponse reste « à envoyer ».
//
// La date d'une recette, pour le tri « Récentes » (ticket n° 72), se garde dans le suivi, jamais dans le fichier :
// celle de l'appareil à chaque enregistrement (`enregistree`), celle du Nextcloud (`getlastmodified`) pour la version
// vue là-bas (`distant.modifie`). La liste la demande pour chaque fichier ; après un envoi, elle se relit (la réponse
// d'un PUT ne la porte pas). Un déplacement (statut, nom du fichier) n'est pas un changement de contenu : la date
// d'avant reste, même si le serveur la change.

import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import {
  LISTE_STATUTS, lireCopieDeConflit, nomDeCopieDeConflit, nouveauFichier, STATUTS, texteDuFichier,
  type FichierRecette, type Statut,
} from "../recettes/fichiers.ts";
import { lireRecettes } from "../recettes/lecture.ts";
import { CORPS_PROPFIND, lireDossier, lireEntrees } from "./propfind.ts";
import { enTete, ErreurNextcloud, etagNet, type ReponseDav, type Transport } from "./transport.ts";

/** Ce que l'appareil sait d'un fichier sur le Nextcloud. */
export interface Suivi {
  /**
   * Le dossier (statut) et l'ETag de la dernière version vue sur le Nextcloud ; null si le fichier n'y est pas encore.
   * `nom` : le nom du fichier là-bas, quand la recette a été renommée ici et que le renommage n'est pas encore envoyé.
   * `modifie` : la date de modification de cette version sur le Nextcloud, en millisecondes, quand elle est connue.
   */
  distant: { statut: Statut; etag: string | null; nom?: string; modifie?: number } | null;
  /** Des modifications faites sur l'appareil attendent d'être envoyées. */
  aEnvoyer: boolean;
  /** La date du dernier enregistrement du contenu sur cet appareil, en millisecondes (son horloge). */
  enregistree?: number;
  /**
   * Disparue du Nextcloud en masse (`retraitEnMasse`) : gardée sur l'appareil tant que l'utilisateur n'a pas choisi de
   * la retirer ou de la renvoyer, même si elle finit seule dans ce cas. La marque tombe si le fichier reparaît là-bas.
   */
  disparue?: true;
}

/** Deux versions d'un même fichier : celle du Nextcloud (le fichier) et la copie de conflit, enregistrée à côté. */
export interface Conflit {
  fichier: string;
  copie: string;
  statut: Statut;
  /** La recette de la copie de conflit. */
  recette: RecetteBeerJson;
  etag: string | null;
  appareil: string;
  date: string;
  /**
   * La date de la version de la copie, en millisecondes, quand elle est connue (ticket n° 48) : celle de son dernier
   * enregistrement sur cet appareil si le conflit est né ici, celle de la copie sur le Nextcloud si un autre appareil
   * l'a laissée. Gardée à côté, jamais dans le fichier.
   */
  modifie?: number;
}

/**
 * Une recette supprimée sur l'appareil, à mettre à la corbeille du Nextcloud : son nom, son dossier et son ETag là-bas.
 * `texte` : le texte du fichier supprimé, gardé à côté jusqu'à ce que la suppression soit partie (ticket n° 50), pour
 * le comparer à la version du Nextcloud quand l'ETag n'est pas connu.
 */
export interface Suppression { nom: string; statut: Statut; etag: string | null; texte?: string }

export interface EtatSynchro { fichiers: FichierRecette[]; suivis: Record<string, Suivi>; conflits: Conflit[]; supprimes?: Suppression[] }

/** L'accès à l'état de l'appareil : lu et modifié à chaque étape. */
export interface Magasin { lire(): EtatSynchro; modifier(f: (e: EtatSynchro) => EtatSynchro): void }

export interface OptionsSynchro {
  /** Le dossier du Nextcloud qui contient recettes/ (« Brassage », ou "" pour la racine). */
  dossier: string;
  /** Le mot qui nomme cet appareil dans une copie de conflit : « téléphone » ou « ordinateur ». */
  appareil: string;
  /** La date du jour, AAAA-MM-JJ, pour le nom d'une copie de conflit. */
  aujourdhui: string;
  /**
   * Que faire des recettes de l'appareil qui ne sont plus sur le Nextcloud (et n'ont rien à envoyer) :
   * - « demander » (par défaut) : les retirer de l'appareil, sauf si elles disparaissent en masse (`retraitEnMasse`) ;
   *   alors rien ne bouge, et le rapport les nomme, pour que l'utilisateur choisisse ;
   * - « retirer » : les retirer de l'appareil, combien qu'elles soient (il l'a demandé) ;
   * - « renvoyer » : les remettre sur le Nextcloud.
   */
  disparues?: "demander" | "retirer" | "renvoyer";
}

export interface Rapport {
  envoyees: number; recues: number; retirees: number; supprimees: number; conflits: number; illisibles: string[];
  /** Les recettes disparues du Nextcloud en masse, gardées sur l'appareil en attendant un choix. */
  disparues: string[];
}

/**
 * Des recettes disparues du Nextcloud le sont-elles « en masse » ? Oui si leur dossier de statut lui-même a disparu,
 * ou si elles sont au moins deux et plus de la moitié de celles que l'appareil suivait. Une recette supprimée sur un
 * autre appareil, le cas de tous les jours, n'en est pas.
 */
export function retraitEnMasse(disparues: number, suivies: number, dossierAbsent: boolean): boolean {
  if (disparues === 0) return false;
  return dossierAbsent || (disparues >= 2 && disparues * 2 > suivies);
}

export const suiviDe = (e: EtatSynchro, fichier: string): Suivi => e.suivis[fichier] ?? { distant: null, aEnvoyer: true };

/**
 * La date de modification d'une recette, en millisecondes : celle de l'appareil tant que son contenu attend d'être
 * envoyé, celle du Nextcloud ensuite, pour que deux appareils synchronisés trient pareil. Changer de statut ou de nom
 * de fichier n'y touche pas. null quand aucune date n'est connue (recette d'avant ce suivi, jamais synchronisée).
 */
export function dateDeLaRecette(e: EtatSynchro, fichier: string): number | null {
  const s = e.suivis[fichier];
  if (!s) return null;
  const ici = s.enregistree ?? null, labas = s.distant?.modifie ?? null;
  return s.aEnvoyer || !s.distant ? ici ?? labas : labas ?? ici;
}

/** Le contenu d'une recette vient d'être enregistré sur l'appareil : elle est à envoyer, et sa date est notée. */
export function noterEnregistrement(e: EtatSynchro, fichier: string, quand: number): EtatSynchro {
  return { ...e, suivis: { ...e.suivis, [fichier]: { ...(e.suivis[fichier] ?? { distant: null }), aEnvoyer: true, enregistree: quand } } };
}

/**
 * À la première connexion, le suivi repart de zéro ; seules restent les dates notées par l'appareil, pour les fichiers
 * gardés : la liste ne se mélange pas, et chaque recette prendra la date du Nextcloud une fois envoyée.
 */
export function datesGardees(suivis: Record<string, Suivi>, fichiers: { fichier: string }[]): Record<string, Suivi> {
  const gardes: Record<string, Suivi> = {};
  for (const { fichier } of fichiers) {
    const quand = suivis[fichier]?.enregistree;
    if (quand !== undefined) gardes[fichier] = { distant: null, aEnvoyer: true, enregistree: quand };
  }
  return gardes;
}

/** Le nom du fichier sur le Nextcloud : l'ancien, tant qu'un renommage fait ici n'est pas envoyé. */
const nomLabas = (s: Suivi, fichier: string): string => s.distant?.nom ?? fichier;

/**
 * Renomme des fichiers sur l'appareil (le fichier suit le nom de la recette) : la liste, le suivi et les conflits.
 * Le suivi retient le nom qu'ils ont sur le Nextcloud, pour que la synchronisation les y déplace (MOVE) au lieu de
 * les recréer.
 */
export function renommerDansLEtat(e: EtatSynchro, noms: Map<string, string>): EtatSynchro {
  const nouveau = (f: string) => noms.get(f) ?? f;
  const suivis: Record<string, Suivi> = {};
  for (const [f, s] of Object.entries(e.suivis)) {
    suivis[nouveau(f)] = s.distant && nouveau(f) !== f ? { ...s, distant: { ...s.distant, nom: nomLabas(s, f) } } : s;
  }
  return {
    fichiers: e.fichiers.map((f) => ({ ...f, fichier: nouveau(f.fichier) })),
    suivis,
    conflits: e.conflits.map((c) => ({ ...c, fichier: nouveau(c.fichier) })),
    // Les suppressions en attente restent : elles nomment des fichiers du Nextcloud, que le renommage ne touche pas.
    ...(e.supprimes ? { supprimes: e.supprimes } : {}),
  };
}

/**
 * Supprime une recette de l'appareil (une seule version, pas sa famille). Si elle est sur le Nextcloud, la prochaine
 * synchronisation la met à la corbeille, d'où elle se récupère pendant 30 jours.
 */
export function supprimerDansLEtat(e: EtatSynchro, fichier: string): EtatSynchro {
  const s = e.suivis[fichier];
  const f = e.fichiers.find((x) => x.fichier === fichier);
  const { [fichier]: _parti, ...suivis } = e.suivis;
  return {
    fichiers: e.fichiers.filter((x) => x.fichier !== fichier),
    suivis,
    conflits: e.conflits.filter((c) => c.fichier !== fichier),
    supprimes: [...(e.supprimes ?? []), ...(s?.distant ? [{ nom: nomLabas(s, fichier), statut: s.distant.statut, etag: s.distant.etag, ...(f ? { texte: texteDuFichier(f.recette) } : {}) }] : [])],
  };
}

/** Le fichier a-t-il quelque chose à envoyer : il est nouveau, modifié, ou a changé de statut ? */
export function attendEnvoi(e: EtatSynchro, f: FichierRecette): boolean {
  const s = suiviDe(e, f.fichier);
  return s.aEnvoyer || !s.distant || s.distant.statut !== f.statut || nomLabas(s, f.fichier) !== f.fichier;
}

const net = (dossier: string) => dossier.replace(/^\/+|\/+$/g, "");
export const dossierDuStatut = (o: OptionsSynchro, statut: Statut): string => `${net(o.dossier) ? `${net(o.dossier)}/` : ""}recettes/${STATUTS[statut].dossier}/`;
const chemin = (o: OptionsSynchro, statut: Statut, nom: string) => `${dossierDuStatut(o, statut)}${nom}`;

/** Un refus du serveur qui empêche de continuer : compte refusé (401), panne (5xx), réponse inattendue. */
function controler(r: ReponseDav, attendus: number[], quoi: string): void {
  if (attendus.includes(r.statut)) return;
  if (r.statut === 401) throw new ErreurNextcloud("refuse", "Le Nextcloud refuse ce compte ou ce mot de passe d’application.");
  if (r.statut === 403) throw new ErreurNextcloud("refuse", `Le Nextcloud n’autorise pas ${quoi}.`);
  throw new ErreurNextcloud("serveur", `Le Nextcloud a répondu ${r.statut} pour ${quoi}.`);
}

const etagDe = (r: ReponseDav) => etagNet(enTete(r, "etag") ?? enTete(r, "oc-etag"));
const PROFONDEUR_0: [string, string][] = [["Depth", "0"], ["Content-Type", "application/xml; charset=utf-8"]];

/** Ce que la liste dit d'un fichier du Nextcloud. `modifie` manque quand la version n'a pas été vue dans la liste. */
interface Distant { statut: Statut; etag: string | null; modifie?: number | null }
/** La date de la liste, si elle est bien celle de la version qu'on garde (même ETag) ; rien sinon. */
const dateSi = (d: Distant, etag: string | null): { modifie?: number } => (d.modifie != null && etag === d.etag ? { modifie: d.modifie } : {});
/** La date de l'appareil reste dans le suivi d'un fichier envoyé : elle sert tant que celle du Nextcloud n'est pas lue. */
const dateIci = (s: Suivi | undefined): { enregistree?: number } => (s?.enregistree !== undefined ? { enregistree: s.enregistree } : {});

/**
 * Après un envoi, relit la date du fichier sur le Nextcloud (la réponse d'un PUT ne la porte pas) et la note dans le
 * suivi, si la version là-bas est bien celle qu'on vient d'envoyer. Sans réponse lisible, la date de l'appareil reste,
 * et la liste de la synchronisation suivante donnera celle du Nextcloud.
 */
async function noterDateLabas(t: Transport, m: Magasin, nom: string, cheminDistant: string, etag: string | null): Promise<void> {
  const p = await t.requete({ methode: "PROPFIND", chemin: cheminDistant, enTetes: PROFONDEUR_0, corps: CORPS_PROPFIND });
  if (p.statut !== 207) return;
  const nomLabas = cheminDistant.slice(cheminDistant.lastIndexOf("/") + 1);
  const x = lireEntrees(p.corps).find((y) => y.nom === nomLabas);
  if (!x || x.modifie === null || (etag !== null && x.etag !== etag)) return;
  const date = x.modifie;
  m.modifier((e) => {
    const s = e.suivis[nom];
    return s?.distant && s.distant.etag === etag ? avecSuivi(e, nom, { ...s, distant: { ...s.distant, modifie: date } }) : e;
  });
}
/**
 * Après le déplacement d'une copie à la place de son fichier, relit l'ETag et la date du fichier arrivé. Sans réponse
 * lisible, l'ETag de la copie reste : s'il a changé, la synchronisation suivante relira le fichier, le même texte.
 */
async function noterDeplacee(t: Transport, m: Magasin, nom: string, cheminDistant: string, etagAvant: string | null): Promise<void> {
  const p = await t.requete({ methode: "PROPFIND", chemin: cheminDistant, enTetes: PROFONDEUR_0, corps: CORPS_PROPFIND });
  if (p.statut !== 207) return;
  const nomLabas = cheminDistant.slice(cheminDistant.lastIndexOf("/") + 1);
  const x = lireEntrees(p.corps).find((y) => y.nom === nomLabas);
  if (!x) return;
  m.modifier((e) => {
    const s = e.suivis[nom];
    if (!s?.distant || s.distant.etag !== etagAvant || s.aEnvoyer) return e;
    return avecSuivi(e, nom, { ...s, distant: { ...sansDate(s.distant), etag: x.etag ?? etagAvant, ...(x.modifie !== null ? { modifie: x.modifie } : {}) } });
  });
}
/** Le suivi d'un fichier dont une nouvelle version vient de partir : la date de la version d'avant ne vaut plus. */
const sansDate = ({ modifie: _avant, ...d }: NonNullable<Suivi["distant"]>): NonNullable<Suivi["distant"]> => d;
const avecFichier = (e: EtatSynchro, nom: string, f: (x: FichierRecette) => FichierRecette): EtatSynchro => ({ ...e, fichiers: e.fichiers.map((x) => (x.fichier === nom ? f(x) : x)) });
const avecSuivi = (e: EtatSynchro, nom: string, s: Suivi): EtatSynchro => ({ ...e, suivis: { ...e.suivis, [nom]: s } });

/** Une seule recette lisible, ou null. */
function recetteDe(texte: string): RecetteBeerJson | null {
  try {
    const r = lireRecettes(texte);
    return r.length === 1 && r[0] && typeof r[0].name === "string" ? r[0] : null;
  } catch {
    return null;
  }
}

/** Crée le dossier d'un statut, et ceux qui le contiennent. */
async function creerDossiers(t: Transport, o: OptionsSynchro, statut: Statut): Promise<void> {
  const morceaux = dossierDuStatut(o, statut).replace(/\/$/, "").split("/");
  for (let i = 1; i <= morceaux.length; i++) {
    const r = await t.requete({ methode: "MKCOL", chemin: `${morceaux.slice(0, i).join("/")}/` });
    controler(r, [201, 405], "de créer le dossier des recettes");
  }
}

/** Liste les quatre dossiers : les fichiers recettes et les copies de conflit, avec leur statut, leur ETag et leur date. */
async function lister(t: Transport, o: OptionsSynchro) {
  const fichiers = new Map<string, Distant>();
  const copies = new Map<string, { statut: Statut; etag: string | null; fichier: string; appareil: string; date: string; modifie?: number | null }>();
  /** Les dossiers de statut qui n'existaient pas (ou plus) sur le Nextcloud. */
  const absents = new Set<Statut>();
  for (const statut of LISTE_STATUTS) {
    const dossier = dossierDuStatut(o, statut);
    const r = await t.requete({ methode: "PROPFIND", chemin: dossier, enTetes: [["Depth", "1"], ["Content-Type", "application/xml; charset=utf-8"]], corps: CORPS_PROPFIND });
    if (r.statut === 404) {
      absents.add(statut);
      await creerDossiers(t, o, statut);
      continue;
    }
    controler(r, [207], "de lire le dossier des recettes");
    for (const x of lireDossier(r.corps, dossier)) {
      if (x.dossier || !x.nom.endsWith(".beerjson")) continue;
      const c = lireCopieDeConflit(x.nom);
      if (c) copies.set(x.nom, { statut, etag: x.etag, modifie: x.modifie, ...c });
      else if (!fichiers.has(x.nom)) fichiers.set(x.nom, { statut, etag: x.etag, modifie: x.modifie });
    }
  }
  return { fichiers, copies, absents };
}

async function lire(t: Transport, cheminDistant: string) {
  const r = await t.requete({ methode: "GET", chemin: cheminDistant });
  if (r.statut === 404) return null;
  controler(r, [200], "de lire une recette");
  return { texte: r.corps, recette: recetteDe(r.corps), etag: etagDe(r) };
}

/** Synchronise l'appareil et le Nextcloud. Une erreur de réseau ou un refus arrête tout ; ce qui est fait reste fait. */
export async function synchroniser(t: Transport, m: Magasin, o: OptionsSynchro): Promise<Rapport> {
  const rapport: Rapport = { envoyees: 0, recues: 0, retirees: 0, supprimees: 0, conflits: 0, illisibles: [], disparues: [] };
  const { fichiers: distants, copies, absents } = await lister(t, o);

  /** Enregistre la version de l'appareil en copie de conflit, à côté du fichier, et prend celle du Nextcloud. */
  const diverger = async (nom: string, d: Distant, recu: { texte: string; recette: RecetteBeerJson | null; etag: string | null }, labas = nom) => {
    const ici = m.lire().fichiers.find((x) => x.fichier === nom);
    if (!ici) return;
    if (!recu.recette) {
      // La version du Nextcloud est illisible : on ne la prend pas, et l'appareil garde la sienne, à envoyer plus tard.
      rapport.illisibles.push(nom);
      return;
    }
    const prises = new Set([...copies.keys(), ...m.lire().conflits.map((c) => c.copie)]);
    let rang = 1;
    while (prises.has(nomDeCopieDeConflit(nom, o.appareil, o.aujourdhui, rang))) rang++;
    const copie = nomDeCopieDeConflit(nom, o.appareil, o.aujourdhui, rang);
    const r = await t.requete({ methode: "PUT", chemin: chemin(o, d.statut, copie), enTetes: [["If-None-Match", "*"], ["Content-Type", "application/json"]], corps: texteDuFichier(ici.recette) });
    controler(r, [201], "d’enregistrer la copie de conflit");
    const etagCopie = etagDe(r);
    // La date de la version de l'appareil part avec le conflit : le suivi, lui, prend celle du Nextcloud.
    const enregistree = m.lire().suivis[nom]?.enregistree;
    copies.set(copie, { statut: d.statut, etag: etagCopie, fichier: nom, appareil: o.appareil, date: o.aujourdhui });
    m.modifier((e) => ({
      ...avecSuivi(avecFichier(e, nom, (x) => ({ ...x, statut: d.statut, recette: recu.recette! })), nom, { distant: { statut: d.statut, etag: recu.etag ?? d.etag, ...(labas !== nom ? { nom: labas } : {}), ...dateSi(d, recu.etag ?? d.etag) }, aEnvoyer: false }),
      conflits: [...e.conflits, { fichier: nom, copie, statut: d.statut, recette: ici.recette, etag: etagCopie, appareil: o.appareil, date: o.aujourdhui, ...(enregistree !== undefined ? { modifie: enregistree } : {}) }],
    }));
    rapport.conflits++;
  };

  /** Envoie un fichier qui n'est pas encore sur le Nextcloud. */
  const creer = async (nom: string, nouvelEssai = true): Promise<void> => {
    const f = m.lire().fichiers.find((x) => x.fichier === nom);
    if (!f) return;
    const texte = texteDuFichier(f.recette);
    const r = await t.requete({ methode: "PUT", chemin: chemin(o, f.statut, nom), enTetes: [["If-None-Match", "*"], ["Content-Type", "application/json"]], corps: texte });
    if (r.statut === 409 && nouvelEssai) {
      await creerDossiers(t, o, f.statut);
      return creer(nom, false);
    }
    if (r.statut === 412) {
      // Un fichier du même nom est apparu là-bas entre-temps.
      const recu = await lire(t, chemin(o, f.statut, nom));
      if (recu) await diverger(nom, { statut: f.statut, etag: recu.etag }, recu);
      return;
    }
    controler(r, [201, 204], "d’enregistrer une recette");
    const etag = etagDe(r);
    m.modifier((e) => {
      const ici = e.fichiers.find((x) => x.fichier === nom);
      return avecSuivi(e, nom, { distant: { statut: f.statut, etag }, aEnvoyer: !!ici && texteDuFichier(ici.recette) !== texte, ...dateIci(e.suivis[nom]) });
    });
    rapport.envoyees++;
    await noterDateLabas(t, m, nom, chemin(o, f.statut, nom), etag);
  };

  /** Envoie les modifications d'un fichier que le Nextcloud a, dans la version que l'appareil connaît. */
  const envoyer = async (nom: string): Promise<void> => {
    const e = m.lire();
    const f = e.fichiers.find((x) => x.fichier === nom);
    const s = suiviDe(e, nom);
    if (!f || !s.distant) return;
    const texte = texteDuFichier(f.recette);
    const etag = s.distant.etag;
    const labas = nomLabas(s, nom);
    if (!etag) {
      // Sans ETag, rien ne prouve que le fichier n'a pas changé là-bas : on ne l'écrase pas. Même texte, il suffit de
      // le noter ; sinon la version de l'appareil va à côté, en copie de conflit.
      const recu = await lire(t, chemin(o, s.distant.statut, labas));
      if (!recu) await creer(nom);
      else if (recu.texte === texte) m.modifier((x) => avecSuivi(x, nom, { distant: { ...suiviDe(x, nom).distant!, etag: recu.etag }, aEnvoyer: false }));
      else await diverger(nom, { statut: s.distant.statut, etag: recu.etag }, recu, labas);
      return;
    }
    const r = await t.requete({ methode: "PUT", chemin: chemin(o, s.distant.statut, labas), enTetes: [["If-Match", `"${etag}"`], ["Content-Type", "application/json"]], corps: texte });
    if (r.statut === 412 || r.statut === 404) {
      // Il a changé (ou disparu) là-bas depuis la liste : rien n'est écrasé.
      const recu = await lire(t, chemin(o, s.distant.statut, labas));
      if (recu) await diverger(nom, { statut: s.distant.statut, etag: recu.etag }, recu, labas);
      else await creer(nom);
      return;
    }
    controler(r, [200, 201, 204], "d’enregistrer une recette");
    const nouvelEtag = etagDe(r);
    m.modifier((x) => {
      const ici = x.fichiers.find((y) => y.fichier === nom);
      return avecSuivi(x, nom, { distant: { ...sansDate(suiviDe(x, nom).distant!), etag: nouvelEtag }, aEnvoyer: !!ici && texteDuFichier(ici.recette) !== texte, ...dateIci(x.suivis[nom]) });
    });
    rapport.envoyees++;
    await noterDateLabas(t, m, nom, chemin(o, s.distant.statut, labas), nouvelEtag);
  };

  /** Déplace le fichier dans le dossier de son nouveau statut, ou sous son nouveau nom, sans le recréer (MOVE). */
  const deplacer = async (nom: string): Promise<void> => {
    const e = m.lire();
    const f = e.fichiers.find((x) => x.fichier === nom);
    const s = suiviDe(e, nom);
    if (!f || !s.distant) return;
    const labas = nomLabas(s, nom);
    if (s.distant.statut === f.statut && labas === nom) return;
    const vers = f.statut;
    const depuis = chemin(o, s.distant.statut, labas);
    let etagConnu = s.distant.etag;
    if (!etagConnu) {
      // Sans ETag connu, rien ne prouve que le fichier est celui que l'appareil a : on le lit et on compare (ticket n° 50).
      const recu = await lire(t, depuis);
      if (!recu) return; // il n'est plus là : la prochaine synchronisation verra
      if (recu.texte !== texteDuFichier(f.recette)) {
        // Il a changé là-bas. Modifiée ici aussi : rien n'est déplacé, la version de l'appareil va à côté.
        if (s.aEnvoyer) return diverger(nom, { statut: s.distant.statut, etag: recu.etag }, recu, labas);
        if (!recu.recette) { rapport.illisibles.push(nom); return; }
        // Seulement déplacée ici : elle prend le contenu du Nextcloud, et le déplacement demandé se fait.
        m.modifier((x) => avecSuivi(avecFichier(x, nom, (y) => ({ ...y, recette: recu.recette! })), nom, { ...suiviDe(x, nom), distant: { ...sansDate(suiviDe(x, nom).distant!), etag: recu.etag } }));
        rapport.recues++;
      } else if (recu.etag) m.modifier((x) => avecSuivi(x, nom, { ...suiviDe(x, nom), distant: { ...suiviDe(x, nom).distant!, etag: recu.etag } }));
      // Le Nextcloud ne donne aucun ETag : rien ne part, la synchronisation suivante réessaie.
      if (!recu.etag) return;
      etagConnu = recu.etag;
    }
    const enTetes: [string, string][] = [["Overwrite", "F"], ["If-Match", `"${etagConnu}"`]];
    let r = await t.requete({ methode: "MOVE", chemin: depuis, destination: chemin(o, vers, nom), enTetes });
    if (r.statut === 409) {
      await creerDossiers(t, o, vers);
      r = await t.requete({ methode: "MOVE", chemin: depuis, destination: chemin(o, vers, nom), enTetes });
    }
    if (r.statut === 412 || r.statut === 404) return; // il a changé, bougé, ou le nom est pris là-bas : la prochaine synchronisation verra
    controler(r, [201, 204], "de déplacer une recette");
    // L'ETag peut changer avec le déplacement : on relit celui du fichier arrivé. Sa date aussi, mais un déplacement
    // n'est pas un changement de contenu : la date d'avant reste ; celle du fichier arrivé ne sert que s'il n'en avait pas.
    const p = await t.requete({ methode: "PROPFIND", chemin: chemin(o, vers, nom), enTetes: PROFONDEUR_0, corps: CORPS_PROPFIND });
    const arrive = p.statut === 207 ? lireEntrees(p.corps).find((x) => x.nom === nom) : undefined;
    const etag = arrive?.etag ?? etagConnu;
    m.modifier((x) => {
      const date = suiviDe(x, nom).distant?.modifie ?? arrive?.modifie;
      return avecSuivi(x, nom, { ...suiviDe(x, nom), distant: { statut: vers, etag, ...(date != null ? { modifie: date } : {}) } });
    });
    rapport.envoyees++;
  };

  // 1 bis. Les recettes supprimées sur l'appareil partent à la corbeille. Une recette modifiée ailleurs entre-temps
  // n'est pas jetée : elle revient sur l'appareil (étape 3).
  for (const x of m.lire().supprimes ?? []) {
    const d = distants.get(x.nom);
    if (d && d.statut === x.statut) {
      let etag = x.etag;
      if (!etag) {
        // Sans ETag connu, la version du Nextcloud est lue et comparée au texte gardé avec la suppression (ticket
        // n° 50) : le même, elle part avec l'ETag de la version lue ; un autre, ou rien à comparer, elle revient.
        const recu = await lire(t, chemin(o, x.statut, x.nom));
        if (!recu) distants.delete(x.nom);
        else if (x.texte !== undefined && recu.texte === x.texte) {
          if (!recu.etag) {
            // Le Nextcloud ne donne aucun ETag : rien ne part, la suppression attend la synchronisation suivante.
            distants.delete(x.nom);
            continue;
          }
          etag = recu.etag;
        }
      }
      if (etag) {
        const r = await t.requete({ methode: "DELETE", chemin: chemin(o, x.statut, x.nom), enTetes: [["If-Match", `"${etag}"`]] });
        if (r.statut !== 412 && r.statut !== 404) controler(r, [200, 204], "de mettre une recette à la corbeille");
        if (r.statut !== 412) distants.delete(x.nom);
      }
    }
    m.modifier((e) => ({ ...e, supprimes: (e.supprimes ?? []).filter((y) => y !== x) }));
    rapport.supprimees++;
  }

  // 2. Les fichiers de l'appareil. Les noms qu'ils ont là-bas sont notés : ce ne sont pas des fichiers venus d'ailleurs.
  const connus = new Set(m.lire().fichiers.map((f) => nomLabas(suiviDe(m.lire(), f.fichier), f.fichier)));
  // Celles qui ont disparu du Nextcloud sans rien avoir à envoyer : en masse, on ne les retire pas sans le demander.
  const avant = m.lire();
  const suivies = avant.fichiers.filter((f) => suiviDe(avant, f.fichier).distant);
  const parties = suivies.filter((f) => { const s = suiviDe(avant, f.fichier); return !s.aEnvoyer && !distants.has(nomLabas(s, f.fichier)); });
  const enMasse = retraitEnMasse(parties.length, suivies.length, parties.some((f) => absents.has(suiviDe(avant, f.fichier).distant!.statut)));
  const disparues = o.disparues ?? "demander";
  for (const nom of m.lire().fichiers.map((f) => f.fichier)) {
    const e = m.lire();
    const f = e.fichiers.find((x) => x.fichier === nom);
    if (!f) continue;
    let s = suiviDe(e, nom);
    const labas = nomLabas(s, nom);
    const d = distants.get(labas);
    if (d && s.disparue) {
      // Elle a reparu là-bas : plus rien à demander.
      const { disparue: _reparue, ...sansMarque } = s;
      s = sansMarque;
      m.modifier((x) => avecSuivi(x, nom, sansMarque));
    }
    if (!s.distant) {
      if (!d) await creer(nom);
      else {
        // Un fichier du même nom est déjà là-bas : si c'est le même texte, il suffit de le noter.
        const recu = await lire(t, chemin(o, d.statut, nom));
        if (recu && recu.texte === texteDuFichier(f.recette)) m.modifier((x) => avecSuivi(avecFichier(x, nom, (y) => ({ ...y, statut: d.statut })), nom, { distant: { statut: d.statut, etag: recu.etag ?? d.etag, ...dateSi(d, recu.etag ?? d.etag) }, aEnvoyer: false }));
        else if (recu) await diverger(nom, d, recu);
      }
      await deplacer(nom);
      continue;
    }
    if (!d) {
      // Supprimé ailleurs : retiré de l'appareil, sauf s'il a des modifications à envoyer ; en masse, on demande d'abord.
      // Une recette dont un conflit attend un choix ne quitte pas l'appareil : elle est renvoyée, à côté de sa copie.
      const attendUnChoix = e.conflits.some((c) => c.fichier === nom && copies.has(c.copie));
      if (s.aEnvoyer || disparues === "renvoyer" || attendUnChoix) await creer(nom);
      else if (disparues === "demander" && (enMasse || s.disparue)) {
        rapport.disparues.push(nom);
        if (!s.disparue) m.modifier((x) => avecSuivi(x, nom, { ...suiviDe(x, nom), disparue: true }));
      } else {
        m.modifier((x) => {
          const { [nom]: _parti, ...suivis } = x.suivis;
          return { ...x, fichiers: x.fichiers.filter((y) => y.fichier !== nom), suivis };
        });
        rapport.retirees++;
      }
      continue;
    }
    if (d.etag !== s.distant.etag) {
      // Il a changé là-bas.
      const recu = await lire(t, chemin(o, d.statut, labas));
      if (!recu) continue;
      const ici = m.lire().fichiers.find((x) => x.fichier === nom)!;
      const memeTexte = recu.texte === texteDuFichier(ici.recette);
      if (s.aEnvoyer && !memeTexte) {
        await diverger(nom, d, recu, labas);
      } else if (!recu.recette) {
        rapport.illisibles.push(nom);
      } else {
        // On prend la version du Nextcloud ; un changement de statut fait ici est gardé, et envoyé ensuite.
        const deplaceIci = ici.statut !== s.distant.statut;
        // Un nouvel ETag pour le même texte que la version déjà vue n'est pas un changement de contenu : la date reste.
        const avant = memeTexte && !s.aEnvoyer ? s.distant.modifie : undefined;
        const date = avant !== undefined ? { modifie: avant } : dateSi(d, recu.etag ?? d.etag);
        m.modifier((x) => avecSuivi(avecFichier(x, nom, (y) => ({ ...y, recette: recu.recette!, statut: deplaceIci ? y.statut : d.statut })), nom, { distant: { statut: d.statut, etag: recu.etag ?? d.etag, ...(labas !== nom ? { nom: labas } : {}), ...date }, aEnvoyer: false }));
        if (!memeTexte) rapport.recues++;
      }
    } else {
      // Même version là-bas ; peut-être déplacée ailleurs.
      if (d.statut !== s.distant.statut && f.statut === s.distant.statut) {
        m.modifier((x) => avecSuivi(avecFichier(x, nom, (y) => ({ ...y, statut: d.statut })), nom, { ...s, distant: { ...s.distant!, statut: d.statut } }));
        rapport.recues++;
      } else if (d.statut !== s.distant.statut) {
        m.modifier((x) => avecSuivi(x, nom, { ...s, distant: { ...s.distant!, statut: d.statut } }));
      }
      // Sa date, si l'appareil ne l'avait pas encore, se note ; celle qu'il avait reste (un déplacement a pu la
      // changer là-bas, sans que le contenu change).
      const date = d.modifie;
      if (date != null) m.modifier((x) => {
        const c = x.suivis[nom];
        return c?.distant && c.distant.modifie === undefined ? avecSuivi(x, nom, { ...c, distant: { ...c.distant, modifie: date } }) : x;
      });
      if (s.aEnvoyer) await envoyer(nom);
    }
    await deplacer(nom);
  }

  // 3. Les fichiers venus d'ailleurs (pas ceux que l'appareil connaît sous un autre nom, en attente de renommage).
  for (const [nom, d] of distants) {
    const ici = m.lire();
    if (connus.has(nom) || ici.fichiers.some((x) => x.fichier === nom || nomLabas(suiviDe(ici, x.fichier), x.fichier) === nom)) continue;
    const recu = await lire(t, chemin(o, d.statut, nom));
    if (!recu) continue;
    if (!recu.recette) {
      rapport.illisibles.push(nom);
      continue;
    }
    m.modifier((x) => avecSuivi({ ...x, fichiers: [...x.fichiers, { fichier: nom, statut: d.statut, recette: recu.recette! }] }, nom, { distant: { statut: d.statut, etag: recu.etag ?? d.etag, ...dateSi(d, recu.etag ?? d.etag) }, aEnvoyer: false }));
    rapport.recues++;
  }

  // 4. Les copies de conflit : celles des autres appareils s'ajoutent, celles réglées ailleurs disparaissent.
  for (const [copie, c] of copies) {
    const connu = m.lire().conflits.find((x) => x.copie === copie);
    if (connu) {
      // Une copie dont l'ETag n'est pas, ou plus, celui que l'appareil connaît se relit : l'écran montre la version
      // qui s'y trouve, et le choix se fait sur elle (ticket n° 50).
      if (c.etag === null || connu.etag === c.etag) continue;
      const recu = await lire(t, chemin(o, c.statut, copie));
      if (!recu?.recette) continue;
      const change = recu.texte !== texteDuFichier(connu.recette);
      m.modifier((x) => ({ ...x, conflits: x.conflits.map((y) => {
        if (y.copie !== copie) return y;
        const { modifie: _avant, ...reste } = y;
        return change ? { ...reste, recette: recu.recette!, etag: recu.etag ?? c.etag, ...(c.modifie != null ? { modifie: c.modifie } : {}) } : { ...y, etag: recu.etag ?? c.etag };
      }) }));
      continue;
    }
    if (!m.lire().fichiers.some((x) => x.fichier === c.fichier)) continue;
    const recu = await lire(t, chemin(o, c.statut, copie));
    if (!recu?.recette) continue;
    m.modifier((x) => ({ ...x, conflits: [...x.conflits, { fichier: c.fichier, copie, statut: c.statut, recette: recu.recette!, etag: recu.etag ?? c.etag, appareil: c.appareil, date: c.date, ...(c.modifie != null ? { modifie: c.modifie } : {}) }] }));
    rapport.conflits++;
  }
  m.modifier((x) => ({ ...x, conflits: x.conflits.filter((c) => copies.has(c.copie)) }));
  return rapport;
}

// ── Régler un conflit ─────────────────────────────────────────────────────────────────────────────────────────────

export type ChoixConflit = "nextcloud" | "copie" | "les-deux";

const ENCORE_CHANGEE = "La recette a encore changé sur le Nextcloud : synchronisez, puis choisissez de nouveau.";

/**
 * Règle un conflit : garder la version du Nextcloud (la copie part dans la corbeille), garder la copie, ou garder les
 * deux, en deux recettes (la copie devient une recette à part entière, nommée d'après son appareil). Demande le réseau.
 *
 * Garder la copie (ticket n° 48) : la version du Nextcloud part d'abord dans la corbeille (DELETE avec If-Match : si
 * elle a changé, si elle n'est plus à sa place, ou sans ETag connu, rien ne bouge), puis la copie prend sa place par déplacement (MOVE avec
 * Overwrite: F), sans rien écraser. Si tout s'arrête entre les deux, la copie est toujours là et la recette de
 * l'appareil, la version du Nextcloud, est « à envoyer » : la synchronisation suivante la remet à côté de la copie, et
 * le conflit attend de nouveau.
 *
 * La copie ne part à la corbeille, et ne se déplace, qu'avec If-Match (ticket n° 50). Sans ETag connu pour elle, elle
 * est d'abord lue et comparée à la version que l'écran a montrée, avant toute autre requête : une autre version, ou
 * aucun ETag, et rien ne bouge, l'appli demande de synchroniser.
 */
export async function resoudreConflit(t: Transport, m: Magasin, o: OptionsSynchro, copie: string, choix: ChoixConflit): Promise<void> {
  const e = m.lire();
  const c = e.conflits.find((x) => x.copie === copie);
  if (!c) return;
  // L'ETag de la copie : celui que l'appareil connaît, sinon celui de la version lue, si elle est bien celle montrée.
  let etagCopie = c.etag;
  /** La copie n'est plus sur le Nextcloud (réglée ailleurs). */
  let copiePartie = false;
  if (!etagCopie) {
    const recu = await lire(t, chemin(o, c.statut, copie));
    if (!recu) copiePartie = true;
    else if (recu.texte !== texteDuFichier(c.recette) || !recu.etag) throw new ErreurNextcloud("serveur", ENCORE_CHANGEE);
    else etagCopie = recu.etag;
  }
  // Garder la copie, et elle n'est plus là : rien à mettre à la place, la version du Nextcloud ne bouge pas.
  if (copiePartie && choix === "copie") throw new ErreurNextcloud("serveur", ENCORE_CHANGEE);
  const supprimerCopie = async () => {
    if (copiePartie) return;
    const r = await t.requete({ methode: "DELETE", chemin: chemin(o, c.statut, copie), enTetes: [["If-Match", `"${etagCopie}"`]] });
    // Elle a changé depuis que l'écran l'a montrée : elle n'est pas jetée.
    if (r.statut === 412) throw new ErreurNextcloud("serveur", ENCORE_CHANGEE);
    if (r.statut !== 404) controler(r, [200, 204], "de mettre la copie de conflit à la corbeille");
  };
  if (choix === "copie") {
    const s = suiviDe(e, c.fichier);
    // Sans ETag, rien ne prouve que la version du Nextcloud est celle qu'on a vue : on ne la supprime pas.
    if (!s.distant?.etag) throw new ErreurNextcloud("serveur", ENCORE_CHANGEE);
    const statut = s.distant.statut;
    const labas = nomLabas(s, c.fichier);
    const place = chemin(o, statut, labas);
    /** La version du Nextcloud n'est plus là-bas, ou peut ne plus y être : si tout s'arrête ici, la synchronisation la renverra. */
    const aRenvoyer = () => m.modifier((x) => (x.suivis[c.fichier] ? avecSuivi(x, c.fichier, { ...x.suivis[c.fichier]!, aEnvoyer: true }) : x));
    // 1. La version du Nextcloud part dans la corbeille, si elle n'a pas changé.
    let d: ReponseDav;
    try {
      d = await t.requete({ methode: "DELETE", chemin: place, enTetes: [["If-Match", `"${s.distant.etag}"`]] });
    } catch (panne) {
      // Une panne de réseau ne dit pas si la suppression s'est faite : la recette est à envoyer, quel que soit le choix
      // fait ensuite.
      if (panne instanceof ErreurNextcloud && panne.code === "reseau") aRenvoyer();
      throw panne;
    }
    // Absente : c'est « déjà partie » seulement si c'est nous qui l'avons supprimée (un choix arrêté au milieu, puis
    // refait : la recette est alors « à envoyer »), et il ne reste que le déplacement. Sinon un autre appareil l'a
    // déplacée ou règle le même conflit : rien ne bouge, comme quand elle a changé.
    if (d.statut === 412 || (d.statut === 404 && !s.aEnvoyer)) throw new ErreurNextcloud("serveur", ENCORE_CHANGEE);
    if (d.statut !== 404) controler(d, [200, 204], "de mettre la version écartée à la corbeille");
    aRenvoyer();
    // 2. La copie prend sa place, sans rien écraser.
    const r = await t.requete({ methode: "MOVE", chemin: chemin(o, c.statut, copie), destination: place, enTetes: [["Overwrite", "F"], ["If-Match", `"${etagCopie}"`]] });
    // La copie a changé ou a été réglée ailleurs, ou un fichier a repris la place : rien n'est écrasé.
    if (r.statut === 412 || r.statut === 404) throw new ErreurNextcloud("serveur", ENCORE_CHANGEE);
    controler(r, [201, 204], "de mettre la version choisie à sa place");
    m.modifier((x) => ({
      ...avecSuivi(avecFichier(x, c.fichier, (y) => ({ ...y, recette: c.recette })), c.fichier, { distant: { ...sansDate(s.distant!), statut, etag: etagCopie }, aEnvoyer: false }),
      conflits: x.conflits.filter((y) => y.copie !== copie),
    }));
    // L'ETag peut changer avec le déplacement, et la version choisie a sa date sur le Nextcloud : les deux se relisent.
    await noterDeplacee(t, m, c.fichier, place, etagCopie);
    return;
  } else if (choix === "les-deux") {
    const recette = { ...c.recette, name: `${c.recette.name} (${c.appareil})` };
    const nom = nouveauFichier(recette.name, m.lire().fichiers.map((x) => x.fichier));
    const texte = texteDuFichier(recette);
    const r = await t.requete({ methode: "PUT", chemin: chemin(o, c.statut, nom), enTetes: [["If-None-Match", "*"], ["Content-Type", "application/json"]], corps: texte });
    controler(r, [201], "d’enregistrer la seconde recette");
    const etag = etagDe(r);
    m.modifier((x) => avecSuivi({ ...x, fichiers: [...x.fichiers, { fichier: nom, statut: c.statut, recette }] }, nom, { distant: { statut: c.statut, etag }, aEnvoyer: false }));
    await noterDateLabas(t, m, nom, chemin(o, c.statut, nom), etag);
  }
  await supprimerCopie();
  m.modifier((x) => ({ ...x, conflits: x.conflits.filter((y) => y.copie !== copie) }));
}
