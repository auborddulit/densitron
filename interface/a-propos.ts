// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que dit l'écran « À propos » (Réglages › À propos, décidé le 4 décembre 2026) : la version, la licence de
// Densitron et l'absence de garantie, puis tout ce que l'appli reprend d'autres projets, avec l'auteur et la licence
// de chacun. Les licences MIT et OFL demandent que ces mentions accompagnent l'appli, et le BJCP que la sienne soit
// dans l'appli elle-même : un fichier du dépôt ne suffit pas.
//
// Pas de nom de personne (décidé le 4 décembre 2026). L'adresse du code est celle du dépôt, rendu public le même
// jour ; un essai la compare à celle de Cargo.toml. Aucun lien : la page n'ouvre rien hors de l'appli, les adresses
// s'écrivent en clair.
//
// Une bibliothèque nouvelle s'ajoute ici en même temps qu'au tableau du README : l'essai compare cette liste à
// package.json et à src-tauri/Cargo.toml.

import paquet from "../package.json" with { type: "json" };
import mentions from "./mentions-coquille.genere.json" with { type: "json" };

export const VERSION: string = paquet.version;

export const AUTEURS = "© 2026 Les contributeurs de Densitron";
export const LICENCE = "AGPL-3.0-or-later";

/** L'avis de licence : ce que l'AGPL demande d'afficher (droits, absence de garantie, où lire la licence). */
export const AVIS: string[] = [
  "Densitron est un logiciel libre : vous pouvez l’utiliser, le redistribuer et le modifier selon les termes de la licence publique générale GNU Affero (AGPL), version 3 ou, à votre choix, toute version ultérieure, publiée par la Free Software Foundation.",
  "Densitron est distribué dans l’espoir qu’il sera utile, mais sans aucune garantie, pas même celle d’être propre à la vente ou à un usage particulier.",
  "Le texte de la licence est au bas de cette page, en anglais : c’est lui qui fait foi. Il se lit aussi sur www.gnu.org/licenses/agpl-3.0.html.",
];

/** Où lire et reprendre le code source : l'AGPL veut que chacun puisse l'obtenir. */
export const ADRESSE_DU_CODE = "github.com/auborddulit/densitron";
export const CODE_SOURCE = `Le code source de Densitron est public : ${ADRESSE_DU_CODE}. Chacun peut le lire, le reprendre et proposer des changements.`;

/** Ce qui est repris d'un autre projet et livré dans la page : code, données, police. */
export interface Reprise {
  quoi: string;
  origine: string;
  /** La ligne de copyright, telle que le projet l'écrit. */
  auteur: string;
  licence: string;
}

export const REPRISES: Reprise[] = [
  { quoi: "Moteur de calcul et recettes d’exemple", origine: "Werb", auteur: "Copyright (c) 2026 Nicolas Dreno", licence: "MIT" },
  {
    quoi: "Catalogue des ingrédients",
    origine: "Brewtarget (dossier data/), dont les levures de brewerwall/yeasts et des fermentescibles de la malterie The Swaen et de beer-analytics.com",
    auteur: "Les auteurs de Brewtarget",
    licence: "GPL v3 ; CC BY-SA 4.0 pour la part de beer-analytics.com. Densitron n’en garde que les noms et les chiffres utiles",
  },
  {
    quoi: "Malts de 37 malteries, dans le catalogue des ingrédients : jeu de données beerproto/dataset, fichier fermentables/malts.csv (mis à jour en août 2022, repris le 5 décembre 2026). Densitron n’en garde que les noms et les chiffres utiles",
    origine: "BeerProto",
    auteur: "Copyright (c) 2020 BeerProto",
    licence: "MIT",
  },
  { quoi: "Schémas du format BeerJSON 1.0.2", origine: "BeerJSON", auteur: "Copyright (c) 2017 beerjson", licence: "MIT" },
  { quoi: "Contrôle des fichiers par ces schémas", origine: "ajv", auteur: "Copyright (c) 2015-2021 Evgeny Poberezkin", licence: "MIT" },
  { quoi: "Affichage des écrans", origine: "React et React DOM", auteur: "Copyright (c) Meta Platforms, Inc. and affiliates.", licence: "MIT" },
  { quoi: "Police de caractères", origine: "Schibsted Grotesk", auteur: "Copyright 2023 The Schibsted-Grotesk Project Authors", licence: "SIL Open Font License 1.1" },
];

/** Les bibliothèques de la coquille (l'appli qui porte la page), celles que Densitron demande lui-même. */
export interface Bibliotheque { nom: string; role: string; licence: string }

export const COQUILLE: Bibliotheque[] = [
  { nom: "tauri", role: "la fenêtre de l’appli, sur ordinateur et sur téléphone", licence: "MIT ou Apache-2.0" },
  { nom: "tauri-plugin-opener", role: "ouvrir la page de connexion de Nextcloud dans le navigateur", licence: "MIT ou Apache-2.0" },
  { nom: "reqwest", role: "les requêtes vers le Nextcloud et vers Hub’eau", licence: "MIT ou Apache-2.0" },
  { nom: "rustls", role: "le chiffrement de ces requêtes (HTTPS)", licence: "Apache-2.0, ISC ou MIT" },
  { nom: "ring", role: "la cryptographie de rustls", licence: "Apache-2.0 et ISC" },
  { nom: "webpki-roots", role: "les autorités de certification de Mozilla", licence: "CDLA-Permissive-2.0" },
  { nom: "url", role: "les adresses du Nextcloud", licence: "MIT ou Apache-2.0" },
  { nom: "serde", role: "le passage des données entre la page et l’appli", licence: "MIT ou Apache-2.0" },
  { nom: "serde_json", role: "la lecture des réponses en JSON", licence: "MIT ou Apache-2.0" },
  { nom: "keyring", role: "le coffre du système, pour le mot de passe d’application", licence: "MIT ou Apache-2.0" },
];

/**
 * Toutes les bibliothèques Rust de la coquille, celles que les précédentes demandent comprises, regroupées par licence
 * (ticket n° 20, décidé le 4 décembre 2026) : leurs licences veulent que le nom des auteurs et le texte de la licence
 * accompagnent l'appli. Le fichier se refait par `npm run mentions` (outils/generer-mentions.ts, avec cargo-about) ;
 * un essai vérifie qu'il suit src-tauri/Cargo.lock.
 */
export interface BibliothequeCoquille {
  nom: string;
  version: string;
  /** La licence que la bibliothèque déclare, telle qu'elle l'écrit : « MIT OR Apache-2.0 ». */
  licence: string;
  /** Ses lignes de copyright, lues dans son fichier de licence ; à défaut, les auteurs qu'elle déclare. */
  auteurs: string[];
}

export interface LicenceCoquille {
  /** L'identifiant SPDX : « MIT », « Apache-2.0 ». */
  id: string;
  nom: string;
  /** Le texte de la licence, une seule fois, sans les lignes de copyright : chaque bibliothèque porte les siennes. */
  texte: string;
  bibliotheques: BibliothequeCoquille[];
}

export const MENTIONS_COQUILLE: LicenceCoquille[] = mentions;

export const TITRE_COQUILLE = "Bibliothèques de la coquille";

/** Combien de bibliothèques la liste nomme : une bibliothèque sous deux licences compte une fois. */
export function nombreDeBibliotheques(): number {
  return new Set(MENTIONS_COQUILLE.flatMap((l) => l.bibliotheques.map((b) => `${b.nom} ${b.version}`))).size;
}

/**
 * La liste couvre tous les systèmes à la fois, et la MPL-2.0 demande de dire où trouver le code source de ses fichiers :
 * toutes ces bibliothèques viennent de crates.io, reprises sans modification (un essai le vérifie dans Cargo.lock).
 */
export const SUITE_COQUILLE = `Ces bibliothèques en demandent d’autres. Toutes celles que nomme la liste figée de la coquille, ${nombreDeBibliotheques()}, sont ci-dessous, regroupées par licence, chacune avec ses auteurs ; certaines ne servent que sur un autre système que le vôtre. Leur code source se trouve sur crates.io, sous le même nom et la même version. Quand une bibliothèque laisse le choix entre plusieurs licences, Densitron retient la première de cette liste qu’elle propose. Le texte de chaque licence n’est donné qu’une fois, en anglais.`;

/** Le titre d'un groupe : « MIT License · 456 bibliothèques ». */
export function titreDeLicence(l: LicenceCoquille): string {
  const n = l.bibliotheques.length;
  return `${l.nom} · ${n} bibliothèque${n > 1 ? "s" : ""}`;
}

/** Ce qui se dit sous le nom d'une bibliothèque : ses auteurs, et sa licence déclarée quand elle laisse un choix. */
export function ligneDeBibliotheque(b: BibliothequeCoquille, id: string): string {
  return [b.auteurs.join(" ; "), b.licence === id ? "" : `licence déclarée : ${b.licence}`].filter(Boolean).join(" · ");
}

/** Ce dont Densitron s'inspire sans en reprendre le code : chiffres des styles, tableaux, formules, données publiques. */
export interface Source { quoi: string; texte: string }

/** La mention que le BJCP demande dans l'appli elle-même : son copyright, et où trouver la version à jour. */
export const MENTION_BJCP = "Copyright 2021, Beer Judge Certification Program, Inc. La version à jour de ces lignes directrices est sur www.bjcp.org.";

export const SOURCES: Source[] = [
  { quoi: "Styles de bière", texte: `Les noms, les numéros et les chiffres des styles viennent des BJCP Beer Style Guidelines 2021. ${MENTION_BJCP}` },
  { quoi: "Eau", texte: "Ce que demande le style : tableaux 18 et 19 de « Water: A Comprehensive Guide for Brewers », John Palmer et Colin Kaminski, 2013. pH d’empâtage : modèle simplifié de Kai Troester, alcalinité résiduelle de Kolbach." },
  { quoi: "Eau de votre commune", texte: "Résultats du contrôle sanitaire de l’eau distribuée, publiés par le ministère chargé de la Santé sous Licence Ouverte (Etalab) et servis par Hub’eau (eaufrance : BRGM et OFB)." },
  { quoi: "Formules", texte: "Amertume : Glenn Tinseth, Jackie Rager ; sous 100 °C, cinétique de Mark Malowicki. Couleur : Dan Morey, Ray Daniels. Température de l’eau d’empâtage : John Palmer." },
];

/**
 * Les paragraphes d'un texte de licence : les fichiers coupent leurs lignes à 75 caractères, ce qui se lit mal sur un
 * téléphone. On garde chaque mot, dans l'ordre ; seuls les retours à la ligne à l'intérieur d'un paragraphe partent.
 */
export function paragraphes(texte: string): string[] {
  return texte.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
}
