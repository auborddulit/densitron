// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Sur l'ordinateur, la fenêtre et l'onglet du navigateur ont chacun leur mémoire ; leur connexion (adresse, compte,
// dossier) est aussi gardée par l'appli (src-tauri/src/bureau.rs, connexion-bureau.json), pour que l'un suive l'autre
// (décidé le 3 décembre 2026). Chaque page la relit au démarrage et avant chaque synchronisation, et l'écrit quand elle
// la change. Ici, ce qu'une page en fait.

import type { Connexion } from "../recettes/depot.ts";

/** Ce que l'appli garde : `connue` faux tant que rien n'a été écrit ; `connexion` vide après une déconnexion. */
export interface ConnexionCommune { connue: boolean; connexion: Connexion | null }

export type Accord =
  | { quoi: "rien" }
  /** La première fois : l'appli n'a rien ; la page lui donne la sienne. */
  | { quoi: "ecrire"; connexion: Connexion }
  /** L'autre page a changé de dossier, ou cette page n'a pas encore de connexion : elle prend celle de l'appli. */
  | { quoi: "adopter"; connexion: Connexion }
  /** L'appli est connectée à un autre compte : rien ne change sans l'utilisateur. */
  | { quoi: "autre-compte"; connexion: Connexion };

/**
 * `commune` null : pas d'appli de bureau (téléphone, navigateur seul) ; rien à faire. Une déconnexion faite ailleurs
 * n'efface rien ici : la passerelle, commune, a oublié le mot de passe, la page le verra (connexion à refaire) sans
 * perdre ce qu'elle a encore à envoyer.
 */
export function accorder(locale: Connexion | null, commune: ConnexionCommune | null): Accord {
  if (!commune) return { quoi: "rien" };
  if (!commune.connue) return locale ? { quoi: "ecrire", connexion: locale } : { quoi: "rien" };
  const c = commune.connexion;
  if (!c) return { quoi: "rien" };
  if (!locale) return { quoi: "adopter", connexion: c };
  if (c.adresse !== locale.adresse || c.utilisateur !== locale.utilisateur) return { quoi: "autre-compte", connexion: c };
  return c.dossier === locale.dossier ? { quoi: "rien" } : { quoi: "adopter", connexion: c };
}
