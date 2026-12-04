// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Fabrique le catalogue complet (interface/recettes/catalogue-brewtarget.json) à partir des données de Brewtarget
// (GPL v3, https://github.com/Brewtarget/brewtarget, dossier data/), décidé le 2 décembre 2026 :
//   - DefaultContent001-OriginalDefaultData.xml : la base d'origine de Brewtarget (BeerXML) ;
//   - DefaultContent003-Ingredients-Hops-Yeasts.json et DefaultContent004-MoreYeasts.json : houblons et levures ;
//   - DefaultContent005-Fermentables-Recipes.beer : fermentables (dont ceux de la malterie The Swaen et ceux de
//     beer-analytics.com, sous CC BY-SA 4.0, que Brewtarget cite).
// Les noms commerciaux restent tels quels ; seuls les chiffres utiles à Densitron sont gardés, sans les descriptions
// (décidé le 3 décembre 2026). Le fichier produit est relu par catalogue.ts.
//
// Ticket n° 7 (décidé le 4 décembre 2026) : le fabricant écrit au début du nom (« Briess DME - … ») va dans la case
// du fabricant, sans que le nom change ; chaque pays s'écrit d'une seule façon, en français, et un pays inconnu reste
// tel quel et se signale. Aucune marque « générique » n'est écrite : un malt générique est un grain sans fabricant.
//
//   node outils/generer-catalogue.ts <dossier de Brewtarget>

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lireXml, type Noeud } from "../interface/recettes/beerxml.ts";

type Valeur = { unit: string; value: number } | undefined;
const json = (chemin: string): Record<string, unknown> => {
  const texte = readFileSync(chemin, "utf8").split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");
  return JSON.parse(texte) as Record<string, unknown>;
};
const cle = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const propre = (t: unknown) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : "");
const lisible = (t: string) => !!t && !t.includes("�");
const r1 = (v: number) => Math.round(v * 10) / 10;
const ebcDe = (c: Valeur): number => {
  if (!c) return 0;
  const u = c.unit.toLowerCase();
  const srm = u.startsWith("lovi") ? Math.max(0, c.value * 1.3546 - 0.76) : u === "srm" ? c.value : c.value / 1.97;
  return r1(srm * 1.97);
};
const celsius = (t: Valeur): number | null => (!t ? null : t.unit.toUpperCase() === "F" ? r1(((t.value - 32) * 5) / 9) : r1(t.value));

// [nom, type, groupe, EBC, rendement %, taux max %, à empâter (1/0), producteur, origine]
export type Fermentescible = [string, string, string | null, number, number, number, 0 | 1, string, string];
// [nom, acides alpha %, origine]
export type Houblon = [string, number, string];
// [nom, type, forme, producteur, référence, atténuation %, t min °C, t max °C, tolérance à l'alcool %]
export type Levure = [string, string, string, string, string, number, number | null, number | null, number | null];


/** Les fabricants qu'on sait lire au début d'un nom, suivis de « - » (ou de « DME - », « LME - ») : [début du nom, fabricant]. */
export const FABRICANTS: readonly [string, string][] = [
  ["Briess", "Briess"], ["Coopers", "Coopers"], ["Muntons", "Muntons"], ["Rahr", "Rahr"], ["Simpsons", "Simpsons"],
  ["Weyermann", "Weyermann"], ["Gladfield", "Gladfield Malt"], ["The Swaen", "The Swaen"],
];
/** Le fabricant écrit au début du nom, ou "" : un début de nom qui n'est pas un fabricant connu ne donne rien. */
export function fabricantDuNom(nom: string): string {
  const debut = /^(.+?)(?: [DL]ME)? - /.exec(nom)?.[1];
  return FABRICANTS.find(([d]) => d === debut)?.[1] ?? "";
}

/** Les pays, en français, sous chacune des écritures connues (sans majuscules, accents ni sigle entre parenthèses). */
const PAYS: Record<string, string> = {};
const ECRITURES: [string, ...string[]][] = [
  ["États-Unis", "us", "usa", "united states", "united states of america"],
  ["Royaume-Uni", "uk", "united kingdom", "england", "great britain", "scotland"],
  ["Allemagne", "germany"], ["Tchéquie", "czech republic", "czech replublic", "czechia"], ["France"],
  ["Nouvelle-Zélande", "new zealand"], ["Australie", "australia"], ["Belgique", "belgium"], ["Pays-Bas", "netherlands"],
  ["Slovénie", "slovenia"], ["Pologne", "poland"], ["Afrique du Sud", "south africa"], ["Japon", "japan"], ["Canada"],
  ["Chine", "china"], ["Ukraine"], ["Autriche", "austria"], ["Espagne", "spain"], ["Argentine", "argentina"],
];
for (const [fr, ...autres] of ECRITURES) for (const e of [fr, ...autres]) PAYS[cle(e)] = fr;
/**
 * Le pays en français, ou null s'il est inconnu. Le sigle entre parenthèses (« (USA) ») et la région après une
 * virgule (« New Zealand, Canterbury ») ne comptent pas.
 */
export function paysEnFrancais(origine: string): string | null {
  if (!origine) return "";
  return PAYS[cle(origine.replace(/\s*\([^)]*\)\s*$/, "").split(",")[0] ?? "")] ?? null;
}

export interface Catalogue {
  sortie: { source: string; fermentescibles: Fermentescible[]; houblons: Houblon[]; levures: Levure[] };
  /** Les pays que le script n'a pas reconnus, laissés tels quels, avec leur nombre d'ingrédients. */
  paysInconnus: Map<string, number>;
}

/** Le catalogue tiré du dossier de Brewtarget (qui contient data/). */
export function fabriquerCatalogue(dossier: string): Catalogue {
  const data = (f: string) => join(dossier, "data", f);
  const pays = (origine: string) => paysEnFrancais(origine) ?? origine;
  const producteur = (nom: string, ecrit: string) => ecrit || fabricantDuNom(nom);
  const fermentescibles = new Map<string, Fermentescible>();
  const houblons = new Map<string, Houblon>();
  const levures = new Map<string, Levure>();
  const ajouter = <T extends unknown[]>(m: Map<string, T>, k: string, v: T) => { if (lisible(String(v[0])) && !m.has(k)) m.set(k, v); };
  /** Une levure se reconnaît à sa référence chez son laboratoire, et à son nom chez son laboratoire. */
  const nomsDeLevures = new Set<string>();
  const ajouterLevure = (prod: string, ref: string, v: Levure) => {
    const parNom = cle(`${prod} ${v[0]}`);
    if (nomsDeLevures.has(parNom) || levures.has(cle(`${prod} ${ref || v[0]}`))) return;
    nomsDeLevures.add(parNom);
    ajouter(levures, cle(`${prod} ${ref || v[0]}`), v);
  };

  // 1. DefaultContent005 (dotBeer) : fermentables, d'abord (les plus récents).
  const d5 = (json(data("DefaultContent005-Fermentables-Recipes.beer")).DotBeer ?? {}) as { fermentables?: Record<string, unknown>[] };
  for (const f of d5.fermentables ?? []) {
    if (propre(f.folder_path) === "Canadian Homebrewers Association") continue; // ingrédients de recettes, en double
    const nom = propre(f.name);
    const type = propre(f.fermentable_type).toLowerCase() || "grain";
    const max = (f.max_in_batch as Valeur)?.value;
    ajouter(fermentescibles, cle(nom), [
      nom, type, propre(f.grain_group) || null, ebcDe(f.color as Valeur), r1((f.yield_fine_grind as Valeur)?.value ?? 75),
      max && max > 0 && max <= 100 ? r1(max) : 100, f.recommend_mash === false ? 0 : 1, producteur(nom, propre(f.producer)), pays(propre(f.origin)),
    ]);
  }

  // 2. DefaultContent003 et 004 : houblons et levures.
  for (const fichier of ["DefaultContent003-Ingredients-Hops-Yeasts.json", "DefaultContent004-MoreYeasts.json"]) {
    const b = (json(data(fichier)).beerjson ?? {}) as { hop_varieties?: Record<string, unknown>[]; cultures?: Record<string, unknown>[] };
    for (const h of b.hop_varieties ?? []) {
      const nom = propre(h.name);
      ajouter(houblons, cle(nom), [nom, r1((h.alpha_acid as Valeur)?.value ?? 0), pays(propre(h.origin))]);
    }
    for (const c of b.cultures ?? []) {
      const nom = propre(c.name), prod = propre(c.producer), ref = propre(c.product_id);
      const att = c.attenuation_range as { minimum?: Valeur; maximum?: Valeur } | undefined;
      const a = att?.minimum && att.maximum ? (att.minimum.value + att.maximum.value) / 2 : (att?.minimum ?? att?.maximum)?.value ?? (c.attenuation as Valeur)?.value ?? 75;
      const t = c.temperature_range as { minimum?: Valeur; maximum?: Valeur } | undefined;
      ajouterLevure(prod, ref, [
        nom, propre(c.type) || "ale", propre(c.form) || "liquid", prod, ref, r1(a), celsius(t?.minimum), celsius(t?.maximum), (c.alcohol_tolerance as Valeur)?.value ?? null,
      ]);
    }
  }

  // 3. DefaultContent001 (BeerXML) : la base d'origine, pour ce qui manque encore.
  // Ce fichier contient des caractères abîmés (U+FFFD) dans des notes : les noms qui en ont sont laissés de côté.
  const doc = lireXml(readFileSync(data("DefaultContent001-OriginalDefaultData.xml"), "utf8"));
  const tous = (n: Noeud, nom: string): Noeud[] => [...(n.nom === nom ? [n] : []), ...n.enfants.flatMap((e) => tous(e, nom))];
  const t = (n: Noeud, nom: string) => propre(n.enfants.find((e) => e.nom === nom)?.texte);
  const num = (n: Noeud, nom: string) => { const v = Number(t(n, nom)); return Number.isFinite(v) ? v : null; };
  for (const f of tous(doc, "FERMENTABLE")) {
    const nom = t(f, "NAME");
    const type = ({ GRAIN: "grain", SUGAR: "sugar", EXTRACT: "extract", "DRY EXTRACT": "dry extract", ADJUNCT: "other" } as Record<string, string>)[t(f, "TYPE").toUpperCase()] ?? "other";
    const max = num(f, "MAX_IN_BATCH");
    ajouter(fermentescibles, cle(nom), [
      nom, type, null, ebcDe({ unit: type === "grain" ? "lovi" : "srm", value: num(f, "COLOR") ?? 0 }), r1(num(f, "YIELD") ?? 75),
      max && max > 0 && max <= 100 ? max : 100, t(f, "RECOMMEND_MASH").toUpperCase() === "FALSE" ? 0 : 1, producteur(nom, t(f, "SUPPLIER") || t(f, "PRODUCER")), pays(t(f, "ORIGIN")),
    ]);
  }
  for (const h of tous(doc, "HOP")) {
    const nom = t(h, "NAME");
    ajouter(houblons, cle(nom), [nom, r1(num(h, "ALPHA") ?? 0), pays(t(h, "ORIGIN"))]);
  }
  for (const y of tous(doc, "YEAST")) {
    const nom = t(y, "NAME"), prod = t(y, "LABORATORY"), ref = t(y, "PRODUCT_ID");
    ajouterLevure(prod, ref, [
      nom, t(y, "TYPE").toLowerCase() || "ale", t(y, "FORM").toLowerCase() || "liquid", prod, ref, r1(num(y, "ATTENUATION") ?? 75), num(y, "MIN_TEMPERATURE"), num(y, "MAX_TEMPERATURE"), null,
    ]);
  }

  const tri = <T extends unknown[]>(m: Map<string, T>) => [...m.values()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), "fr"));
  const sortie = {
    source: "Brewtarget (GPL v3), https://github.com/Brewtarget/brewtarget, dossier data/ ; voir outils/generer-catalogue.ts",
    fermentescibles: tri(fermentescibles),
    houblons: tri(houblons).filter((h) => h[1] > 0),
    levures: tri(levures),
  };
  const paysInconnus = new Map<string, number>();
  for (const o of [...sortie.fermentescibles.map((f) => f[8]), ...sortie.houblons.map((h) => h[2])]) {
    if (paysEnFrancais(o) === null) paysInconnus.set(o, (paysInconnus.get(o) ?? 0) + 1);
  }
  return { sortie, paysInconnus };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dossier = process.argv[2];
  if (!dossier) {
    console.error("Indiquez le dossier de Brewtarget : node outils/generer-catalogue.ts <dossier>");
    process.exit(1);
  }
  const { sortie, paysInconnus } = fabriquerCatalogue(dossier);
  const cible = new URL("../interface/recettes/catalogue-brewtarget.json", import.meta.url);
  writeFileSync(cible, `${JSON.stringify(sortie)}\n`);
  console.log(`Catalogue : ${sortie.fermentescibles.length} fermentescibles, ${sortie.houblons.length} houblons, ${sortie.levures.length} levures.`);
  for (const [o, n] of paysInconnus) console.warn(`Pays inconnu, laissé tel quel : « ${o} » (${n} ingrédient${n > 1 ? "s" : ""}).`);
}
