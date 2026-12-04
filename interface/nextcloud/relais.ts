// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Densitron dans un onglet du navigateur, par le relais local de l'appli de bureau (src-tauri/src/relais.rs, décidé le
// 3 décembre 2026). L'appli ouvre l'onglet sur http://127.0.0.1:47180/#jeton=…&adresse=…&utilisateur=…&dossier=… :
// le fragment ne part jamais sur le réseau. La page garde le jeton (pour le favori), reprend la connexion de l'appli,
// puis efface le fragment. Ensuite, chaque commande de la passerelle part au relais, avec le jeton, en JSON. La
// connexion suit ensuite celle de l'appli (connexion-commune.ts), même si elle change dans la fenêtre.

import type { Connexion, Stockage } from "../recettes/depot.ts";
import { ErreurNextcloud } from "./transport.ts";

export const CLE_RELAIS = "densitron.relais.v1";

export interface Fragment { jeton: string | null; connexion: Connexion | null }

/** Ce que l'appli a mis dans le fragment de l'adresse. */
export function lireFragment(hash: string): Fragment {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const jeton = p.get("jeton");
  const adresse = p.get("adresse"), utilisateur = p.get("utilisateur");
  return {
    jeton: jeton && /^[0-9a-f]{64}$/.test(jeton) ? jeton : null,
    connexion: adresse && utilisateur ? { adresse, utilisateur, dossier: p.get("dossier") ?? "" } : null,
  };
}

/**
 * À l'ouverture de l'onglet : garde le jeton, et la connexion de l'appli si l'onglet n'en a pas encore (sans le mot
 * de passe, qui reste dans l'appli). Rend vrai si le fragment portait un jeton (il faut alors l'effacer de l'adresse).
 */
export function accueillirRelais(stockage: Stockage | null, hash: string, garderConnexion: (c: Connexion) => void, connexionActuelle: Connexion | null): boolean {
  const f = lireFragment(hash);
  if (!f.jeton || !stockage) return false;
  try {
    stockage.setItem(CLE_RELAIS, JSON.stringify({ jeton: f.jeton }));
  } catch {
    return false;
  }
  if (f.connexion && !connexionActuelle) garderConnexion(f.connexion);
  return true;
}

export function jetonDuRelais(stockage: Stockage | null): string | null {
  try {
    const j = (JSON.parse(stockage?.getItem(CLE_RELAIS) ?? "{}") as { jeton?: unknown }).jeton;
    return typeof j === "string" && /^[0-9a-f]{64}$/.test(j) ? j : null;
  } catch {
    return null;
  }
}

type Recuperer = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * Une commande de la passerelle, par le relais. Ses erreurs reviennent comme celles de l'appli (« reseau: … ») ;
 * l'appli fermée, ou un jeton refusé, se disent en clair.
 */
export async function invoquerParLeRelais<T>(recuperer: Recuperer, jeton: string, commande: string, args: Record<string, unknown> = {}): Promise<T> {
  let r;
  try {
    r = await recuperer(`/api/${commande}`, { method: "POST", headers: { "Content-Type": "application/json", "X-Densitron-Jeton": jeton }, body: JSON.stringify(args) });
  } catch {
    throw new ErreurNextcloud("reseau", "L’appli Densitron est fermée : ouvrez-la sur l’ordinateur, l’onglet en a besoin pour joindre le Nextcloud.");
  }
  if (r.status === 401) throw new ErreurNextcloud("non-configure", "Le relais ne reconnaît plus cet onglet : rouvrez-le depuis l’appli (Réglages › Ouvrir dans le navigateur).");
  if (!r.ok) throw new ErreurNextcloud("serveur", `Le relais a répondu ${r.status}.`);
  const o = (await r.json()) as { ok?: T; erreur?: string };
  if (typeof o.erreur === "string") throw o.erreur;
  return o.ok as T;
}
