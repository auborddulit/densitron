// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Se connecter au Nextcloud (demandes 6a et 6b). Par le Login Flow v2 : la page de connexion de Nextcloud s'ouvre dans
// le navigateur, l'appli attend la réponse, et le mot de passe d'application va droit dans la passerelle et le coffre
// du système, sans passer par la page. En secours : un mot de passe d'application saisi à la main. Dans les deux cas,
// on vérifie ensuite que le Nextcloud accepte le compte.

import { CORPS_PROPFIND } from "./propfind.ts";
import { ErreurNextcloud, type Transport } from "./transport.ts";

/**
 * Les attentes de connexion successives : chacune sait si elle a été remplacée ou annulée. Un simple drapeau
 * « annulé » ne suffit pas : remis à faux par une nouvelle tentative, il réveillerait l'attente annulée, qui prendrait
 * la réponse de Nextcloud à la place de la nouvelle.
 */
export class Tentatives {
  private derniere = 0;
  /** Commence une attente ; la fonction rendue dit si elle est annulée ou remplacée. */
  commencer(): () => boolean {
    const moi = ++this.derniere;
    return () => this.derniere !== moi;
  }
  renoncer(): void {
    this.derniere++;
  }
}

/**
 * Attend la connexion faite dans le navigateur : demande toutes les deux secondes, pendant vingt minutes au plus (la
 * durée de validité du jeton chez Nextcloud). Une coupure du réseau n'arrête pas l'attente. Rend null si l'on renonce
 * ou si le délai passe.
 */
export async function attendreLaConnexion<T>(attendre: () => Promise<T | null>, o: { annule: () => boolean; dormir?: (ms: number) => Promise<void>; intervalle?: number; delai?: number }): Promise<T | null> {
  const dormir = o.dormir ?? ((ms: number) => new Promise<void>((fin) => setTimeout(fin, ms)));
  const intervalle = o.intervalle ?? 2000;
  const fois = Math.ceil((o.delai ?? 20 * 60_000) / intervalle);
  for (let i = 0; i < fois && !o.annule(); i++) {
    try {
      const r = await attendre();
      if (r !== null) return o.annule() ? null : r;
    } catch (e) {
      if (!(e instanceof ErreurNextcloud && e.code === "reseau")) throw e;
    }
    await dormir(intervalle);
  }
  return null;
}

/** Le dossier proposé par défaut, comme dans le prototype. */
export const DOSSIER_PAR_DEFAUT = "Brassage";

/** Le dossier tel que l'utilisateur l'écrit, sans « / » au début ni à la fin ; vide pour la racine. */
export const dossierNet = (dossier: string): string => dossier.trim().replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");

/** Vérifie que le Nextcloud accepte le compte : une requête PROPFIND sur le dossier de l'utilisateur. */
export async function verifierCompte(t: Transport): Promise<void> {
  const r = await t.requete({ methode: "PROPFIND", chemin: "", enTetes: [["Depth", "0"], ["Content-Type", "application/xml; charset=utf-8"]], corps: CORPS_PROPFIND });
  if (r.statut === 207) return;
  if (r.statut === 401) throw new ErreurNextcloud("refuse", "Le Nextcloud refuse ce compte ou ce mot de passe d’application.");
  if (r.statut === 404) throw new ErreurNextcloud("refuse", "Ce compte n’existe pas sur ce Nextcloud.");
  throw new ErreurNextcloud("serveur", `Le Nextcloud a répondu ${r.statut} : ce n’est peut-être pas un Nextcloud.`);
}

/** Le mot qui nomme cet appareil dans une copie de conflit. */
export const nomDeLAppareil = (agent: string = globalThis.navigator?.userAgent ?? ""): string => (/Android|iPhone|iPad/i.test(agent) ? "téléphone" : "ordinateur");

/** La date du jour, AAAA-MM-JJ, à l'heure de l'appareil. */
export function dateDuJour(maintenant = new Date()): string {
  const deux = (n: number) => String(n).padStart(2, "0");
  return `${maintenant.getFullYear()}-${deux(maintenant.getMonth() + 1)}-${deux(maintenant.getDate())}`;
}

/** « à l'instant », « il y a 5 min », « il y a 2 h », ou la date. */
export function depuis(instant: number, maintenant: number): string {
  const s = Math.max(0, Math.round((maintenant - instant) / 1000));
  if (s < 60) return "à l’instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.floor(s / 3600)} h`;
  return new Date(instant).toLocaleDateString("fr-FR");
}
