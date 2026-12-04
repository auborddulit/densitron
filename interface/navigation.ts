// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les adresses de l'application, gardées dans l'historique du navigateur (jamais dans l'URL : l'appli tourne aussi
// dans une coquille Tauri). Ouvrir un écran ajoute une entrée, pour que le bouton « retour » d'Android y ramène ;
// changer d'onglet dans une recette (fiche ou éditeur) remplace l'entrée, et le retour quitte l'écran.

export const ONGLETS = [
  ["recette", "Recette"],
  ["empatage", "Empâtage"],
  ["eau", "Eau"],
  ["fermentation", "Fermentation"],
  ["notes", "Notes"],
] as const;
export type Onglet = (typeof ONGLETS)[number][0];

export const QUOI_AJOUTER = ["fermentescible", "houblon", "divers", "levure"] as const;
export type QuoiAjouter = (typeof QUOI_AJOUTER)[number];

export type Adresse =
  | { ecran: "liste" }
  | { ecran: "nextcloud" }
  | { ecran: "reglages" }
  | { ecran: "alertes" }
  | { ecran: "a-propos" }
  /** Un matériel, par son chemin (« materiel/salle.beerjson ») ; null pour un nouveau. */
  | { ecran: "materiel"; chemin: string | null }
  | { ecran: "conflit"; fichier: string }
  /** Comparer une version d'une recette avec une autre de ses versions (ticket n° 6). */
  | { ecran: "comparer"; fichier: string }
  | { ecran: "recette"; fichier: string; onglet: Onglet }
  | { ecran: "editer"; fichier: string; onglet: Onglet }
  | { ecran: "ajouter"; fichier: string; onglet: Onglet; quoi: QuoiAjouter };

export const LISTE: Adresse = { ecran: "liste" };

/** Relit une adresse gardée dans l'historique ; tout ce qui ne se reconnaît pas ramène à la liste. */
export function lireAdresse(etat: unknown): Adresse {
  const a = etat as Partial<{ ecran: string; fichier: string; onglet: string; quoi: string }> | null;
  if (a?.ecran === "nextcloud") return { ecran: "nextcloud" };
  if (a?.ecran === "reglages") return { ecran: "reglages" };
  if (a?.ecran === "alertes") return { ecran: "alertes" };
  if (a?.ecran === "a-propos") return { ecran: "a-propos" };
  if (a?.ecran === "materiel") {
    const c = (a as { chemin?: unknown }).chemin;
    return { ecran: "materiel", chemin: typeof c === "string" && /^materiel\/[^/]+\.beerjson$/.test(c) ? c : null };
  }
  if (!a || typeof a.fichier !== "string") return LISTE;
  if (a.ecran === "conflit") return { ecran: "conflit", fichier: a.fichier };
  if (a.ecran === "comparer") return { ecran: "comparer", fichier: a.fichier };
  const onglet = ONGLETS.some(([k]) => k === a.onglet) ? (a.onglet as Onglet) : "recette";
  if (a.ecran === "recette" || a.ecran === "editer") return { ecran: a.ecran, fichier: a.fichier, onglet };
  if (a.ecran === "ajouter" && QUOI_AJOUTER.includes(a.quoi as QuoiAjouter)) return { ecran: "ajouter", fichier: a.fichier, onglet, quoi: a.quoi as QuoiAjouter };
  return LISTE;
}

/** Ouvrir un écran : une entrée de plus. Changer d'onglet dans le même écran de la même recette : la même entrée, remplacée. */
export function maniereDAller(depuis: Adresse, vers: Adresse): "ajouter" | "remplacer" {
  return depuis.ecran === vers.ecran && (depuis.ecran === "recette" || depuis.ecran === "editer") && "fichier" in vers && depuis.fichier === vers.fichier ? "remplacer" : "ajouter";
}

/** Vrai quand on quitte l'édition d'une recette : ni l'éditeur ni le choix d'un ingrédient de cette recette. */
export function quitteLEdition(depuis: Adresse, vers: Adresse): boolean {
  const edite = (a: Adresse) => (a.ecran === "editer" || a.ecran === "ajouter" ? a.fichier : null);
  const f = edite(depuis);
  return f !== null && edite(vers) !== f;
}

/** Combien d'entrées remonter pour sortir de l'édition : une depuis l'éditeur, deux depuis le choix d'un ingrédient.
 *  Sur grand écran, ouvrir une autre recette dans la liste pendant l'édition remonte d'abord jusqu'à l'écran
 *  d'avant l'éditeur ; ainsi le retour ne rouvre pas un éditeur abandonné. */
export function pasDeSortieDeLEdition(a: Adresse): number {
  return a.ecran === "editer" ? 1 : a.ecran === "ajouter" ? 2 : 0;
}
