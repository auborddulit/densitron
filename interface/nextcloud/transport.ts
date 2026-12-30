// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le transport des requêtes WebDAV. La page ne parle pas au Nextcloud elle-même (CORS) : dans l'appli, la passerelle
// Rust (src-tauri/src/nextcloud.rs) fait les requêtes, vers le seul serveur configuré. Dans un onglet du navigateur,
// le relais local de l'appli de bureau les transmet à la même passerelle (relais.ts). Les essais emploient un faux
// Nextcloud (essais-nextcloud.ts).

import { invoquerParLeRelais, jetonDuRelais } from "./relais.ts";

export type Methode = "PROPFIND" | "GET" | "PUT" | "DELETE" | "MOVE" | "MKCOL";

export interface RequeteDav {
  methode: Methode;
  /** Le chemin sous le dossier WebDAV de l'utilisateur, sans « / » au début ; un dossier finit par « / ». */
  chemin: string;
  /** Pour MOVE : le chemin d'arrivée. */
  destination?: string;
  enTetes?: [string, string][];
  corps?: string;
}

export interface ReponseDav { statut: number; enTetes: [string, string][]; corps: string }

export interface Transport { requete(r: RequeteDav): Promise<ReponseDav> }

/** Ce qui empêche de synchroniser : réseau absent, mot de passe refusé, adresse invalide, serveur en panne… */
export type CodeErreur = "reseau" | "refuse" | "non-configure" | "adresse" | "serveur";
export class ErreurNextcloud extends Error {
  code: CodeErreur;
  constructor(code: CodeErreur, message: string) {
    super(message);
    this.code = code;
  }
}

export const enTete = (r: ReponseDav, nom: string): string | null => r.enTetes.find(([n]) => n.toLowerCase() === nom.toLowerCase())?.[1] ?? null;

/** Un ETag sans guillemets ni marque « faible » : "abc", W/"abc" et abc se comparent pareil. */
export const etagNet = (etag: string | null | undefined): string | null => (etag ? etag.replace(/^W\//, "").replace(/^"|"$/g, "") : null);

// ── Dans l'appli : la passerelle Rust ────────────────────────────────────────────────────────────────────────────

interface Tauri { core: { invoke<T>(commande: string, arguments_?: Record<string, unknown>): Promise<T> } }
const tauri = (): Tauri | undefined => (globalThis as { __TAURI__?: Tauri }).__TAURI__;
/** Le jeton du relais local, dans un onglet ouvert par l'appli de bureau (relais.ts) ; null ailleurs. */
const jetonRelais = (): string | null => {
  try {
    return jetonDuRelais(globalThis.localStorage ?? null);
  } catch {
    return null;
  }
};

/** Vrai dans l'appli (Tauri) ou dans un onglet du relais local ; faux dans un simple navigateur. */
export const dansLAppli = (): boolean => !!tauri()?.core || jetonRelais() !== null;

/** Une commande de la passerelle : par Tauri dans l'appli, par le relais local dans un onglet. */
function invoquer<T>(commande: string, args?: Record<string, unknown>): Promise<T> {
  const t = tauri();
  if (t?.core) return t.core.invoke<T>(commande, args);
  const jeton = jetonRelais();
  if (jeton) return invoquerParLeRelais<T>((u, i) => fetch(u, i), jeton, commande, args);
  return Promise.reject(new ErreurNextcloud("non-configure", "Le Nextcloud se branche dans l’appli ; dans un navigateur, ouvrez Densitron depuis l’appli de bureau (Réglages › Ouvrir dans le navigateur)."));
}

function traduire(e: unknown): ErreurNextcloud {
  const texte = String(e instanceof Error ? e.message : e);
  const code = texte.split(":")[0];
  if (code === "reseau") return new ErreurNextcloud("reseau", "Le Nextcloud ne répond pas.");
  if (code === "adresse") return new ErreurNextcloud("adresse", texte.replace(/^adresse:\s*/, ""));
  if (code === "non-configure") return new ErreurNextcloud("non-configure", "Aucun Nextcloud n’est configuré.");
  if (code === "navigateur") return new ErreurNextcloud("serveur", "Le navigateur ne s’est pas ouvert sur la page de connexion de Nextcloud.");
  if (code === "serveur") return new ErreurNextcloud("serveur", texte.replace(/^serveur:\s*/, "").replace(/^./, (c) => c.toUpperCase()) + ".");
  return new ErreurNextcloud("serveur", texte);
}

const appeler = async <T,>(commande: string, args?: Record<string, unknown>): Promise<T> => {
  try {
    return await invoquer<T>(commande, args);
  } catch (e) {
    throw e instanceof ErreurNextcloud ? e : traduire(e);
  }
};

/** Au lancement : reprend le mot de passe gardé dans le coffre ; faux s'il n'y en a pas. */
export const reprendrePasserelle = (adresse: string, utilisateur: string): Promise<boolean> =>
  dansLAppli() ? appeler<boolean>("nextcloud_reprendre", { adresse, utilisateur }).catch(() => false) : Promise.resolve(false);

/** Le Nextcloud retire le mot de passe d'application (au mieux), la passerelle oublie le compte, et le coffre l'efface. */
export async function oublierPasserelle(): Promise<void> {
  await invoquer("nextcloud_oublier").catch(() => undefined);
}

/** Ce que la page apprend d'une connexion par Nextcloud : jamais le mot de passe. */
/** `coffre` : ce que le coffre a répondu quand il n'a pas gardé le mot de passe (jamais rien de secret). */
export interface Connecte { adresse: string; utilisateur: string; garde: boolean; coffre?: string }

/** Login Flow v2 : ouvre la page de connexion de Nextcloud dans le navigateur ; rend son adresse. */
export const ouvrirConnexion = (adresse: string): Promise<string> => appeler<string>("nextcloud_connexion_ouvrir", { adresse });
/** Login Flow v2 : la connexion est-elle faite dans le navigateur ? */
export const attendreConnexion = (page: string): Promise<Connecte | null> => appeler<Connecte | null>("nextcloud_connexion_attendre", { page });
/** Ce que la page apprend d'une connexion en cours : sa page, et les secondes qui restent. Jamais le jeton. */
export interface EnCours { page: string; reste: number }
/** Au lancement : une connexion commencée avant que l'appli soit fermée, gardée dans le coffre ; null sinon. */
export const reprendreConnexion = (): Promise<EnCours | null> =>
  dansLAppli() ? appeler<EnCours | null>("nextcloud_connexion_reprendre").catch(() => null) : Promise.resolve(null);
export async function annulerConnexion(): Promise<void> {
  await invoquer("nextcloud_connexion_annuler").catch(() => undefined);
}

export const transportAppli: Transport = {
  requete: (r) => appeler<ReponseDav>("nextcloud_requete", { requete: { ...r, enTetes: r.enTetes ?? [] } }),
};

/** Hub'eau, par la passerelle de l'appli (src-tauri/src/hubeau.rs) : le texte JSON de la réponse. */
export const demanderHubeau = async (service: "communes_udi" | "resultats_dis", parametres: [string, string][]): Promise<string> => {
  try {
    return await appeler<string>("hubeau_demander", { service, parametres });
  } catch (e) {
    if (e instanceof ErreurNextcloud && e.code === "reseau") throw new Error("Hub’eau ne répond pas : vérifiez le réseau, ou saisissez votre eau à la main.");
    throw new Error(e instanceof Error ? e.message.replace(/^serveur:\s*/, "") : String(e));
  }
};

/** Le relais local tourne-t-il (dans l'appli de bureau) ? Alors « Ouvrir dans le navigateur » se montre. */
export const relaisDisponible = (): Promise<boolean> =>
  tauri()?.core ? tauri()!.core.invoke<boolean>("relais_disponible").catch(() => false) : Promise.resolve(false);

/** Ouvre Densitron dans un onglet du navigateur, avec la connexion de l'appli (sans le mot de passe). */
export const ouvrirDansLeNavigateur = (c: { adresse: string; utilisateur: string; dossier: string } | null): Promise<boolean> =>
  appeler<boolean>("relais_ouvrir", { connexion: c ? [["adresse", c.adresse], ["utilisateur", c.utilisateur], ["dossier", c.dossier]] : [] });

/** L'appli de bureau : s'ouvre-t-elle dans le navigateur (« onglet ») ou dans une fenêtre ? null hors ordinateur. */
export const bureauMode = async (): Promise<"onglet" | "fenetre" | null> => {
  if (!dansLAppli()) return null;
  const m = await appeler<string>("bureau_mode").catch(() => "");
  return m === "onglet" || m === "fenetre" ? m : null;
};
export const bureauChoisir = (mode: "onglet" | "fenetre"): Promise<void> => appeler<void>("bureau_choisir", { mode });
/** Quitte l'appli de bureau, et avec elle le relais. */
export const bureauQuitter = (): Promise<void> => appeler<void>("bureau_quitter");

/** Où est allé un fichier téléchargé : enregistré par l'appli (Android), ou à télécharger par la page elle-même. */
export type Enregistrement = { par: "appli"; dossier: string } | { par: "page" };

/**
 * Demande à l'appli d'enregistrer un fichier (Android seulement : la WebView ignore les liens de téléchargement). Hors
 * de l'appli, ou dans un onglet du relais, la page télécharge elle-même : rien ne part.
 */
export async function enregistrerParLAppli(nom: string, texte: string): Promise<Enregistrement> {
  const t = tauri();
  if (!t?.core) return { par: "page" };
  try {
    return await t.core.invoke<Enregistrement>("fichier_telecharger", { nom, texte });
  } catch (e) {
    throw new Error(String(e instanceof Error ? e.message : e).replace(/^(android|requete):\s*/, ""));
  }
}

/**
 * Les icônes des barres du système d'Android (heure, batterie, boutons du bas) : foncées ou claires, suivant le thème
 * affiché (apparence.ts, `iconesDesBarres`). L'appli seule est concernée ; sur l'ordinateur, la commande ne fait rien
 * (src-tauri/src/affichage.rs). Dans un navigateur ou un onglet du relais, rien ne part. Un refus ne se montre pas :
 * l'appli reste utilisable.
 */
export async function reglerLesBarres(icones: "claires" | "foncees"): Promise<void> {
  const t = tauri();
  if (!t?.core) return;
  try { await t.core.invoke<void>("affichage_barres", { foncees: icones === "foncees" }); } catch { /* les barres gardent leurs icônes d'avant */ }
}

/**
 * La connexion commune à la fenêtre et à l'onglet de l'ordinateur (src-tauri/src/bureau.rs). Null hors de l'appli de
 * bureau ou si elle ne répond pas : la page fait alors comme avant, avec sa seule mémoire.
 */
export async function lireConnexionCommune(): Promise<{ connue: boolean; connexion: { adresse: string; utilisateur: string; dossier: string } | null } | null> {
  if (!dansLAppli()) return null;
  try {
    const r = await appeler<{ connue: boolean; connexion: { adresse: string; utilisateur: string; dossier: string } | null }>("bureau_connexion_lire");
    // Sur téléphone, l'appli répond « rien de connu » et n'écrit rien : on la traite comme absente.
    return (await bureauMode()) === null ? null : r;
  } catch {
    return null;
  }
}
export async function garderConnexionCommune(connexion: { adresse: string; utilisateur: string; dossier: string } | null): Promise<void> {
  if (!dansLAppli() || (await bureauMode()) === null) return;
  try { await appeler<void>("bureau_connexion_garder", { connexion }); } catch { /* l'appli garde sa connexion d'avant ; la page se resynchronisera */ }
}
