// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'état d'envoi d'une recette (ticket n° 54, tranché le 4 décembre 2026) : ce que la fiche en dit, le chemin de son
// fichier en bas de la fiche, et l'annonce d'enregistrement en deux temps (« Enregistrée sur cet appareil. » tout de
// suite, « Enregistrée et envoyée. » quand ce fichier-là n'attend plus d'envoi). Sans React ni réseau : la fiche et
// `Application.tsx` ne font que l'afficher.

import { STATUTS, type Statut } from "../recettes/fichiers.ts";
import { dossierNet } from "./connexion.ts";
import { attendEnvoi, type EtatSynchro } from "./synchro.ts";

/**
 * Ce que la fiche dit de l'envoi : à jour, à envoyer, ou deux versions à départager. `lien` : le texte du lien vers
 * l'écran du choix, qui suit `texte` (« Deux versions : choisir laquelle garder », comme le prototype).
 */
export interface EtatEnvoi {
  texte: "À jour sur le Nextcloud" | "À envoyer" | "Deux versions :";
  niveau: "bon" | "info" | "mauvais";
  lien: "choisir laquelle garder" | null;
}

/** L'état d'envoi d'une recette ; null sans Nextcloud branché, où la fiche n'en dit rien. Le conflit passe avant. */
export function etatDEnvoi(e: EtatSynchro, fichier: string, branche: boolean): EtatEnvoi | null {
  if (!branche) return null;
  if (e.conflits.some((c) => c.fichier === fichier)) return { texte: "Deux versions :", niveau: "mauvais", lien: "choisir laquelle garder" };
  const f = e.fichiers.find((x) => x.fichier === fichier);
  if (!f || attendEnvoi(e, f)) return { texte: "À envoyer", niveau: "info", lien: null };
  return { texte: "À jour sur le Nextcloud", niveau: "bon", lien: null };
}

/**
 * Le chemin du fichier, en bas de la fiche : le dossier de son statut et son nom, avec le dossier de Densitron devant
 * quand un Nextcloud est branché (`dossier` : celui de la connexion ; null sans Nextcloud).
 */
export function cheminDuFichier(fichier: string, statut: Statut, dossier: string | null): string {
  const devant = dossier === null ? "" : dossierNet(dossier);
  return `${devant ? `${devant}/` : ""}recettes/${STATUTS[statut].dossier}/${fichier}`;
}

/**
 * Les deux annonces d'un enregistrement : `aussitot`, dès que la recette est gardée sur l'appareil ; `envoyee`, quand
 * elle est arrivée sur le Nextcloud. `version` : la nouvelle version et celle d'où elle vient, quand l'enregistrement
 * en crée une ; `suite` : ce qui s'ajoute aux deux (le renommage du fichier).
 */
export function annoncesDEnregistrement(version: { nouvelle: number; ancienne: number } | null, suite: string): { aussitot: string; envoyee: string } {
  if (version) {
    const reste = ` La version ${version.ancienne} reste telle quelle.`;
    return {
      aussitot: `Version ${version.nouvelle} enregistrée, en test.${reste}${suite}`,
      envoyee: `Version ${version.nouvelle} enregistrée, en test, et envoyée.${reste}${suite}`,
    };
  }
  return { aussitot: `Enregistrée sur cet appareil.${suite}`, envoyee: `Enregistrée et envoyée.${suite}` };
}

/**
 * Après une synchronisation, que faire de l'annonce « envoyée » d'un fichier qui vient d'être enregistré :
 * - « annoncer » : il n'attend plus d'envoi (renommage compris) ;
 * - « attendre » : il attend encore, mais une synchronisation est déjà relancée (`relancee`) ; la phrase viendra après
 *   celle qui l'aura vraiment envoyé ;
 * - « oublier » : l'envoi a échoué (hors connexion), la recette est en conflit (l'annonce de conflit suffit) ou elle
 *   n'est plus sur l'appareil ; la première phrase reste, rien d'autre ne s'annonce.
 */
export function suiteDeLEnvoi(e: EtatSynchro, fichier: string, relancee: boolean): "annoncer" | "attendre" | "oublier" {
  const f = e.fichiers.find((x) => x.fichier === fichier);
  if (!f || e.conflits.some((c) => c.fichier === fichier)) return "oublier";
  if (!attendEnvoi(e, f)) return "annoncer";
  return relancee ? "attendre" : "oublier";
}
