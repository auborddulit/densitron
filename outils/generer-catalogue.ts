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
// Ticket n° 8 (décidé les 4 et 5 décembre 2026) : les malts de BeerProto (MIT, https://github.com/beerproto/dataset,
// fermentables/malts.csv, branche master) s'ajoutent après ceux de Brewtarget, sans rien changer à ce qui est déjà là :
//   - un malt déjà présent (un grain du même fabricant au même nom une fois nettoyé, ou la table MEMES_MALTS) garde sa
//     ligne ;
//   - un nom qui revient chez une même malterie ne garde que sa première ligne ; un malt sans couleur n'entre pas ;
//   - un seul nom par fabricant (MALTERIES), écrit devant le nom du malt, sauf quand le nom commence déjà par le
//     fabricant ou par sa marque (MARQUES) ; les espaces en trop partent, les noms tronqués se corrigent (TRONQUES) ;
//   - le rendement est l'extrait sur sec ; à défaut, l'extrait en L°/kg rapporté au saccharose (384 L°/kg) ; à défaut,
//     ou au-dessus de 85 % (une erreur de la source), la valeur du milieu de sa famille, et la ligne le marque d'une
//     dixième case (« rendement estimé » dans le choix, jamais dans une recette). La famille est le groupe écrit par la
//     source, sinon celle que l'import devine (familleDevinee) ; la valeur du milieu se prend sur tous les grains du
//     catalogue dont le rendement est connu, ingrédients courants compris, rangés de la même façon ;
//   - sans taux maximal : 100 %. Un malt caramel ou torréfié peut s'infuser, comme le devine l'import.
//
//   node outils/generer-catalogue.ts <dossier de Brewtarget> <malts.csv de BeerProto>

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { lireXml, type Noeud } from "../interface/recettes/beerxml.ts";
import { FERMENTESCIBLES, NOMBRE_COURANTS, familleDevinee, type GroupeGrain } from "../interface/recettes/catalogue.ts";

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

// [nom, type, groupe, EBC, rendement %, taux max %, à empâter (1/0), producteur, origine], et 1 si le rendement est estimé
export type Fermentescible = [string, string, string | null, number, number, number, 0 | 1, string, string, 1?];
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
  ["Brésil", "brazil"], ["Irlande", "ireland"], ["Chili", "chile"], ["Danemark", "denmark"],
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
  /** Ce que sont devenus les malts de BeerProto. */
  beerproto: RapportBeerProto;
}

// ── Les malts de BeerProto (ticket n° 8) ─────────────────────────────────────────────────────────────────────────

const SOURCE_BRUTE = "Brewtarget (GPL v3), https://github.com/Brewtarget/brewtarget, dossier data/";
const SOURCE_BEERPROTO = "BeerProto (MIT), https://github.com/beerproto/dataset, fermentables/malts.csv";

/** Un seul nom par fabricant : celui que le catalogue emploie déjà. */
export const MALTERIES: Record<string, string> = { "Simpsons Malt": "Simpsons", "Rahr Malting Co": "Rahr", "Great Western": "Great Western Malting" };
/** Les marques qui ouvrent déjà le nom d'un malt : le fabricant ne s'écrit pas devant. */
export const MARQUES: Record<string, string[]> = {
  BestMalz: ["BEST"], "Castle Malting": ["Château"],
  "The Swaen": ["Swaen", "WhiteSwaen", "GreenSwaen", "GoldSwaen", "BlackSwaen", "PlatinumSwaen"],
};
/** Les noms tronqués de la source. */
export const TRONQUES: Record<string, string> = { "BEST Biscuit Mal": "BEST Biscuit Malt", "BEST Chit Malt i": "BEST Chit Malt" };
/**
 * Les malts présents des deux côtés que le nom nettoyé ne retrouve pas : [fabricant, nom chez BeerProto, nom au
 * catalogue]. Chaque cas se lit dans la demande de fusion du ticket n° 8.
 */
export const MEMES_MALTS: [string, string, string][] = [
  // The Swaen a renommé ses gammes : White pour le blé, Platinum pour les malts spéciaux ; W : wheat (blé).
  ["The Swaen", "BlackSwaen©Barley", "Black Swaen Barley unmalted"],
  ["The Swaen", "BlackSwaen©Black W", "Black Swaen Black Wheat malt"],
  ["The Swaen", "WhiteSwaen©Classic", "Swaen Wheat Classic malt"],
  ["The Swaen", "PlatinumSwaen©Oat", "Swaen Naked Oat malt"],
  ["The Swaen", "PlatinumSwaen©Rye", "Swaen Rye malt"],
  ["The Swaen", "PlatinumSwaen©Spelt", "Swaen Spelt malt"],
  // Les malts caramel et de base de Briess sont des deux-rangs.
  ["Briess", "Brewers Malt", "Briess - 2 Row Brewers Malt"],
  ["Briess", "Caramel Malt 30L", "Briess - 2 Row Caramel Malt 30L"],
  ["Briess", "Bonlander® Munich Malt 10L", "Briess - Bonlander Munich Malt"],
  ["Briess", "Aromatic Munich Malt 20L", "Briess - Aromatic Malt"],
  ["Gladfield Malt", "Roasted Barley", "Gladfield - Roast Barley"],
  ["Gladfield Malt", "Rye Malt", "Gladfield - Malted Rye"],
  ["Simpsons", "Finest Pale Ale Golden Promise®™", "Simpsons - Golden Promise"],
  ["Simpsons", "Finest Pale Ale Maris Otter", "Simpsons - Maris Otter"],
  ["Rahr", "Rahr Standard 2-Row", "Rahr - 2 Row Malt"],
  ["Rahr", "Rahr Standard 6-Row", "Rahr - 6 Row Malt"],
  // CARAFA® SPECIAL : sans enveloppe ; CARAPILS® se vend aussi sous le nom de Carafoam.
  ["Weyermann", "Weyermann® Melanoidin Malt", "Weyermann - Melanoiden Malt"],
  ["Weyermann", "Weyermann® Beech Smoked Barley Malt", "Weyermann - Smoked Malt"],
  ["Weyermann", "Weyermann® Pale Rye Malt", "Weyermann - Rye Malt"],
  ["Weyermann", "Weyermann® CARAFA® SPECIAL I", "Weyermann - Dehusked Carafa I"],
  ["Weyermann", "Weyermann® CARAFA® SPECIAL II", "Weyermann - Dehusked Carafa II"],
  ["Weyermann", "Weyermann® CARAFA® SPECIAL III", "Weyermann - Dehusked Carafa III"],
  ["Weyermann", "Weyermann® CARAPILS®", "Weyermann - Carafoam"],
  ["Weyermann", "Weyermann® CARAWHEAT® Caramel Wheat Malt", "Weyermann - Carawheat"],
];

/** L'extrait du saccharose, en L°/kg : la référence d'un rendement de 100 %. */
const SACCHAROSE = 384;
/** Au-dessus, un rendement converti est tenu pour une erreur de la source. */
const RENDEMENT_MAX = 85;

export interface MaltDeLaSource { nom: string; malterie: string }
export interface RapportBeerProto {
  lus: number;
  ajoutes: number;
  /** Extrait en L°/kg converti en rendement. */
  convertis: number;
  sansCouleur: MaltDeLaSource[];
  /** Un nom déjà vu chez la même malterie, dans la source. */
  doublons: MaltDeLaSource[];
  /** Déjà au catalogue : la ligne de Brewtarget reste. */
  dejaPresents: (MaltDeLaSource & { au: string })[];
  /** Rendement converti au-dessus de 85 %. */
  tropRiches: MaltDeLaSource[];
  /** Entrés avec le rendement de leur famille. */
  estimes: (MaltDeLaSource & { famille: string; rendement: number })[];
}
const rapportVide = (): RapportBeerProto => ({ lus: 0, ajoutes: 0, convertis: 0, sansCouleur: [], doublons: [], dejaPresents: [], tropRiches: [], estimes: [] });

/** Les lignes d'un fichier CSV, avec ses titres pour clés : champs entre guillemets, virgules et retours à la ligne compris. */
export function lireCsv(texte: string): Record<string, string>[] {
  const lignes: string[][] = [];
  let ligne: string[] = [], champ = "", entre = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i]!;
    if (entre) {
      if (c !== '"') champ += c;
      else if (texte[i + 1] === '"') { champ += '"'; i++; } else entre = false;
    } else if (c === '"') entre = true;
    else if (c === ",") { ligne.push(champ); champ = ""; }
    else if (c === "\n") { ligne.push(champ); lignes.push(ligne); ligne = []; champ = ""; }
    else if (c !== "\r") champ += c;
  }
  if (champ || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  const [titres = [], ...reste] = lignes;
  return reste.filter((l) => l.some(Boolean)).map((l) => Object.fromEntries(titres.map((t, i) => [t, l[i] ?? ""])));
}

/** Le nom sans espaces en trop (ni avant ®, ™, ©), et corrigé s'il est tronqué. */
function nomPropre(nom: string): string {
  const n = nom.replace(/\s+/g, " ").replace(/ ([®™©])/g, "$1").trim();
  return TRONQUES[n] ?? n;
}
/** Le mot qui désigne le fabricant : le premier, hors « The » (« Gladfield », « Swaen », « Viking »). */
const motPrincipal = (fabricant: string) => fabricant.split(" ").find((m) => cle(m) !== "the") ?? fabricant;
/** Vrai si le nom commence par ce mot, entier (« Rahr Pale », pas « Rahrish »). */
const commencePar = (nom: string, debut: string) => {
  const n = cle(nom), d = cle(debut);
  return n.startsWith(d) && !/[a-z0-9]/.test(n[d.length] ?? "");
};

/** Le nom d'un malt de BeerProto au catalogue : son fabricant devant, sauf si le nom commence par lui ou sa marque. */
export function nomDuMalt(nom: string, fabricant: string): string {
  const n = nomPropre(nom);
  const debuts = [fabricant, motPrincipal(fabricant), ...(MARQUES[fabricant] ?? [])];
  return debuts.some((d) => commencePar(n, d)) ? n : `${fabricant} - ${n}`;
}

/** Le nom réduit pour comparer deux sources : sans le fabricant en tête, ni ®, ™, ©, ni « malt », ni ponctuation, ni espaces. */
function comparable(nom: string, fabricant: string): string {
  let n = cle(nom).replace(/[®™©]/g, " ").trim();
  for (const d of [fabricant, motPrincipal(fabricant)]) if (commencePar(n, d)) { n = n.slice(cle(d).length); break; }
  return n.replace(/^\s*(?:[dl]me\s*)?-\s*/, "").replace(/\bmalts?\b/g, "").replace(/[^a-z0-9]/g, "");
}

/** Le rendement d'un extrait en L°/kg, rapporté au saccharose. */
export const rendementDeLExtrait = (litresDegres: number) => r1((100 * litresDegres) / SACCHAROSE);

/** La valeur du milieu (médiane), au dixième. */
export function valeurDuMilieu(valeurs: number[]): number {
  const v = [...valeurs].sort((a, b) => a - b), m = Math.floor(v.length / 2);
  return r1(v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2);
}

const GROUPES_SOURCE = new Set<GroupeGrain>(["base", "caramel", "flaked", "roasted", "specialty", "smoked", "adjunct"]);
const nombre = (t: string | undefined) => (t && Number.isFinite(Number(t)) ? Number(t) : null);
const famille = (groupe: string | null, nom: string, ebc: number) => (groupe as GroupeGrain | null) ?? familleDevinee(nom, "grain", ebc);

/** Ajoute à la table les malts de BeerProto qui manquent ; rien de ce qui y est déjà ne change. */
function ajouterBeerProto(fermentescibles: Map<string, Fermentescible>, texte: string, memes: readonly [string, string, string][]): RapportBeerProto {
  const rapport = rapportVide();
  const lignes = lireCsv(texte);
  rapport.lus = lignes.length;
  const existants = [...fermentescibles.values()];
  const vus = new Set<string>();
  const nouveaux: { ligne: Fermentescible; famille: string; estime: boolean; malt: MaltDeLaSource }[] = [];
  for (const l of lignes) {
    const malterie = MALTERIES[propre(l["Producer"])] ?? propre(l["Producer"]);
    const malt = { nom: nomPropre(l["Name"] ?? ""), malterie };
    const ebc = nombre(l["Color (EBC)"]);
    if (ebc === null) { rapport.sansCouleur.push(malt); continue; }
    const nom = nomDuMalt(malt.nom, malterie);
    if (vus.has(cle(nom))) { rapport.doublons.push(malt); continue; }
    vus.add(cle(nom));
    const meme = fermentescibles.get(cle(nom))
      ?? existants.find((f) => f[1] === "grain" && f[7] === malterie && comparable(f[0], malterie) === comparable(malt.nom, malterie))
      ?? (() => {
        const ecrit = memes.find(([m, n]) => m === malterie && n === malt.nom)?.[2];
        if (ecrit === undefined) return undefined;
        const f = fermentescibles.get(cle(ecrit));
        if (!f) throw new Error(`MEMES_MALTS : « ${ecrit} » n'est pas au catalogue.`);
        return f;
      })();
    if (meme) { rapport.dejaPresents.push({ ...malt, au: meme[0] }); continue; }

    const groupe = GROUPES_SOURCE.has(propre(l["Group"]) as GroupeGrain) ? propre(l["Group"]) : null;
    const fam = famille(groupe, nom, ebc) ?? "base";
    let rendement = nombre(l["Extract, F.G. dry (%)"]);
    const lkg = nombre(l["Extract (L/KG)"]);
    if (rendement === null && lkg !== null) {
      rendement = rendementDeLExtrait(lkg);
      if (rendement > RENDEMENT_MAX) { rapport.tropRiches.push(malt); rendement = null; } else rapport.convertis++;
    }
    const max = nombre(l["Max in Batch (%)"]);
    nouveaux.push({
      ligne: [nom, "grain", groupe, r1(ebc), rendement ?? 0, max && max > 0 && max <= 100 ? r1(max) : 100, fam === "caramel" || fam === "roasted" ? 0 : 1, malterie, paysEnFrancais(propre(l["Country"])) ?? propre(l["Country"])],
      famille: fam, estime: rendement === null, malt,
    });
  }

  // La valeur du milieu de chaque famille : tous les grains au rendement connu, ingrédients courants compris.
  const parFamille = new Map<string, number[]>();
  const compter = (fam: string | null, rendement: number) => { if (fam && rendement > 0) parFamille.set(fam, [...(parFamille.get(fam) ?? []), rendement]); };
  const courants = FERMENTESCIBLES.slice(0, NOMBRE_COURANTS.fermentescible).filter((f) => f.type === "grain");
  const nomsCourants = new Set(courants.map((f) => cle(f.name)));
  for (const f of courants) compter(f.grain_group ?? familleDevinee(f.name, f.type, f.color.value), f.yield.fine_grind.value);
  for (const f of existants) if (f[1] === "grain" && !nomsCourants.has(cle(f[0]))) compter(famille(f[2], f[0], f[3]), f[4]);
  for (const n of nouveaux) if (!n.estime) compter(n.famille, n.ligne[4]);

  for (const n of nouveaux) {
    if (n.estime) {
      const valeurs = parFamille.get(n.famille);
      if (!valeurs?.length) throw new Error(`Aucun grain de la famille « ${n.famille} » pour estimer le rendement de « ${n.ligne[0]} ».`);
      n.ligne[4] = valeurDuMilieu(valeurs);
      n.ligne[9] = 1;
      rapport.estimes.push({ ...n.malt, famille: n.famille, rendement: n.ligne[4] });
    }
    fermentescibles.set(cle(n.ligne[0]), n.ligne);
    rapport.ajoutes++;
  }
  return rapport;
}

/**
 * Le catalogue tiré du dossier de Brewtarget (qui contient data/), puis des malts de BeerProto quand leur fichier est
 * donné. `memes` : la table des malts présents des deux côtés que le nom ne retrouve pas (les essais passent la leur).
 */
export function fabriquerCatalogue(dossier: string, malts?: string, memes: readonly [string, string, string][] = MEMES_MALTS): Catalogue {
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

  // 4. Les malts de BeerProto, pour ce qui manque encore.
  const beerproto = malts ? ajouterBeerProto(fermentescibles, readFileSync(malts, "utf8"), memes) : rapportVide();

  const tri = <T extends unknown[]>(m: Map<string, T>) => [...m.values()].sort((a, b) => String(a[0]).localeCompare(String(b[0]), "fr"));
  const sortie = {
    source: `${SOURCE_BRUTE}${malts ? ` ; ${SOURCE_BEERPROTO}` : ""} ; voir outils/generer-catalogue.ts`,
    fermentescibles: tri(fermentescibles),
    houblons: tri(houblons).filter((h) => h[1] > 0),
    levures: tri(levures),
  };
  const paysInconnus = new Map<string, number>();
  for (const o of [...sortie.fermentescibles.map((f) => f[8]), ...sortie.houblons.map((h) => h[2])]) {
    if (paysEnFrancais(o) === null) paysInconnus.set(o, (paysInconnus.get(o) ?? 0) + 1);
  }
  return { sortie, paysInconnus, beerproto };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dossier, malts] = process.argv.slice(2);
  if (!dossier || !malts) {
    console.error("Indiquez le dossier de Brewtarget et le fichier malts.csv de BeerProto : node outils/generer-catalogue.ts <dossier> <malts.csv>");
    process.exit(1);
  }
  const { sortie, paysInconnus, beerproto: b } = fabriquerCatalogue(dossier, malts);
  const cible = new URL("../interface/recettes/catalogue-brewtarget.json", import.meta.url);
  writeFileSync(cible, `${JSON.stringify(sortie)}\n`);
  console.log(`Catalogue : ${sortie.fermentescibles.length} fermentescibles, ${sortie.houblons.length} houblons, ${sortie.levures.length} levures.`);
  for (const [o, n] of paysInconnus) console.warn(`Pays inconnu, laissé tel quel : « ${o} » (${n} ingrédient${n > 1 ? "s" : ""}).`);
  const liste = (x: MaltDeLaSource[]) => x.map((m) => `${m.nom} (${m.malterie})`).join(" ; ");
  console.log(`BeerProto : ${b.lus} malts lus, ${b.ajoutes} ajoutés (${b.convertis} au rendement converti, ${b.estimes.length} au rendement estimé).`);
  console.log(`  Sans couleur, écartés (${b.sansCouleur.length}) : ${liste(b.sansCouleur)}`);
  console.log(`  En double dans la source, écartés (${b.doublons.length}) : ${liste(b.doublons)}`);
  console.log(`  Au-dessus de ${RENDEMENT_MAX} %, estimés (${b.tropRiches.length}) : ${liste(b.tropRiches)}`);
  console.log(`  Déjà au catalogue (${b.dejaPresents.length}) :`);
  for (const m of b.dejaPresents) console.log(`    ${m.nom} (${m.malterie}) = ${m.au}`);
}
