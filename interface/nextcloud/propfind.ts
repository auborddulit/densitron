// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La lecture d'une réponse PROPFIND (« multistatus » WebDAV) : le nom, la nature (dossier ou fichier), l'ETag et la
// date de modification de chaque entrée d'un dossier. Lu par expressions régulières, sans analyseur XML : la réponse est simple, et l'interface
// comme les essais (Node) la lisent de la même façon. Le préfixe des balises (d:, D:, aucun) est indifférent.

import { etagNet } from "./transport.ts";

export interface EntreeDav {
  nom: string; dossier: boolean; etag: string | null;
  /** La date de modification sur le Nextcloud (`getlastmodified`), en millisecondes ; null si elle manque ou ne se lit pas. */
  modifie: number | null;
}

const balise = (nom: string) => new RegExp(`<(?:[\\w.-]+:)?${nom}\\b[^>]*>([\\s\\S]*?)</(?:[\\w.-]+:)?${nom}>`, "g");
const premiere = (texte: string, nom: string): string | null => balise(nom).exec(texte)?.[1] ?? null;
/** Une date HTTP (« Fri, 04 Dec 2026 12:00:00 GMT ») en millisecondes ; null si elle ne se lit pas. */
function dateHttp(texte: string | null): number | null {
  const t = texte?.trim();
  if (!t || !/^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(t)) return null;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? ms : null;
}
const entites = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");

/** Toutes les entrées d'une réponse, avec leur chemin décodé. */
export function lireEntrees(xml: string): (EntreeDav & { chemin: string })[] {
  const entrees: (EntreeDav & { chemin: string })[] = [];
  for (const [, reponse] of xml.matchAll(balise("response"))) {
    const href = premiere(reponse!, "href");
    if (!href) continue;
    let chemin: string;
    try {
      chemin = decodeURIComponent(entites(href.trim())).replace(/\/+$/, "");
    } catch {
      continue;
    }
    // Les propriétés trouvées sont dans le « propstat » au statut 200.
    const trouvees = [...reponse!.matchAll(balise("propstat"))].map((m) => m[1]!).find((p) => /\s200\s/.test(premiere(p, "status") ?? "")) ?? "";
    const typeRessource = premiere(trouvees, "resourcetype") ?? "";
    entrees.push({
      chemin,
      nom: chemin.slice(chemin.lastIndexOf("/") + 1),
      dossier: /<(?:[\w.-]+:)?collection\b/.test(typeRessource),
      etag: etagNet(entites(premiere(trouvees, "getetag") ?? "").trim() || null),
      modifie: dateHttp(premiere(trouvees, "getlastmodified")),
    });
  }
  return entrees;
}

/**
 * Les entrées d'un dossier, sans le dossier lui-même. `dossier` est le chemin demandé (« Brassage/recettes/essais/ ») :
 * l'entrée dont l'adresse finit par lui est le dossier, et elle est laissée de côté.
 */
export function lireDossier(xml: string, dossier: string): EntreeDav[] {
  const fin = `/${dossier.replace(/^\/+|\/+$/g, "")}`;
  return lireEntrees(xml).filter((x) => !x.chemin.endsWith(fin)).map(({ nom, dossier: d, etag, modifie }) => ({ nom, dossier: d, etag, modifie }));
}

/** Le corps d'une requête PROPFIND : l'ETag, la date de modification et la nature de chaque entrée, rien d'autre. */
export const CORPS_PROPFIND = `<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:getlastmodified/><d:resourcetype/></d:prop></d:propfind>`;
