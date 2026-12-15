// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le catalogue de l'éditeur : d'abord les ingrédients courants, repris du prototype (`docs/prototype.html`), aux noms
// français ; puis le catalogue complet de Brewtarget (étape 7) et les malts de BeerProto (ticket n° 8), aux noms
// commerciaux d'origine, fabriqué par outils/generer-catalogue.ts dans catalogue-brewtarget.json. Chaque entrée suit le type BeerJSON de l'ingrédient (FermentableType, HopVarietyBase,
// CultureInformation, MiscellaneousBase) : `max_in_batch`, `recommend_mash`, `temperature_range` et
// `alcohol_tolerance` sont des champs du format, pas des inventions de Densitron.
//
// Une recette ne garde de l'ingrédient que ce que BeerJSON met dans un ajout (nom, type, couleur, rendement, groupe…).
// Ce qui n'y entre pas (taux conseillé, plage de la levure) se retrouve par le nom, dans `trouverDansCatalogue`.

import { toLiters } from "#adapters";
import type { RecetteBeerJson } from "./beerjson.ts";
import brewtarget from "./catalogue-brewtarget.json" with { type: "json" };

export type TypeFermentescible = "grain" | "sugar" | "extract" | "dry extract" | "honey" | "fruit" | "juice" | "other";
export type GroupeGrain = "base" | "caramel" | "flaked" | "roasted" | "specialty" | "smoked" | "adjunct";
const pc = (value: number) => ({ unit: "%" as const, value });
const ebc = (value: number) => ({ unit: "EBC" as const, value });
const c = (value: number) => ({ unit: "C" as const, value });

/** Un fermentescible du catalogue (FermentableType de BeerJSON). */
export interface FermentescibleCatalogue {
  name: string;
  type: TypeFermentescible;
  grain_group?: GroupeGrain;
  color: { unit: "EBC"; value: number };
  yield: { fine_grind: { unit: "%"; value: number } };
  /** Taux d'incorporation maximal conseillé par le malteur. */
  max_in_batch: { unit: "%"; value: number };
  /** Faux : peut s'infuser au lieu de s'empâter. */
  recommend_mash: boolean;
  /**
   * Vrai quand la source ne donnait pas de rendement : c'est la valeur du milieu de sa famille (ticket n° 8). La mention
   * reste dans le catalogue, et le choix d'un ingrédient la dit ; rien ne s'en écrit dans une recette.
   */
  rendementEstime?: true;
}
const f = (name: string, type: TypeFermentescible, groupe: GroupeGrain | undefined, couleur: number, rendement: number, max: number, empater = true): FermentescibleCatalogue => ({
  name, type, ...(groupe ? { grain_group: groupe } : {}), color: ebc(couleur), yield: { fine_grind: pc(rendement) }, max_in_batch: pc(max), recommend_mash: empater,
});

export const FERMENTESCIBLES: FermentescibleCatalogue[] = [
  f("Malt Pilsner", "grain", "base", 3.5, 81, 100),
  f("Malt Pale Ale", "grain", "base", 6, 81, 100),
  f("Maris Otter", "grain", "base", 6, 81, 100),
  f("Malt de Vienne", "grain", "base", 8, 80, 100),
  f("Malt de Munich", "grain", "base", 15, 80, 100),
  f("Malt de blé", "grain", "base", 4, 83, 70),
  f("Malt de seigle", "grain", "base", 7, 80, 50),
  f("Flocons d’avoine", "grain", "flaked", 2, 70, 30),
  f("Flocons de blé", "grain", "flaked", 3, 75, 40),
  f("Carapils", "grain", "specialty", 4, 75, 10),
  f("Crystal 30L", "grain", "caramel", 60, 75, 15, false),
  f("Crystal 60L", "grain", "caramel", 120, 75, 15, false),
  f("Crystal 120L", "grain", "caramel", 240, 72, 10, false),
  f("Cara Munich", "grain", "caramel", 90, 74, 15, false),
  f("Malt biscuit", "grain", "specialty", 50, 75, 15),
  f("Malt abbaye", "grain", "specialty", 45, 77, 50),
  f("Malt mélanoïdine", "grain", "specialty", 70, 76, 20),
  f("Malt chocolat", "grain", "roasted", 900, 73, 10, false),
  f("Malt chocolat pâle", "grain", "roasted", 500, 74, 10, false),
  f("Malt chocolat de blé", "grain", "roasted", 1000, 72, 7, false),
  f("Orge torréfiée", "grain", "roasted", 1300, 70, 5, false),
  f("Malt noir (black)", "grain", "roasted", 1400, 70, 5, false),
  f("Carafa Special II (sans peau)", "grain", "roasted", 1100, 70, 5, false),
  f("Malt fumé au hêtre", "grain", "smoked", 6, 80, 100),
  f("Malt acide", "grain", "specialty", 4, 75, 10),
  f("Balles de riz", "other", "adjunct", 0, 0, 5),
  f("Sucre blanc", "sugar", undefined, 0, 100, 20),
  f("Sucre candi brun", "sugar", undefined, 160, 95, 20),
  f("Dextrose", "sugar", undefined, 0, 100, 20),
  f("Extrait de malt sec, clair", "dry extract", undefined, 8, 95, 100),
  f("Miel de fleurs", "honey", undefined, 3, 75, 30),
  f("Purée de framboise", "fruit", undefined, 20, 8, 30),
];

/** Un houblon du catalogue (HopVarietyBase de BeerJSON). */
export interface HoublonCatalogue { name: string; alpha_acid: { unit: "%"; value: number }; origin: string; form: "pellet" }
const h = (name: string, aa: number, origin: string): HoublonCatalogue => ({ name, alpha_acid: pc(aa), origin, form: "pellet" });
export const HOUBLONS: HoublonCatalogue[] = [
  h("East Kent Goldings", 5.0, "Royaume-Uni"),
  h("Fuggle", 4.5, "Royaume-Uni"),
  h("Cascade", 6.0, "États-Unis"),
  h("Centennial", 10.0, "États-Unis"),
  h("Columbus", 15.0, "États-Unis"),
  h("Simcoe", 13.0, "États-Unis"),
  h("Citra", 12.0, "États-Unis"),
  h("Mosaic", 12.5, "États-Unis"),
  h("Amarillo", 9.0, "États-Unis"),
  h("Mandarina Bavaria", 8.5, "Allemagne"),
  h("Hallertau Mittelfrüh", 4.0, "Allemagne"),
  h("Saaz", 3.5, "Tchéquie"),
  h("Strisselspalt", 2.5, "France"),
  h("Barbe Rouge", 8.0, "France"),
  h("Nelson Sauvin", 12.0, "Nouvelle-Zélande"),
];

/** Une levure du catalogue (CultureInformation de BeerJSON), avec son atténuation habituelle et sa dose. */
export interface LevureCatalogue {
  name: string;
  type: "ale" | "lager" | "wheat" | "kveik" | "brett" | "lacto" | "mixed-culture" | "wine" | "champagne" | "bacteria" | "other";
  form: "dry" | "liquid" | "slant" | "culture";
  producer: string;
  product_id: string;
  attenuation: { unit: "%"; value: number };
  temperature_range?: { minimum: { unit: "C"; value: number }; maximum: { unit: "C"; value: number } };
  alcohol_tolerance?: { unit: "%"; value: number };
  /** Grammes de levure sèche par hectolitre, et masse d'un sachet (levures sèches du petit catalogue). */
  dose?: { grammesParHl: number; sachet: number };
}
const l = (name: string, type: LevureCatalogue["type"], producer: string, product_id: string, att: number, tmin: number, tmax: number, alcool: number, parHl: number, sachet: number): LevureCatalogue => ({
  name, type, form: "dry", producer, product_id, attenuation: pc(att), temperature_range: { minimum: c(tmin), maximum: c(tmax) }, alcohol_tolerance: pc(alcool), dose: { grammesParHl: parHl, sachet },
});
export const LEVURES: LevureCatalogue[] = [
  l("SafAle S-04", "ale", "Fermentis", "S-04", 75, 15, 20, 9, 75, 11.5),
  l("SafAle US-05", "ale", "Fermentis", "US-05", 81, 18, 22, 11, 75, 11.5),
  l("SafAle BE-256", "ale", "Fermentis", "BE-256", 84, 15, 25, 11, 75, 11.5),
  l("SafLager W-34/70", "lager", "Fermentis", "W-34/70", 82, 12, 18, 11, 120, 11.5),
  l("SafAle WB-06", "wheat", "Fermentis", "WB-06", 86, 18, 24, 9, 75, 11.5),
  l("Verdant IPA", "ale", "Lallemand", "Verdant IPA", 77, 18, 23, 10, 75, 11),
  l("Belle Saison", "ale", "Lallemand", "Belle Saison", 90, 15, 35, 12, 75, 11),
];

// ── Le catalogue complet : Brewtarget, puis les malts de BeerProto ─────────────────────────────────────────────────
// Des lignes compactes (voir outils/generer-catalogue.ts), mises ici au format BeerJSON. Ce qui a le même nom qu'un
// ingrédient du petit catalogue est laissé de côté. Une dixième case à 1 marque un rendement estimé.

type LigneF = [string, string, string | null, number, number, number, 0 | 1, string, string, 1?];
type LigneH = [string, number, string];
type LigneL = [string, string, string, string, string, number, number | null, number | null, number | null];
const TYPES_F = new Set<TypeFermentescible>(["grain", "sugar", "extract", "dry extract", "honey", "fruit", "juice", "other"]);
const GROUPES = new Set<GroupeGrain>(["base", "caramel", "flaked", "roasted", "specialty", "smoked", "adjunct"]);
const TYPES_L = new Set<LevureCatalogue["type"]>(["ale", "lager", "wheat", "kveik", "brett", "lacto", "mixed-culture", "wine", "champagne", "bacteria", "other"]);
const FORMES_L = new Set<LevureCatalogue["form"]>(["dry", "liquid", "slant", "culture"]);
const ORIGINES: [RegExp, string][] = [
  [/^(united states|usa|us)\b/i, "États-Unis"], [/^(united kingdom|uk|england|great britain)\b/i, "Royaume-Uni"], [/^germany|^ger\b|^de\b/i, "Allemagne"],
  [/^czech/i, "Tchéquie"], [/^france/i, "France"], [/^new zealand|^nz\b/i, "Nouvelle-Zélande"], [/^australia/i, "Australie"], [/^belgium/i, "Belgique"],
  [/^slovenia/i, "Slovénie"], [/^poland/i, "Pologne"], [/^south africa/i, "Afrique du Sud"], [/^japan/i, "Japon"], [/^canada/i, "Canada"], [/^netherlands/i, "Pays-Bas"],
];
const origineFr = (o: string) => ORIGINES.find(([re]) => re.test(o))?.[1] ?? o;
const deja = <T extends { name: string }>(liste: readonly T[]) => new Set(liste.map((x) => cle(x.name)));

function completer() {
  const b = brewtarget as unknown as { fermentescibles: LigneF[]; houblons: LigneH[]; levures: LigneL[] };
  const nomsF = deja(FERMENTESCIBLES), nomsH = deja(HOUBLONS), refsL = new Set(LEVURES.map((x) => cle(x.product_id)));
  for (const [name, type, groupe, ebcV, rendement, max, empater, producteur, origine, estime] of b.fermentescibles) {
    if (nomsF.has(cle(name))) continue;
    const t = TYPES_F.has(type as TypeFermentescible) ? (type as TypeFermentescible) : "other";
    FERMENTESCIBLES.push({
      ...f(name, t, groupe && GROUPES.has(groupe as GroupeGrain) ? (groupe as GroupeGrain) : undefined, ebcV, rendement, max, empater === 1),
      ...(producteur ? { producer: producteur } : {}), ...(origine ? { origin: origineFr(origine) } : {}),
      ...(estime === 1 ? { rendementEstime: true as const } : {}),
    });
  }
  for (const [name, aa, origine] of b.houblons) if (!nomsH.has(cle(name))) HOUBLONS.push(h(name, aa, origineFr(origine)));
  for (const [name, type, forme, producteur, ref, att, tmin, tmax, alcool] of b.levures) {
    if (ref && refsL.has(cle(ref))) continue;
    LEVURES.push({
      name, type: TYPES_L.has(type as LevureCatalogue["type"]) ? (type as LevureCatalogue["type"]) : "other",
      form: FORMES_L.has(forme as LevureCatalogue["form"]) ? (forme as LevureCatalogue["form"]) : "liquid",
      producer: producteur, product_id: ref, attenuation: pc(att),
      // Une plage à l'envers (erreur de la source) n'est pas reprise.
      ...(tmin !== null && tmax !== null && tmin <= tmax ? { temperature_range: { minimum: c(tmin), maximum: c(tmax) } } : {}),
      ...(alcool !== null ? { alcohol_tolerance: pc(alcool) } : {}),
    });
  }
}

export type TypeDivers = "fining" | "spice" | "flavor" | "other" | "water agent" | "herb" | "wood";
export type UsageDivers = "empatage" | "ebullition" | "fermentation" | "conditionnement";
/** Un divers du catalogue (MiscellaneousBase de BeerJSON), avec le moment où il s'ajoute d'habitude. */
export interface DiversCatalogue { name: string; type: TypeDivers; moment: UsageDivers }
export const DIVERS: DiversCatalogue[] = [
  { name: "Protafloc (clarifiant)", type: "fining", moment: "ebullition" },
  { name: "Whirlfloc", type: "fining", moment: "ebullition" },
  { name: "Nutriments pour levure", type: "other", moment: "ebullition" },
  { name: "Graines de coriandre", type: "spice", moment: "ebullition" },
  { name: "Écorces d’orange amère", type: "spice", moment: "ebullition" },
  { name: "Gingembre séché", type: "spice", moment: "ebullition" },
  { name: "Lactose", type: "other", moment: "ebullition" },
  { name: "Gousses de vanille", type: "flavor", moment: "fermentation" },
  { name: "Café en grains", type: "flavor", moment: "fermentation" },
];

export const LIBELLES_DIVERS: Record<TypeDivers, string> = {
  fining: "clarifiant", spice: "épice", flavor: "arôme", other: "autre", "water agent": "traitement de l’eau", herb: "plante", wood: "bois",
};

// ── Retrouver un ingrédient d'une recette dans le catalogue ────────────────────────────────────────────────────────
const cle = (nom: string): string => nom.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/** L'entrée du catalogue qui porte ce nom (sans majuscules ni accents), s'il y en a une. */
export function trouverDansCatalogue<T extends { name: string }>(liste: readonly T[], nom: string): T | undefined {
  const k = cle(nom);
  return liste.find((x) => cle(x.name) === k);
}

/** La levure de la recette dans le catalogue : par sa référence, sinon par son nom. */
export function levureDuCatalogue(culture: { name: string; product_id?: string; producer?: string }): LevureCatalogue | undefined {
  const parRef = culture.product_id ? LEVURES.find((x) => cle(x.product_id) === cle(culture.product_id!)) : undefined;
  return parRef ?? trouverDansCatalogue(LEVURES, culture.name);
}

// ── Ce qu'un fermentescible est, quand son groupe n'est pas écrit ────────────────────────────────────────────────
// Les fichiers venus d'ailleurs n'ont souvent ni `grain_group` ni nom du catalogue : on lit alors le nom et la couleur.

export interface ProfilFermentescible {
  groupe: GroupeGrain | null;
  /** Avoine, blé, seigle : pas d'enveloppe pour le lit filtrant. */
  sansEnveloppe: boolean;
  /** Des balles de riz (« Rice Hulls ») : l'enveloppe qu'on ajoute aux grains qui n'en ont pas (ticket n° 104). */
  ballesDeRiz: boolean;
  pilsner: boolean;
  /** Taux conseillé, si le catalogue le connaît. */
  max: number | null;
  /** Peut s'infuser au lieu de s'empâter. */
  peutInfuser: boolean;
}

/**
 * La famille d'un fermentescible qui ne l'écrit pas, devinée par son nom et sa couleur (en EBC) : ce que fait l'import,
 * et ce qui range les malts sans groupe pour leur rendement estimé (outils/generer-catalogue.ts, ticket n° 8).
 */
export function familleDevinee(nom: string, type: string, couleurEbc: number): GroupeGrain | null {
  const n = cle(nom);
  return type !== "grain" ? null
    : /choco|roast|torref|black|noir|carafa|patent/.test(n) ? "roasted"
    : /crystal|caramel|cara(?!pils|foam)|caramunich|special b/.test(n) ? "caramel"
    : /flake|flocon|rolled/.test(n) ? "flaked"
    : /smoke|fume|rauch/.test(n) ? "smoked"
    : couleurEbc > 400 ? "roasted" : "base";
}

export function profilFermentescible(ajout: { name: string; type: string; grain_group?: string; color?: { unit: string; value: number } }): ProfilFermentescible {
  const n = cle(ajout.name);
  const cat = trouverDansCatalogue(FERMENTESCIBLES, ajout.name);
  const couleurEbc = ajout.color ? (ajout.color.unit === "EBC" ? ajout.color.value : ajout.color.value * 1.97) : 0;
  const lu = (ajout.grain_group ?? cat?.grain_group) as GroupeGrain | undefined;
  const groupe = lu ?? familleDevinee(ajout.name, ajout.type, couleurEbc);
  return {
    groupe,
    sansEnveloppe: ajout.type === "grain" && /avoine|oat|\bble\b|froment|wheat|seigle|rye/.test(n) && !/chocolat|choco|roast|torref/.test(n),
    ballesDeRiz: /\bballes? de riz\b|\brice ?(hulls?|husks?)\b/.test(n),
    pilsner: /pils/.test(n),
    max: cat ? cat.max_in_batch.value : null,
    peutInfuser: cat ? !cat.recommend_mash : groupe === "caramel" || groupe === "roasted",
  };
}

/** Une quantité de départ raisonnable pour un ajout, selon la taille du lot. */
export function quantiteParDefaut(quoi: "fermentescible" | "houblon" | "divers", recette: RecetteBeerJson): number {
  const grand = toLiters(recette.batch_size) >= 100;
  if (quoi === "fermentescible") return grand ? 10 : 0.25; // kg
  if (quoi === "houblon") return grand ? 1000 : 20; // g
  return grand ? 50 : 2; // g
}

/** Combien d'entrées « courantes » ouvrent chaque liste, avant le catalogue complet (choix d'un ingrédient). */
export const NOMBRE_COURANTS = { fermentescible: FERMENTESCIBLES.length, houblon: HOUBLONS.length, levure: LEVURES.length, divers: DIVERS.length } as const;
completer();
