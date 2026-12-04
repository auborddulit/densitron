// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les fichiers recettes : un fichier BeerJSON par recette, rangé dans le sous-dossier de recettes/ qui porte son
// statut, et son numéro de version à la fin du nom (cahier, « Classement des recettes », 3 décembre 2026).
//
//   recettes/brouillons/  modifier librement ; passer en test
//   recettes/essais/      modifier ; passer en production, ou revenir en brouillon
//   recettes/production/  figée : la changer crée la version suivante, en test ; archiver
//   recettes/archives/    lecture seule ; reprendre dans une nouvelle version
//
// BeerJSON n'a pas de champ de statut : le dossier le porte, et le fichier reste valide au schéma. Le nom d'un fichier
// suit celui de la recette (en minuscules, sans accents, des tirets entre les mots ; « -2 », « -3 » si le nom est déjà
// pris par une autre recette), suivi de « -v2 », « -v3 »… à partir de la deuxième version. Renommer une recette renomme
// ses fichiers, toutes versions comprises (décidé le 3 décembre 2026, à la place du nom figé à 4 caractères au hasard).

import type { RecetteBeerJson } from "./beerjson.ts";
import { verifierSchema, type Verdict } from "./schema.ts";

export const STATUTS = {
  brouillon: { nom: "Brouillon", dossier: "brouillons", badge: "info" },
  test: { nom: "En test", dossier: "essais", badge: "attente" },
  production: { nom: "En production", dossier: "production", badge: "bon" },
  archivee: { nom: "Archivée", dossier: "archives", badge: "info" },
} as const;
export type Statut = keyof typeof STATUTS;
export const LISTE_STATUTS = Object.keys(STATUTS) as Statut[];

/** Une recette et son fichier : le nom du fichier (unique, d'un dossier à l'autre) et le statut, qui fait le dossier. */
export interface FichierRecette { fichier: string; statut: Statut; recette: RecetteBeerJson }

export const cheminDe = (f: { fichier: string; statut: Statut }): string => `recettes/${STATUTS[f.statut].dossier}/${f.fichier}`;

// Un nom de fichier : tout ce qui finit par .beerjson, sans « / » ni caractère de contrôle. Densitron nomme ses
// fichiers en minuscules sans accents, mais un fichier déposé à la main sur le Nextcloud, ou la copie d'un conflit
// (« stout (conflit téléphone 2026-12-03).beerjson »), peut s'appeler autrement.
const NOM_DE_FICHIER = /^[^/\\\p{Cc}]+\.beerjson$/u;

/** Le statut et le nom d'un chemin « recettes/<dossier>/<fichier> » ; null pour tout autre chemin. */
export function lireChemin(chemin: string): { statut: Statut; fichier: string } | null {
  const m = /^recettes\/([a-z]+)\/([^/]+)$/.exec(chemin);
  if (!m || !NOM_DE_FICHIER.test(m[2]!)) return null;
  const statut = LISTE_STATUTS.find((s) => STATUTS[s].dossier === m[1]);
  return statut ? { statut, fichier: m[2]! } : null;
}

/** La famille d'un fichier et son numéro de version : « stout-v2.beerjson » → stout, 2 ; sans suffixe, 1. */
export function familleEtVersion(fichier: string): { famille: string; version: number } {
  const m = /^(.+?)(?:-v(\d+))?\.beerjson$/.exec(fichier);
  if (!m) return { famille: fichier, version: 1 };
  return { famille: m[1]!, version: m[2] ? Number(m[2]) : 1 };
}

export const fichierDeVersion = (famille: string, version: number): string => `${famille}${version > 1 ? `-v${version}` : ""}.beerjson`;

/** La famille que donne le nom d'une recette : minuscules, sans accents, des tirets entre les mots, sans « -v2 » final. */
export function familleDuNom(nom: string): string {
  const base = nom.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  // « IPA v2 » ne doit pas se lire comme la version 2 de « ipa » : le numéro de version, c'est le fichier qui le porte.
  return base.replace(/(?:-v\d+)+$/, "") || "recette";
}

/** La famille d'un nom, unique parmi celles des fichiers existants : « ipa », sinon « ipa-2 », « ipa-3 »… */
export function familleUnique(nom: string, existants: Iterable<string>): string {
  const prises = new Set([...existants].map((f) => familleEtVersion(f).famille));
  const base = familleDuNom(nom);
  for (let n = 1; ; n++) {
    const famille = n === 1 ? base : `${base}-${n}`;
    if (!prises.has(famille)) return famille;
  }
}

/** Le fichier d'une nouvelle recette : son nom, jamais celui d'une autre recette. */
export const nouveauFichier = (nom: string, existants: Iterable<string>): string => fichierDeVersion(familleUnique(nom, existants), 1);

/**
 * Le fichier suit le nom de la recette : si le nom donne une autre famille que celle du fichier, toute la famille est
 * renommée, versions figées comprises (seul le nom du fichier change, pas leur contenu). Rend « ancien nom → nouveau »
 * pour chaque fichier de la famille, ou null s'il n'y a rien à renommer.
 */
export function renommage(fichier: string, nomDeLaRecette: string, existants: Iterable<string>): Map<string, string> | null {
  const { famille } = familleEtVersion(fichier);
  const tous = [...existants];
  const autres = tous.filter((f) => familleEtVersion(f).famille !== famille);
  const cible = familleUnique(nomDeLaRecette, autres);
  if (cible === famille) return null;
  const membres = new Set([...tous.filter((f) => familleEtVersion(f).famille === famille), fichier]);
  return new Map([...membres].map((f) => [f, fichierDeVersion(cible, familleEtVersion(f).version)]));
}

/** La version suivante de la famille d'un fichier : une de plus que la plus haute qui existe. */
export function prochaineVersion(fichier: string, tous: Iterable<{ fichier: string }>): number {
  const { famille } = familleEtVersion(fichier);
  let plus = 1;
  for (const f of tous) {
    const x = familleEtVersion(f.fichier);
    if (x.famille === famille) plus = Math.max(plus, x.version);
  }
  return plus + 1;
}

/** Le fichier de la version suivante, à créer en test. */
export function fichierDeLaVersionSuivante(fichier: string, tous: Iterable<{ fichier: string }>): string {
  return fichierDeVersion(familleEtVersion(fichier).famille, prochaineVersion(fichier, tous));
}

/** Une recette se modifie en brouillon et en test ; en production ou archivée, elle est figée. */
export const modifiable = (statut: Statut): boolean => statut === "brouillon" || statut === "test";

/** Les changements de statut permis. */
export const PASSAGES: Record<Statut, Statut[]> = {
  brouillon: ["test"],
  test: ["production", "brouillon"],
  production: ["archivee"],
  archivee: [],
};

/**
 * Change le statut d'un fichier, c'est-à-dire son dossier. Passer en production envoie aux archives la version de la
 * même famille qui y était. Rend la nouvelle liste et les fichiers déplacés en plus (ceux partis aux archives).
 */
export function changerStatut(tous: FichierRecette[], fichier: string, vers: Statut): { tous: FichierRecette[]; archives: string[] } {
  const f = tous.find((x) => x.fichier === fichier);
  if (!f) throw new Error(`Recette inconnue : ${fichier}.`);
  if (!PASSAGES[f.statut].includes(vers)) throw new Error(`Une recette ${STATUTS[f.statut].nom.toLowerCase()} ne passe pas à « ${STATUTS[vers].nom} ».`);
  const { famille } = familleEtVersion(fichier);
  const archives = vers === "production"
    ? tous.filter((x) => x.fichier !== fichier && x.statut === "production" && familleEtVersion(x.fichier).famille === famille).map((x) => x.fichier)
    : [];
  return {
    tous: tous.map((x) => (x.fichier === fichier ? { ...x, statut: vers } : archives.includes(x.fichier) ? { ...x, statut: "archivee" as const } : x)),
    archives,
  };
}

/** La version de production actuelle de la famille d'un fichier, autre que lui. */
export function enProductionDansLaFamille(fichier: string, tous: FichierRecette[]): FichierRecette | undefined {
  const { famille } = familleEtVersion(fichier);
  return tous.find((x) => x.fichier !== fichier && x.statut === "production" && familleEtVersion(x.fichier).famille === famille);
}

// ── Le contenu du fichier ─────────────────────────────────────────────────────────────────────────────────────────

/** Ce que contient un fichier recette : une seule recette, comme l'export de Werb. */
export const contenuDuFichier = (recette: RecetteBeerJson) => ({ beerjson: { version: 2.06, recipes: [recette] } });

/** Le texte du fichier, tel qu'il s'enregistre et s'importe dans le logiciel de brassage. */
export const texteDuFichier = (recette: RecetteBeerJson): string => `${JSON.stringify(contenuDuFichier(recette), null, 2)}\n`;

/** Avant d'enregistrer : un nom, puis le schéma officiel BeerJSON (nom, type, auteur, rendement, volume, ingrédients…). */
export function verifierAvantEnregistrement(recette: RecetteBeerJson): Verdict {
  if (!recette.name?.trim()) return { valide: false, message: "Donnez un nom à la recette." };
  const v = verifierSchema(contenuDuFichier(recette));
  return v.valide ? v : { valide: false, message: `Le fichier ne passerait pas le schéma BeerJSON, il n’est pas enregistré. ${v.message}` };
}

// ── Ce que la fiche montre du statut ──────────────────────────────────────────────────────────────────────────────

export type ActionStatut = "test" | "production" | "brouillon" | "archivee" | "version";
export interface CarteStatut {
  statut: Statut;
  titre: string;
  badge: "info" | "attente" | "bon";
  version: number;
  /** En quelques mots, à la place du chemin du dossier (liste de relecture, 3 décembre 2026). */
  resume: string;
  texte: string;
  /** Le bouton du haut de la fiche : « Modifier », ou « Créer la version N » pour une recette en production. */
  modifier: { libelle: string; action: "modifier" | "version" };
  actions: { action: ActionStatut; libelle: string; secondaire: boolean }[];
}

/** La carte « Statut de la recette » de la fiche : où en est la recette, et ce qu'on peut en faire (prototype). */
export function carteStatut(f: { fichier: string; statut: Statut }, tous: Iterable<{ fichier: string }>): CarteStatut {
  const { version } = familleEtVersion(f.fichier);
  const suivante = prochaineVersion(f.fichier, tous);
  const textes: Record<Statut, string> = {
    brouillon: "En conception. Passez-la en test pour la brasser une première fois.",
    test: "En essai. Quand elle est au point, passez-la en production.",
    production: "Figée : c’est la recette brassée. Pour la changer, créez une nouvelle version, en test.",
    archivee: "Archivée : gardée pour mémoire, en lecture seule.",
  };
  const actions: Record<Statut, CarteStatut["actions"]> = {
    brouillon: [{ action: "test", libelle: "Passer en test", secondaire: false }],
    test: [{ action: "production", libelle: "Passer en production", secondaire: false }, { action: "brouillon", libelle: "Revenir en brouillon", secondaire: true }],
    // Créer la version suivante est le bouton du haut de la fiche : pas de doublon ici (décidé le 3 décembre 2026).
    production: [{ action: "archivee", libelle: "Archiver", secondaire: true }],
    archivee: [{ action: "version", libelle: `Reprendre en version ${suivante}`, secondaire: true }],
  };
  const resumes: Record<Statut, string> = {
    brouillon: "Modifiable",
    test: "Modifiable, en essai",
    production: `Figée depuis la version ${version}`,
    archivee: "En lecture seule",
  };
  return {
    statut: f.statut, titre: STATUTS[f.statut].nom, badge: STATUTS[f.statut].badge, version, resume: resumes[f.statut], texte: textes[f.statut],
    modifier: f.statut === "production" ? { libelle: `Créer la version ${suivante}`, action: "version" } : { libelle: "Modifier", action: "modifier" },
    actions: actions[f.statut],
  };
}

// ── Les copies de conflit ─────────────────────────────────────────────────────────────────────────────────────────
// Quand un fichier a changé sur le Nextcloud pendant qu'on le modifiait ailleurs, rien n'est écrasé : la version de
// l'appareil est enregistrée à côté, sous « <nom> (conflit <appareil> AAAA-MM-JJ).beerjson » (cahier, « Stockage sur
// Nextcloud »), et l'utilisateur choisit.

const COPIE_DE_CONFLIT = /^(.+) \(conflit (.+) (\d{4}-\d{2}-\d{2})(?: (\d+))?\)\.beerjson$/u;

/** Le nom de la copie de conflit d'un fichier ; « 2 », « 3 »… s'il en existe déjà une du même jour. */
export function nomDeCopieDeConflit(fichier: string, appareil: string, date: string, rang = 1): string {
  const base = fichier.replace(/\.beerjson$/, "");
  return `${base} (conflit ${appareil} ${date}${rang > 1 ? ` ${rang}` : ""}).beerjson`;
}

/** Le fichier dont une copie de conflit vient, l'appareil et la date ; null pour un fichier ordinaire. */
export function lireCopieDeConflit(nom: string): { fichier: string; appareil: string; date: string } | null {
  const m = COPIE_DE_CONFLIT.exec(nom);
  return m ? { fichier: `${m[1]}.beerjson`, appareil: m[2]!, date: m[3]! } : null;
}
