// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Fabrique les mentions des bibliothèques Rust de la coquille : `interface/mentions-coquille.genere.json`, que montre
// Réglages › À propos (ticket n° 20, décidé le 4 décembre 2026). Les paquets (APK, .deb, AppImage) embarquent ces
// bibliothèques ; leurs licences demandent que le nom des auteurs et le texte de la licence accompagnent l'appli.
//
// cargo-about (MIT ou Apache-2.0, version figée ci-dessous) lit la licence de chaque bibliothèque et ses fichiers de
// licence, et refuse toute licence absente de `src-tauri/about.toml`. C'est un outil de fabrication : il n'entre pas
// dans l'appli, et la construction sur GitHub ne l'emploie pas. Ce script range son résultat par licence : le texte
// de chaque licence une seule fois, et pour chaque bibliothèque ses lignes de copyright.
//
// Cargo.lock nomme aussi des bibliothèques qu'aucune plateforme ne compile (des options que Densitron n'active pas) :
// cargo-about ne les juge pas. Elles figurent quand même dans la liste, sous la première licence admise qu'elles
// déclarent, pour que la liste suive Cargo.lock ligne à ligne.
//
// Installer l'outil : `cargo install --locked cargo-about@0.9.3 --features cli`. Lancer : `npm run mentions`.
// Un essai vérifie que le fichier rangé dans le dépôt suit src-tauri/Cargo.lock.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type { BibliothequeCoquille, LicenceCoquille } from "../interface/a-propos.ts";

/** La version de cargo-about, figée : une autre version peut ranger les licences autrement. */
export const CARGO_ABOUT = "0.9.3";

export const FICHIER_MENTIONS = fileURLToPath(new URL("../interface/mentions-coquille.genere.json", import.meta.url));
const MANIFESTE = fileURLToPath(new URL("../src-tauri/Cargo.toml", import.meta.url));
const LICENCES_ADMISES = fileURLToPath(new URL("../src-tauri/about.toml", import.meta.url));

/** Une bibliothèque, telle que cargo la décrit (cargo metadata, et `used_by` de cargo-about). */
export interface PaquetCargo { name: string; version: string; source: string | null; license: string | null; authors: string[] }

/** Ce qu'on lit de `cargo about generate --format json` : un texte de licence, et les bibliothèques qui le portent. */
export interface SortieCargoAbout {
  licenses: { id: string; name: string; text: string; source_path: string | null; used_by: { crate: PaquetCargo }[] }[];
}

/** Les licences admises, dans l'ordre de `accepted` (about.toml). */
export function licencesAdmises(aboutToml: string): string[] {
  const liste = /^accepted\s*=\s*\[([^\]]*)\]/m.exec(aboutToml.replace(/^\s*#.*$/gm, ""));
  if (!liste) throw new Error("about.toml : la liste « accepted » ne se lit pas.");
  return [...liste[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

/** Les paquets que nomme un Cargo.lock. Sans `source`, le paquet est du dépôt : la coquille, son module du coffre. */
export function paquetsDuVerrou(verrou: string): { nom: string; version: string; source: string | null }[] {
  return verrou.split(/^\[\[package\]\]$/m).slice(1).map((bloc) => {
    const champ = (nom: string) => new RegExp(`^${nom} = "([^"]*)"$`, "m").exec(bloc)?.[1] ?? null;
    const nom = champ("name"), version = champ("version");
    if (!nom || !version) throw new Error(`Cargo.lock : un paquet sans nom ou sans version.\n${bloc}`);
    return { nom, version, source: champ("source") };
  });
}

/** Ce qui sépare la liste des mentions d'un Cargo.lock : les bibliothèques qui y manquent, celles qui y sont en trop. */
export function ecartsAvecLeVerrou(mentions: LicenceCoquille[], verrou: string): { manquantes: string[]; enTrop: string[] } {
  const attendues = new Set(paquetsDuVerrou(verrou).filter((p) => p.source !== null).map((p) => `${p.nom} ${p.version}`));
  const nommees = new Set(mentions.flatMap((l) => l.bibliotheques.map((b) => `${b.nom} ${b.version}`)));
  return { manquantes: [...attendues].filter((n) => !nommees.has(n)).sort(), enTrop: [...nommees].filter((n) => !attendues.has(n)).sort() };
}

const cle = (p: PaquetCargo) => `${p.name} ${p.version}`;
const ordre = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Une ligne de copyright d'un fichier de licence : « Copyright (c) 2020 … », pas le modèle à remplir d'un texte type. */
function ligneDeCopyright(ligne: string): string | null {
  const nette = ligne.replace(/^[\s/*#;-]+/, "").replace(/\s*\*\/\s*$/, "").trim();
  // « Copyright » avec sa majuscule, suivi de (c), d'une année ou d'un nom : pas « copyright notice and this… », ni
  // « COPYRIGHT HOLDERS BE LIABLE », qui sont des phrases de la licence.
  if (!/^Copyright\s*(?:\([cC]\)|©|\d{4}|[A-Z][a-z])|^(?:\([cC]\)|©)\s*\d{4}/.test(nette)) return null;
  if (/<year>|<owner>|<name of author>|<copyright holders>|\[yyyy\]|\{yyyy\}|\[year\]|\[fullname\]|\[name of copyright owner\]/i.test(nette)) return null;
  return nette;
}

const sansCopyright = (texte: string) => texte.replace(/\r\n/g, "\n").split("\n").filter((l) => ligneDeCopyright(l) === null).join("\n").trim();
const estFichierDeLicence = (chemin: string | null) => chemin !== null && /^(licen[sc]e|copying|unlicense)/i.test(basename(chemin));

/** La licence retenue pour une bibliothèque que cargo-about n'a pas jugée : la première admise qu'elle déclare. */
function licenceDeclaree(p: PaquetCargo, admises: string[]): string {
  if (!p.license) throw new Error(`${cle(p)} ne déclare pas de licence : à relire avant de l'ajouter.`);
  if (/\bAND\b|\bWITH\b|[()]/.test(p.license)) throw new Error(`${cle(p)} : ce script ne sait pas lire « ${p.license} » sans cargo-about.`);
  const proposees = p.license.split(/\s+OR\s+|\s*\/\s*/).map((l) => l.trim());
  const retenue = admises.find((l) => proposees.includes(l));
  if (!retenue) throw new Error(`${cle(p)} : aucune licence admise dans « ${p.license} ». À relire avant de l'ajouter à about.toml.`);
  return retenue;
}

/**
 * Range le résultat de cargo-about par licence. `paquets` est la liste de cargo metadata : tout Cargo.lock.
 * Échoue pour une licence qui n'est pas admise, plutôt que de la laisser passer.
 */
export function assembler(sortie: SortieCargoAbout, paquets: PaquetCargo[], admises: string[]): LicenceCoquille[] {
  interface Groupe { nom: string; textes: { texte: string; chemin: string | null; noms: string[] }[]; bibliotheques: Map<string, BibliothequeCoquille> }
  const groupes = new Map<string, Groupe>();
  const jugees = new Set<string>();
  for (const l of sortie.licenses) {
    const externes = l.used_by.map((u) => u.crate).filter((p) => p.source !== null);
    if (!admises.includes(l.id)) throw new Error(`Licence inconnue : ${l.id} (${l.used_by.map((u) => cle(u.crate)).join(", ")}). À relire avant de l'ajouter à about.toml.`);
    if (externes.length === 0) continue;
    let groupe = groupes.get(l.id);
    if (!groupe) groupes.set(l.id, (groupe = { nom: l.name, textes: [], bibliotheques: new Map() }));
    groupe.textes.push({ texte: l.text, chemin: l.source_path, noms: externes.map(cle) });
    const lignes = l.text.split("\n").map(ligneDeCopyright).filter((c): c is string => c !== null);
    for (const p of externes) {
      jugees.add(cle(p));
      let b = groupe.bibliotheques.get(cle(p));
      if (!b) groupe.bibliotheques.set(cle(p), (b = { nom: p.name, version: p.version, licence: p.license ?? l.id, auteurs: [] }));
      for (const c of lignes) if (!b.auteurs.includes(c)) b.auteurs.push(c);
    }
  }
  // Les bibliothèques de Cargo.lock que cargo-about n'a pas jugées : aucune plateforme ne les compile.
  for (const p of paquets.filter((p) => p.source !== null && !jugees.has(cle(p)))) {
    const id = licenceDeclaree(p, admises);
    const groupe = groupes.get(id);
    if (!groupe) throw new Error(`${cle(p)} : pas de texte pour la licence ${id}, qu'aucune bibliothèque jugée par cargo-about ne porte.`);
    groupe.bibliotheques.set(cle(p), { nom: p.name, version: p.version, licence: p.license!, auteurs: [] });
  }
  const auteursDeclares = new Map(paquets.map((p) => [cle(p), p.authors.map((a) => a.replace(/\s*<[^>]*>/g, "").trim()).filter(Boolean)]));
  return [...groupes].map(([id, g]) => {
    // Le texte : celui d'un fichier de licence de préférence (plutôt qu'un texte type ou l'en-tête d'un fichier de
    // code), dans sa forme la plus répandue, sans les lignes de copyright, données avec chaque bibliothèque.
    const rang = (chemin: string | null) => (estFichierDeLicence(chemin) ? 0 : chemin === null ? 1 : 2);
    const meilleur = Math.min(...g.textes.map((t) => rang(t.chemin)));
    const formes = new Map<string, { n: number; premier: string; texte: string }>();
    for (const t of g.textes.filter((t) => rang(t.chemin) === meilleur)) {
      const texte = sansCopyright(t.texte), forme = texte.replace(/\s+/g, " ").toLowerCase(), premier = [...t.noms].sort(ordre)[0]!;
      const f = formes.get(forme);
      if (!f) formes.set(forme, { n: t.noms.length, premier, texte });
      else { f.n += t.noms.length; if (ordre(premier, f.premier) < 0) { f.premier = premier; f.texte = texte; } }
    }
    const texte = [...formes.values()].sort((a, b) => b.n - a.n || ordre(a.premier, b.premier))[0]!.texte;
    const bibliotheques = [...g.bibliotheques.entries()].sort(([a], [b]) => ordre(a, b)).map(([nom, b]) => ({ ...b, auteurs: b.auteurs.length ? b.auteurs : (auteursDeclares.get(nom) ?? []) }));
    return { id, nom: g.nom, texte, bibliotheques };
  }).sort((a, b) => b.bibliotheques.length - a.bibliotheques.length || ordre(a.id, b.id));
}

function cargo(...arguments_: string[]): string {
  return execFileSync("cargo", arguments_, { encoding: "utf8", maxBuffer: 1 << 30, stdio: ["ignore", "pipe", "inherit"] });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let version = "";
  try { version = cargo("about", "--version").trim(); } catch { /* dit plus bas */ }
  if (version !== `cargo-about ${CARGO_ABOUT}`) {
    console.error(`Il faut cargo-about ${CARGO_ABOUT}${version ? ` (trouvé : ${version})` : ""} : cargo install --locked cargo-about@${CARGO_ABOUT} --features cli`);
    process.exit(1);
  }
  // --fail : une licence illisible ou refusée arrête tout (cargo-about sort en erreur, et ce script avec lui).
  const sortie = JSON.parse(cargo("about", "generate", "--locked", "--fail", "--format", "json", "--manifest-path", MANIFESTE, "--config", LICENCES_ADMISES)) as SortieCargoAbout;
  const paquets = (JSON.parse(cargo("metadata", "--locked", "--format-version", "1", "--manifest-path", MANIFESTE)) as { packages: PaquetCargo[] }).packages;
  const mentions = assembler(sortie, paquets, licencesAdmises(readFileSync(LICENCES_ADMISES, "utf8")));
  writeFileSync(FICHIER_MENTIONS, `${JSON.stringify(mentions, null, 1)}\n`);
  console.log(`Écrit : ${FICHIER_MENTIONS} (${new Set(mentions.flatMap((l) => l.bibliotheques.map((b) => `${b.nom} ${b.version}`))).size} bibliothèques, ${mentions.length} licences)`);
}
