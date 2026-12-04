// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que l'écran dit de la synchronisation : la ligne d'état en haut de la liste (prototype : « Synchronisé avec … ·
// à l'instant », « Hors connexion · 2 recettes à envoyer », « Une recette a changé ailleurs »…).

import { depuis } from "./connexion.ts";
import { aEnvoyerDocuments, type EtatDocuments } from "./documents.ts";
import { attendEnvoi, type Conflit, type EtatSynchro } from "./synchro.ts";
import type { CodeErreur } from "./transport.ts";

export interface EtatConnexion {
  /** L'adresse du Nextcloud, si l'appareil y est relié. */
  adresse: string | null;
  /** Vrai dans l'appli ou dans l'onglet qu'ouvre l'appli de bureau ; dans un simple navigateur, pas de Nextcloud. */
  dansLAppli: boolean;
  /** Le mot de passe d'application a été saisi depuis le lancement. */
  pret: boolean;
  enCours: boolean;
  erreur: { code: CodeErreur; message: string } | null;
  derniere: number | null;
  /** Tout ce qui attend d'être envoyé (`ceQuiAttend`, total). */
  aEnvoyer: number;
  /** Dont ce qui n'est pas une recette modifiée : matériels, réglages, suppressions. */
  autresAEnvoyer?: number;
  conflits: number;
  maintenant: number;
}

export interface LigneSynchro { texte: string; niveau: "bon" | "attente" | "mauvais" | "info"; vers: "nextcloud" | "conflit" }

/** L'écran du Nextcloud, dans un navigateur ouvert sans l'appli de bureau : le relais local n'y est pas. */
export const NEXTCLOUD_HORS_APPLI =
  "Le Nextcloud se branche dans l’appli, sur le téléphone et l’ordinateur. Dans un navigateur ouvert sans l’appli de bureau, le Nextcloud n’est pas joignable ; il l’est dans l’onglet que l’appli de bureau ouvre. Ici, les recettes restent dans ce navigateur, et chaque fiche télécharge son fichier.";

export const hoteDe = (adresse: string): string => {
  try {
    return new URL(adresse.includes("://") ? adresse : `https://${adresse}`).host;
  } catch {
    return adresse;
  }
};

/** Ce qui attend d'être envoyé au Nextcloud : les recettes nouvelles ou modifiées, et tout le reste. */
export interface Attente {
  recettes: number;
  /** Les matériels et les réglages à envoyer, les recettes et les matériels supprimés ici. */
  autres: number;
  total: number;
}

/**
 * Tout ce qui attend le Nextcloud (ticket n° 49) : « Synchronisé » ne se dit que quand le total est nul, et la
 * déconnexion prévient dès qu'il ne l'est pas.
 */
export function ceQuiAttend(e: EtatSynchro, d: EtatDocuments): Attente {
  const recettes = e.fichiers.filter((f) => attendEnvoi(e, f)).length;
  const autres = (e.supprimes?.length ?? 0) + aEnvoyerDocuments(d);
  return { recettes, autres, total: recettes + autres };
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
/** « 2 recettes » quand seules des recettes attendent (prototype) ; « 3 changements » dès qu'autre chose attend. */
export const texteAEnvoyer = (a: Attente): string => (a.autres > 0 ? pluriel(a.total, "changement") : pluriel(a.total, "recette"));
const attenteDe = (e: EtatConnexion): string => texteAEnvoyer({ recettes: e.aEnvoyer - (e.autresAEnvoyer ?? 0), autres: e.autresAEnvoyer ?? 0, total: e.aEnvoyer });

export function resumeSynchro(e: EtatConnexion): LigneSynchro {
  if (!e.adresse) {
    return e.dansLAppli
      ? { texte: "Recettes gardées sur cet appareil · se connecter au Nextcloud", niveau: "info", vers: "nextcloud" }
      : { texte: "Recettes gardées dans ce navigateur", niveau: "info", vers: "nextcloud" };
  }
  const hote = hoteDe(e.adresse);
  if (e.conflits > 0) return { texte: `${e.conflits > 1 ? `${e.conflits} recettes ont` : "Une recette a"} changé ailleurs : choisir la version`, niveau: "mauvais", vers: "conflit" };
  if (!e.pret) return { texte: `Connexion à refaire pour synchroniser avec ${hote}`, niveau: "attente", vers: "nextcloud" };
  if (e.enCours) return { texte: `Envoi vers ${hote}…`, niveau: "attente", vers: "nextcloud" };
  if (e.erreur?.code === "reseau") return { texte: `Hors connexion${e.aEnvoyer ? ` · ${attenteDe(e)} à envoyer` : ""} · les recettes restent lisibles`, niveau: "attente", vers: "nextcloud" };
  if (e.erreur) return { texte: e.erreur.message, niveau: "mauvais", vers: "nextcloud" };
  if (e.aEnvoyer > 0) return { texte: `${attenteDe(e)} à envoyer à ${hote}`, niveau: "attente", vers: "nextcloud" };
  return { texte: `Synchronisé avec ${hote}${e.derniere ? ` · ${depuis(e.derniere, e.maintenant)}` : ""}`, niveau: "bon", vers: "nextcloud" };
}

/**
 * L'indicateur compact de la synchronisation (ticket n° 56) : il paraît tant qu'elle tourne, et disparaît à la fin,
 * réussie ou non, même quand la ligne d'état dit autre chose (un conflit à régler).
 */
export const indicateurDeSynchro = (e: EtatConnexion): boolean => !!e.adresse && e.enCours;

/**
 * La question posée quand des recettes ont disparu du Nextcloud en masse (synchro.ts, `retraitEnMasse`) : rien n'est
 * retiré de l'appareil sans que l'utilisateur le demande. `noms` : les noms des recettes ; `dossier` : celui de
 * Densitron sur le Nextcloud ("" pour la racine).
 */
export function questionDisparues(noms: string[], dossier: string): { titre: string; texte: string } {
  return question(noms, dossier, true);
}

/**
 * La même question pour des matériels disparus du Nextcloud en masse (documents.ts, ticket n° 49) : la règle des
 * recettes, et les mêmes réponses.
 */
export function questionMaterielsDisparus(noms: string[], dossier: string): { titre: string; texte: string } {
  return question(noms, dossier, false);
}

function question(noms: string[], dossier: string, recettes: boolean): { titre: string; texte: string } {
  const n = noms.length;
  const montrees = noms.slice(0, 5).map((x) => `« ${x} »`);
  const autres = n - montrees.length;
  const liste = autres > 0
    ? `${montrees.join(", ")} et ${autres} autre${autres > 1 ? "s" : ""}`
    : montrees.length > 1 ? `${montrees.slice(0, -1).join(", ")} et ${montrees.at(-1)}` : (montrees[0] ?? "");
  const ou = dossier ? `le dossier ${dossier}` : "la racine du Nextcloud";
  const plusieurs = n > 1;
  const e = recettes ? "e" : "";
  const titre = plusieurs
    ? `${n} ${recettes ? "recettes" : "matériels"} ne sont plus sur le Nextcloud`
    : `${recettes ? "Une recette" : "Un matériel"} n’est plus sur le Nextcloud`;
  const cause = plusieurs
    ? `${recettes ? "Elles" : "Ils"} ont pu y être supprimé${e}s ou déplacé${e}s`
    : `${recettes ? "Elle" : "Il"} a pu y être supprimé${e} ou déplacé${e}`;
  return {
    titre,
    texte: `${liste} ${plusieurs ? "ne se trouvent" : "ne se trouve"} plus dans ${ou}. ${cause}, ou ce n’est pas le bon dossier. Rien n’a été retiré de cet appareil.`,
  };
}

/**
 * Ce que l'écran Nextcloud dit quand le mot de passe d'application n'est pas dans le coffre du système. `raison` :
 * ce que le coffre a répondu, quand la passerelle le sait ; un coffre qui existe mais refuse se dit comme tel, avec sa
 * réponse, pour qu'une panne se lise tout de suite (essais du 4 décembre 2026). Rend "" quand le mot de passe est gardé.
 */
export function messageDuCoffre(garde: boolean | null, raison: string | null): string {
  if (garde !== false) return "";
  if (!raison) return "Pas de coffre sur cet appareil : la connexion sera à refaire au prochain lancement.";
  return `Le coffre de cet appareil n’a pas gardé le mot de passe : la connexion sera à refaire au prochain lancement. Sa réponse : « ${raison} »`;
}

/** Les dates des deux versions d'un conflit, telles que l'écran « Deux versions » les montre. */
export interface DatesDuConflit { nextcloud: string; appareil: string }

/**
 * L'écran « Deux versions » montre la date de chaque version, pour aider à choisir (prototype : « aujourd’hui,
 * 21:52 » ; ticket n° 48). Celle du Nextcloud est celle que le suivi garde pour le fichier (`distant.modifie`) ; celle
 * de l'autre version est gardée dans le conflit (`modifie`), ou, faute de mieux, le jour écrit dans le nom de la copie.
 * `fuseau` : celui de l'appareil par défaut ; les essais en nomment un.
 */
export function datesDuConflit(e: Pick<EtatSynchro, "suivis">, c: Pick<Conflit, "fichier" | "date" | "modifie">, maintenant: number, fuseau?: string): DatesDuConflit {
  const zone = fuseau ? { timeZone: fuseau } : {};
  const jour = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", ...zone });
  const jourEtAnnee = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", ...zone });
  const annee = new Intl.DateTimeFormat("fr-FR", { year: "numeric", ...zone });
  const heure = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", ...zone });
  const dire = (quand: number): string => {
    const quel = jourEtAnnee.format(quand) === jourEtAnnee.format(maintenant) ? "aujourd’hui"
      : annee.format(quand) === annee.format(maintenant) ? jour.format(quand) : jourEtAnnee.format(quand);
    return `${quel}, ${heure.format(quand)}`;
  };
  // Le jour du nom de la copie (AAAA-MM-JJ) n'a pas d'heure : il se dit tel quel, sans fuseau.
  const jourDeLaCopie = (): string => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(c.date);
    if (!m) return "date inconnue";
    const midi = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
    const utc = { day: "numeric", month: "long", timeZone: "UTC" } as const;
    return new Intl.DateTimeFormat("fr-FR", m[1] === annee.format(maintenant) ? utc : { ...utc, year: "numeric" }).format(midi);
  };
  const labas = e.suivis[c.fichier]?.distant?.modifie;
  return { nextcloud: labas !== undefined ? dire(labas) : "date inconnue", appareil: c.modifie !== undefined ? dire(c.modifie) : jourDeLaCopie() };
}
