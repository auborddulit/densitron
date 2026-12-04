// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Télécharger un fichier fabriqué dans la page (un .beerjson, un .md, un .xml), sans rien envoyer nulle part. Sur
// Android, la WebView ignore les liens de téléchargement : l'appli enregistre le fichier dans Téléchargements/Densitron
// (src-tauri/src/fichiers.rs). Ailleurs (ordinateur, onglet du navigateur), la page le télécharge par un lien.

import { enregistrerParLAppli, type Enregistrement } from "./nextcloud/transport.ts";

/** Le téléchargement par un lien de la page ; faux si la page refuse. */
export function parLeLien(nom: string, texte: string, type: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([texte], { type }));
    const lien = document.createElement("a");
    lien.href = url;
    lien.download = nom;
    document.body.append(lien);
    lien.click();
    lien.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

/** L'annonce à faire : ce qui s'est passé, ou pourquoi ça n'a pas marché (alerte). */
export interface Resultat { texte: string; alerte: boolean }

export async function telecharger(
  nom: string, texte: string, type = "application/json",
  moyens: { appli: (nom: string, texte: string) => Promise<Enregistrement>; lien: (nom: string, texte: string, type: string) => boolean } = { appli: enregistrerParLAppli, lien: parLeLien },
): Promise<Resultat> {
  try {
    const r = await moyens.appli(nom, texte);
    if (r.par === "appli") return { texte: `${nom} enregistré dans ${r.dossier}.`, alerte: false };
  } catch (e) {
    return { texte: `${nom} n’a pas pu être enregistré : ${e instanceof Error ? e.message : String(e)}`, alerte: true };
  }
  return moyens.lien(nom, texte, type) ? { texte: `${nom} téléchargé.`, alerte: false } : { texte: "Téléchargement refusé.", alerte: true };
}

// Essai du ticket n° 59.
