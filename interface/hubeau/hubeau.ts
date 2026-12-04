// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'eau de votre commune, par Hub'eau (étape 7) : le service public de données sur l'eau potable donne les résultats
// du contrôle sanitaire, réseau par réseau. Une commune peut avoir plusieurs réseaux : on les liste, avec l'année de
// leur dernière analyse, et l'utilisateur choisit le sien (décidé le 3 décembre 2026). Puis on lit les prélèvements des
// deux dernières années (comme le prototype) : l'eau reprend, pour chaque ion, son dernier résultat ou leur moyenne.
//
// Seul le nom de la commune part, puis le code du réseau choisi. La requête passe par la passerelle Rust
// (src-tauri/src/hubeau.rs), qui ne joint que cette API ; ici, on lit ses réponses.

import type { Ion, Ions } from "../recettes/eau.ts";
import type { EauDepart, PrelevementEau } from "../recettes/reference.ts";

/** Une demande à Hub'eau : un service, des paramètres ; rend le texte JSON de la réponse. */
export type DemandeHubeau = (service: "communes_udi" | "resultats_dis", parametres: [string, string][]) => Promise<string>;

export interface Reseau { codeCommune: string; commune: string; codeReseau: string; nom: string; quartier: string; annee: number }

/** Les codes SANDRE des paramètres : les six ions, et le titre alcalimétrique complet (TAC, en °f). */
export const PARAMETRES: Record<Ion, string> = { ca: "1374", mg: "1372", na: "1375", so4: "1338", cl: "1337", hco3: "1327" };
export const TAC = "1347";

const lire = (texte: string): Record<string, unknown>[] => {
  try {
    const o = JSON.parse(texte) as { data?: unknown };
    return Array.isArray(o.data) ? (o.data as Record<string, unknown>[]) : [];
  } catch {
    throw new Error("Hub’eau a répondu quelque chose d’illisible.");
  }
};
const chaine = (x: unknown) => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "");

/** Les réseaux d'une commune, du plus récemment analysé au plus ancien ; un réseau n'apparaît qu'une fois. */
export async function chercherReseaux(demander: DemandeHubeau, commune: string): Promise<Reseau[]> {
  const nom = commune.trim();
  if (!nom) return [];
  const lignes = lire(await demander("communes_udi", [["nom_commune", nom], ["size", "500"], ["fields", "code_commune,nom_commune,nom_quartier,code_reseau,nom_reseau,annee"]]));
  const parReseau = new Map<string, Reseau>();
  for (const l of lignes) {
    const r: Reseau = {
      codeCommune: chaine(l.code_commune), commune: chaine(l.nom_commune), codeReseau: chaine(l.code_reseau),
      nom: chaine(l.nom_reseau), quartier: chaine(l.nom_quartier), annee: Number(l.annee) || 0,
    };
    if (!r.codeReseau) continue;
    const cle = `${r.codeCommune}|${r.codeReseau}`;
    const deja = parReseau.get(cle);
    if (!deja || r.annee > deja.annee) parReseau.set(cle, r);
  }
  return [...parReseau.values()].sort((a, b) => b.annee - a.annee || a.commune.localeCompare(b.commune, "fr") || a.nom.localeCompare(b.nom, "fr"));
}

export interface Prelevement { eau: EauDepart; date: string; manquants: Ion[] }

const NOMS: Record<Ion, string> = { ca: "calcium", mg: "magnésium", na: "sodium", so4: "sulfates", cl: "chlorures", hco3: "bicarbonates" };
export const nomsDesIons = (ions: Ion[]) => ions.map((i) => NOMS[i]).join(", ");

/** « 2026-10-14T08:30:00Z » → « 14 octobre 2026 ». */
export function dateEnFrancais(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const mois = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  return `${Number(m[3])}${m[3] === "01" ? "er" : ""} ${mois.at(Number(m[2]) - 1) ?? ""} ${m[1]}`;
}

/** Les ions, du plus ancien au plus récent ; le TAC du même jour donne les bicarbonates (1 °f = 12,2 mg/L). */
export function regrouperParDate(lignes: Record<string, unknown>[]): PrelevementEau[] {
  const parDate = new Map<string, { ions: Partial<Ions>; tac?: number }>();
  for (const l of lignes) {
    const code = chaine(l.code_parametre), valeur = Number(l.resultat_numerique), date = chaine(l.date_prelevement).slice(0, 10);
    if (!Number.isFinite(valeur) || valeur < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const jour = parDate.get(date) ?? { ions: {} };
    const ion = (Object.entries(PARAMETRES) as [Ion, string][]).find(([, c]) => c === code)?.[0];
    if (ion && jour.ions[ion] === undefined) jour.ions[ion] = Math.round(valeur * 10) / 10;
    if (code === TAC && jour.tac === undefined) jour.tac = valeur;
    parDate.set(date, jour);
  }
  return [...parDate.entries()]
    .map(([date, j]) => ({ date, ions: j.ions.hco3 === undefined && j.tac !== undefined ? { ...j.ions, hco3: Math.round(j.tac * 12.2 * 10) / 10 } : j.ions }))
    .filter((p) => Object.keys(p.ions).length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Les deux dernières années de prélèvements, comptées depuis le plus récent. */
export function deuxDernieresAnnees(prelevements: PrelevementEau[]): PrelevementEau[] {
  const dernier = prelevements.at(-1)?.date;
  if (!dernier) return [];
  const limite = `${Number(dernier.slice(0, 4)) - 2}${dernier.slice(4)}`;
  return prelevements.filter((p) => p.date > limite);
}

/** Ce qu'un ion a donné au fil des prélèvements : ses valeurs dans l'ordre, et leur minimum, maximum et moyenne. */
export interface SuiviIon { valeurs: number[]; min: number; max: number; moyenne: number }
export function suiviDe(historique: PrelevementEau[], ion: Ion): SuiviIon | null {
  const valeurs = historique.flatMap((p) => (p.ions[ion] === undefined ? [] : [p.ions[ion]!]));
  if (!valeurs.length) return null;
  const somme = valeurs.reduce((a, b) => a + b, 0);
  return { valeurs, min: Math.min(...valeurs), max: Math.max(...valeurs), moyenne: Math.round((somme / valeurs.length) * 10) / 10 };
}

/**
 * L'eau tirée de l'historique d'un réseau : pour chaque ion, son dernier résultat, ou la moyenne de ses résultats.
 * Un ion jamais analysé reste à 0 et se signale, à compléter à la main ; sans calcium, l'historique ne sert à rien.
 */
export function eauDuHistorique(historique: PrelevementEau[], reseau: Reseau, base: "dernier" | "moyenne"): Prelevement {
  if (!historique.length) throw new Error("Hub’eau n’a aucune analyse des minéraux pour ce réseau. Saisissez votre eau à la main.");
  const ions = {} as Ions;
  const manquants: Ion[] = [];
  let date = "";
  for (const ion of Object.keys(PARAMETRES) as Ion[]) {
    const suivi = suiviDe(historique, ion);
    if (!suivi) { manquants.push(ion); ions[ion] = 0; continue; }
    if (base === "moyenne") { ions[ion] = suivi.moyenne; continue; }
    const p = [...historique].reverse().find((x) => x.ions[ion] !== undefined)!;
    ions[ion] = p.ions[ion]!;
    if (p.date > date) date = p.date;
  }
  if (manquants.includes("ca")) throw new Error("Hub’eau n’a pas d’analyse du calcium pour ce réseau. Saisissez votre eau à la main.");
  const premier = dateEnFrancais(historique[0]!.date), dernier = dateEnFrancais(historique.at(-1)!.date);
  const quand = base === "moyenne"
    ? `moyenne de ${historique.length} prélèvement${historique.length > 1 ? "s" : ""}, du ${premier} au ${dernier}`
    : `prélèvement du ${dateEnFrancais(date)}`;
  return {
    eau: { nom: `Robinet · ${reseau.commune} (${reseau.codeCommune})`, source: `Hub’eau, données du ministère chargé de la Santé : ${quand}, réseau « ${reseau.nom} »`, ions, historique, base },
    date: base === "moyenne" ? dernier : dateEnFrancais(date),
    manquants,
  };
}

/**
 * Les prélèvements des deux dernières années d'un réseau, du plus ancien au plus récent.
 *
 * Les conditions d'utilisation de Hub'eau demandent de limiter les volumes, par période notamment (vérifié le
 * 4 décembre 2026) : on ne demande que ce qui date de trois ans au plus avant la dernière année connue du réseau. Les
 * deux ans se comptent depuis le prélèvement le plus récent ; s'il est plus ancien que prévu (un petit réseau, analysé
 * de loin en loin), on redemande sans la période, pour ne rien perdre de ce que l'appli montrait. De même si Hub'eau
 * refuse la demande bornée : la période est une économie, pas une condition.
 */
export async function historiqueDuReseau(demander: DemandeHubeau, reseau: Reseau): Promise<PrelevementEau[]> {
  const codes = [...Object.values(PARAMETRES), TAC].join(",");
  // Les plus récents d'abord : si la réponse est coupée, c'est le plus ancien qui manque.
  const demande = async (depuis: string | null) => regrouperParDate(lire(await demander("resultats_dis", [
    ["code_reseau", reseau.codeReseau], ["code_parametre", codes], ...(depuis ? [["date_min_prelevement", depuis] as [string, string]] : []),
    ["size", "1000"], ["sort", "desc"], ["fields", "code_parametre,resultat_numerique,libelle_unite,date_prelevement"],
  ])));
  const depuis = reseau.annee > 0 ? `${reseau.annee - 3}-01-01` : null;
  if (!depuis) return deuxDernieresAnnees(await demande(null));
  const bornes = await demande(depuis).catch(() => null);
  const dernier = bornes?.at(-1)?.date;
  return deuxDernieresAnnees(bornes && dernier && dernier >= `${reseau.annee - 1}-01-01` ? bornes : await demande(null));
}

/** Le dernier état connu de l'eau d'un réseau : pour chaque ion, son résultat le plus récent. */
export async function dernierPrelevement(demander: DemandeHubeau, reseau: Reseau): Promise<Prelevement> {
  return eauDuHistorique(await historiqueDuReseau(demander, reseau), reseau, "dernier");
}

/** Repasse une eau Hub'eau gardée du dernier résultat à la moyenne, ou l'inverse ; null si elle n'a pas d'historique. */
export function changerBase(eau: EauDepart, base: "dernier" | "moyenne"): EauDepart | null {
  if (!eau.historique?.length) return null;
  const m = /réseau « (.*) »$/.exec(eau.source), c = /^Robinet · (.*) \((\w+)\)$/.exec(eau.nom);
  const reseau: Reseau = { codeCommune: c?.[2] ?? "", commune: c?.[1] ?? eau.nom, codeReseau: "", nom: m?.[1] ?? "", quartier: "", annee: 0 };
  try {
    const p = eauDuHistorique(eau.historique, reseau, base);
    return { ...p.eau, nom: eau.nom };
  } catch {
    return null;
  }
}

/** Hub'eau par la passerelle de l'appli ; dans un navigateur, par le relais local. */
export const demanderParLaPasserelle = (invoke: (commande: string, args: Record<string, unknown>) => Promise<unknown>): DemandeHubeau =>
  async (service, parametres) => String(await invoke("hubeau_demander", { service, parametres }));

/**
 * La petite courbe d'un ion (prototype) : ses prélèvements de gauche à droite, et la valeur utilisée en pointillé.
 * Rend les points de la ligne et la hauteur du pointillé, dans un cadre de `largeur` × `hauteur`.
 */
export function courbeDe(valeurs: number[], utilisee: number, largeur = 120, hauteur = 32): { points: string; repere: number } {
  const min = Math.min(...valeurs, utilisee), max = Math.max(...valeurs, utilisee);
  const marge = 3, etendue = max - min || 1;
  const y = (v: number) => Math.round((hauteur - marge - ((v - min) / etendue) * (hauteur - 2 * marge)) * 10) / 10;
  const x = (i: number) => (valeurs.length > 1 ? Math.round((marge + (i * (largeur - 2 * marge)) / (valeurs.length - 1)) * 10) / 10 : largeur / 2);
  return { points: valeurs.map((v, i) => `${x(i)},${y(v)}`).join(" "), repere: y(utilisee) };
}

/** « 2026-10-14 » → « 14/10/2026 », pour le tableau des prélèvements. */
export const dateCourte = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
