// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Choisir le dossier de Densitron sur le Nextcloud en naviguant dans ses dossiers, et en changer (retours de test du
// 3 décembre 2026) :
// - on le choisit dès la connexion, avant la première synchronisation ; un dossier qui contient déjà des fichiers
//   Densitron (un autre appareil) est le cas normal : l'appareil les reprend ;
// - en changer plus tard déplace tout (recettes/, materiel/, reglages-densitron.json) par MOVE, sans rien recréer ni
//   écraser. Si la destination contient déjà des fichiers Densitron, rien ne bouge et on le dit. Une panne au milieu
//   remet en place ce qui avait été déplacé.
// Tout passe par la passerelle (PROPFIND, MKCOL, MOVE, déjà permis), sous le dossier WebDAV du compte.

import { DOSSIER_MATERIEL } from "./documents.ts";
import { CORPS_PROPFIND, lireEntrees } from "./propfind.ts";
import { ErreurNextcloud, type Transport } from "./transport.ts";
import { NOM_DU_FICHIER_REGLAGES } from "../recettes/reglages.ts";

/** Ce que Densitron range dans son dossier : les recettes, le matériel, les réglages. */
export const ENTREES_DENSITRON = ["recettes", DOSSIER_MATERIEL.replace(/\/$/, ""), NOM_DU_FICHIER_REGLAGES] as const;

const net = (d: string) => d.trim().replace(/^\/+|\/+$/g, "").replace(/\/{2,}/g, "/");
const dans = (dossier: string, nom: string) => (net(dossier) ? `${net(dossier)}/${nom}` : nom);
/** Le dossier parent ; "" pour la racine. */
export const parentDe = (dossier: string): string => (net(dossier).includes("/") ? net(dossier).slice(0, net(dossier).lastIndexOf("/")) : "");

/**
 * Un chemin de dossier en morceaux, pour que l'écran puisse le couper après chaque « / » : « Brassage/40 Production »
 * donne ["Brassage/", "40 Production"]. Recollés, les morceaux redonnent le chemin.
 */
export function morceauxDuChemin(chemin: string): string[] {
  return chemin.split(/(?<=\/)/).filter(Boolean);
}

export interface ContenuDossier {
  /** Les sous-dossiers, dans l'ordre alphabétique français. */
  sousDossiers: string[];
  /** Ce qui s'y trouve déjà de Densitron. */
  densitron: string[];
}

/** Le contenu d'un dossier du Nextcloud (profondeur 1) : ses sous-dossiers, et ce qu'il contient de Densitron. */
export async function listerDossier(t: Transport, dossier: string): Promise<ContenuDossier> {
  const r = await t.requete({ methode: "PROPFIND", chemin: net(dossier) ? `${net(dossier)}/` : "", enTetes: [["Depth", "1"], ["Content-Type", "application/xml; charset=utf-8"]], corps: CORPS_PROPFIND });
  if (r.statut === 404) throw new ErreurNextcloud("serveur", `Le dossier « ${net(dossier) || "racine"} » n’existe pas sur le Nextcloud.`);
  if (r.statut === 401) throw new ErreurNextcloud("refuse", "Le Nextcloud refuse ce compte ou ce mot de passe d’application.");
  if (r.statut !== 207) throw new ErreurNextcloud("serveur", `Le Nextcloud a répondu ${r.statut} en lisant le dossier.`);
  const entrees = lireEntrees(r.corps);
  // Le dossier demandé est l'entrée au chemin le plus court : on ne garde que ce qu'il contient.
  const court = Math.min(...entrees.map((e) => e.chemin.length));
  const dedans = entrees.filter((e) => e.chemin.length > court);
  return {
    sousDossiers: dedans.filter((e) => e.dossier).map((e) => e.nom).sort((a, b) => a.localeCompare(b, "fr", { sensitivity: "base" })),
    densitron: ENTREES_DENSITRON.filter((n) => dedans.some((e) => e.nom === n)),
  };
}

/** Crée un dossier (son parent doit exister). Un nom vide, avec « / », ou déjà pris est refusé en français. */
export async function creerDossier(t: Transport, parent: string, nom: string): Promise<string> {
  const n = nom.trim();
  if (!n || n.includes("/") || n === "." || n === "..") throw new ErreurNextcloud("serveur", "Ce nom de dossier n’est pas possible.");
  const chemin = dans(parent, n);
  const r = await t.requete({ methode: "MKCOL", chemin: `${chemin}/` });
  if (r.statut === 201) return chemin;
  if (r.statut === 405) throw new ErreurNextcloud("serveur", `« ${n} » existe déjà ici.`);
  throw new ErreurNextcloud("serveur", `Le Nextcloud a répondu ${r.statut} en créant le dossier.`);
}

/** Crée le dossier et ses parents s'ils manquent (un dossier déjà là ne gêne pas). */
async function creerLeChemin(t: Transport, dossier: string): Promise<void> {
  const morceaux = net(dossier).split("/").filter(Boolean);
  for (let i = 1; i <= morceaux.length; i++) {
    const r = await t.requete({ methode: "MKCOL", chemin: `${morceaux.slice(0, i).join("/")}/` });
    if (r.statut !== 201 && r.statut !== 405) throw new ErreurNextcloud("serveur", `Le Nextcloud a répondu ${r.statut} en créant « ${morceaux.slice(0, i).join("/")} ».`);
  }
}

/**
 * Déplace les fichiers de Densitron d'un dossier à un autre, sans rien écraser. Refuse si la destination est la même,
 * est à l'intérieur de l'ancien dossier de Densitron, ou contient déjà des fichiers Densitron. Si un déplacement
 * échoue, ceux déjà faits sont remis en place avant de rendre l'erreur.
 */
export async function deplacerDensitron(t: Transport, de: string, vers: string): Promise<{ deplaces: string[] }> {
  const a = net(de), b = net(vers);
  if (a === b) throw new ErreurNextcloud("serveur", "C’est déjà le dossier de Densitron.");
  if (ENTREES_DENSITRON.some((n) => b === dans(a, n) || b.startsWith(`${dans(a, n)}/`))) {
    throw new ErreurNextcloud("serveur", "Ce dossier est à l’intérieur des fichiers de Densitron : choisissez-en un autre.");
  }
  const source = await listerDossier(t, a);
  let destination: ContenuDossier = { sousDossiers: [], densitron: [] };
  try {
    destination = await listerDossier(t, b);
  } catch (e) {
    if (!(e instanceof ErreurNextcloud && /n’existe pas/.test(e.message))) throw e;
  }
  if (destination.densitron.length) {
    throw new ErreurNextcloud("serveur", `« ${b || "racine"} » contient déjà des fichiers Densitron (${destination.densitron.join(", ")}) : rien n’a été déplacé. Choisissez un autre dossier, ou faites-le de la place dans Nextcloud.`);
  }
  await creerLeChemin(t, b);
  const deplaces: string[] = [];
  const bouger = (x: string, y: string) => t.requete({ methode: "MOVE", chemin: x, destination: y, enTetes: [["Overwrite", "F"]] });
  for (const n of source.densitron) {
    const dossier = n !== NOM_DU_FICHIER_REGLAGES;
    let r;
    try {
      r = await bouger(`${dans(a, n)}${dossier ? "/" : ""}`, `${dans(b, n)}${dossier ? "/" : ""}`);
    } catch (e) {
      await remettre(deplaces);
      throw e;
    }
    if (r.statut !== 201 && r.statut !== 204) {
      await remettre(deplaces);
      throw new ErreurNextcloud("serveur", `Le Nextcloud a refusé de déplacer « ${n} » (${r.statut}) : rien n’a changé.`);
    }
    deplaces.push(n);
  }
  return { deplaces };

  async function remettre(faits: string[]) {
    for (const n of [...faits].reverse()) {
      const dossier = n !== NOM_DU_FICHIER_REGLAGES;
      try { await bouger(`${dans(b, n)}${dossier ? "/" : ""}`, `${dans(a, n)}${dossier ? "/" : ""}`); } catch { /* on a essayé ; l'erreur d'origine est rendue */ }
    }
  }
}
