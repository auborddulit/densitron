// SPDX-License-Identifier: AGPL-3.0-or-later
//
// BeerXML 1.0, le format de Brewtarget, BeerSmith, Brewfather et des autres logiciels : l'importer (chaque recette
// devient un fichier BeerJSON, en brouillon) et l'exporter (cahier, « Écrans » : « exporter en BeerXML pour d'autres
// logiciels »). Rien n'est perdu de ce que Densitron sait lire ; ce que BeerJSON n'a pas, BeerXML ne le reçoit pas.
//
// Le XML se lit ici, sans bibliothèque ni analyseur du navigateur : la même lecture sert dans l'appli et dans les
// essais (Node). BeerXML est simple : des éléments, du texte, pas d'espaces de noms. Les attributs sont ignorés.

import { isMass, toCelsius, toKilograms, toLiters, toMinutes } from "#adapters";
import { diversEnUnitesDeLAppli } from "./unites.ts";
import type { AjoutDivers, AjoutFermentescible, AjoutHoublon, RecetteBeerJson } from "./beerjson.ts";
import { dureeEbullition, etapesEbullition, momentAjout, timingDe, type MomentAjout } from "./ajouts.ts";
import { MINUTES_DU_SUCRE, momentHabituel } from "./edition.ts";
import { verifierAvantEnregistrement } from "./fichiers.ts";

// ── Lire le XML ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface Noeud { nom: string; texte: string; enfants: Noeud[] }

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const decoder = (t: string) => t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : (ENTITES[e.toLowerCase()] ?? m));

/** Lit un document XML ; rend la racine. Une balise mal fermée arrête la lecture par une erreur en français. */
export function lireXml(texte: string): Noeud {
  const racine: Noeud = { nom: "#document", texte: "", enfants: [] };
  const pile: Noeud[] = [racine];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([\w:.-]+)\s*>|<\s*([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/giy;
  let m: RegExpExecArray | null;
  while (re.lastIndex < texte.length && (m = re.exec(texte))) {
    const haut = pile.at(-1)!;
    if (m[1] !== undefined) haut.texte += m[1];
    else if (m[2]) {
      if (haut.nom.toUpperCase() !== m[2].toUpperCase()) throw new Error(`XML mal formé : </${m[2]}> ferme <${haut.nom}>.`);
      pile.pop();
    } else if (m[3]) {
      const n: Noeud = { nom: m[3], texte: "", enfants: [] };
      haut.enfants.push(n);
      if (!m[5]) pile.push(n);
    } else if (m[6] !== undefined) haut.texte += decoder(m[6]);
  }
  if (re.lastIndex < texte.length && texte.slice(re.lastIndex).trim()) throw new Error("XML mal formé : une balise ne se lit pas.");
  if (pile.length > 1) throw new Error(`XML mal formé : <${pile.at(-1)!.nom}> n’est pas fermée.`);
  return racine;
}

const enfant = (n: Noeud | undefined, nom: string) => n?.enfants.find((e) => e.nom.toUpperCase() === nom);
const enfants = (n: Noeud | undefined, nom: string) => n?.enfants.filter((e) => e.nom.toUpperCase() === nom) ?? [];
const texteDe = (n: Noeud | undefined, nom: string) => enfant(n, nom)?.texte.trim() ?? "";
const nombreDe = (n: Noeud | undefined, nom: string): number | null => {
  const t = texteDe(n, nom).replace(",", ".");
  const v = t ? Number(t) : NaN;
  return Number.isFinite(v) ? v : null;
};
const vrai = (n: Noeud | undefined, nom: string) => texteDe(n, nom).toUpperCase() === "TRUE";
const arrondi = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

// ── BeerXML → BeerJSON ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Les mots du genre d'un fermentescible (ticket n° 39) : ceux de BeerXML, ceux de BeerJSON, et les mots français
 * courants. Ils se comparent sans majuscules ni accents, les espaces réduites (`cleDuGenre`).
 */
const TYPES_FERMENTESCIBLE: Record<string, AjoutFermentescible["type"]> = {
  grain: "grain", cereale: "grain",
  sugar: "sugar", sucre: "sugar",
  extract: "extract", "liquid extract": "extract", extrait: "extract", "extrait liquide": "extract",
  "dry extract": "dry extract", "extrait sec": "dry extract",
  adjunct: "other", other: "other", autre: "other",
  honey: "honey", miel: "honey",
  fruit: "fruit",
  juice: "juice", jus: "juice",
};
const cleDuGenre = (mot: string) => mot.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[\s_-]+/g, " ").trim();

/** Le genre que dit un mot (« Sucre », « EXTRAIT SEC », « Céréale ») ; null quand il manque ou ne se reconnaît pas. */
export const genreLu = (mot: string): AjoutFermentescible["type"] | null => TYPES_FERMENTESCIBLE[cleDuGenre(mot)] ?? null;

// ── Le moment d'un fermentescible importé ─────────────────────────────────────────────────────────────────────────
// Un sucre ne s'empâte pas (ticket n° 39, décidé le 4 décembre 2026). Celui que le fichier place à l'empâtage passe à
// l'ébullition, 15 minutes avant la fin, et l'import l'annonce ; de même pour un extrait ou du miel. Un fermentescible
// sans moment prend le moment habituel de son genre, celui du catalogue (`momentHabituel`), et l'import l'annonce aussi,
// sauf pour un grain, qui reste empâté (ticket n° 82, décidé le 4 décembre 2026).

/** Les genres que l'import ne fait jamais empâter : leur place hors de l'empâtage, une fois corrigée, s'annonce. */
const SUCRES_DEPLACES: AjoutFermentescible["type"][] = ["sugar", "extract", "dry extract", "honey"];

/** Les phrases des annonces, une par sorte, dans cet ordre (ticket n° 82). */
const SORTES_DEPLACEES: { nom: string; pluriel: string; ou: string; types: AjoutFermentescible["type"][] }[] = [
  { nom: "sucre placé", pluriel: "sucres placés", ou: "à l’ébullition", types: ["sugar"] },
  { nom: "extrait placé", pluriel: "extraits placés", ou: "à l’ébullition", types: ["extract", "dry extract"] },
  { nom: "miel placé", pluriel: "miels placés", ou: "à l’ébullition", types: ["honey"] },
  { nom: "fruit placé", pluriel: "fruits placés", ou: "en fermentation", types: ["fruit"] },
  { nom: "jus placé", pluriel: "jus placés", ou: "en fermentation", types: ["juice"] },
  { nom: "ingrédient (flocons et autres) placé", pluriel: "ingrédients (flocons et autres) placés", ou: "à l’empâtage", types: ["other"] },
];

/** Le moment d'un sucre importé : 15 minutes avant la fin, ou le début d'une ébullition plus courte. */
const momentDuSucre = (duree: number): MomentAjout => ({ etape: "ebullition", minutesAvantFin: Math.min(MINUTES_DU_SUCRE, duree) });

/** « 1 sucre placé à l'ébullition : Sucre candi », un signalement par sorte, qui nomme chaque ingrédient placé. */
function signalerDeplaces(deplaces: AjoutFermentescible[]): string[] {
  return SORTES_DEPLACEES.flatMap(({ nom, pluriel, ou, types }) => {
    const noms = deplaces.filter((f) => types.includes(f.type)).map((f) => f.name);
    return noms.length ? [`${noms.length} ${noms.length > 1 ? pluriel : nom} ${ou} : ${noms.join(", ")}`] : [];
  });
}

/** Un genre que l'import connaît, autre qu'un grain : sans moment, il reçoit le sien, et l'import l'annonce. */
const recoitSonMoment = (f: AjoutFermentescible) => f.type !== "grain" && SORTES_DEPLACEES.some((s) => s.types.includes(f.type));

/**
 * Une recette BeerJSON importée : ses sucres quittent l'empâtage, et un fermentescible sans moment reçoit celui de son
 * genre (un grain reste tel quel : sans moment, il est empâté).
 */
function placerLesSucres(recette: RecetteBeerJson): { recette: RecetteBeerJson; signalements: string[] } {
  const telle = { recette, signalements: [] };
  const liste = recette?.ingredients?.fermentable_additions;
  if (!Array.isArray(liste)) return telle;
  const valable = (f: AjoutFermentescible) => !!f && typeof f === "object";
  const sortDeLEmpatage = (f: AjoutFermentescible) => valable(f) && f.timing?.use === "add_to_mash" && SUCRES_DEPLACES.includes(f.type);
  const sansMoment = (f: AjoutFermentescible) => valable(f) && !f.timing && recoitSonMoment(f);
  if (!liste.some((f) => sortDeLEmpatage(f) || sansMoment(f))) return telle;
  try {
    const etapes = recette.boil?.boil_steps ?? [];
    const duree = dureeEbullition(recette);
    const timing = (m: MomentAjout) => {
      const t = timingDe(m, etapes);
      // Sans étapes d'ébullition dans le fichier, le renvoi à une étape n'a pas de sens : le moment se dit en minutes seules.
      if (!etapes.length) delete t.step;
      return t;
    };
    const place = (f: AjoutFermentescible): AjoutFermentescible =>
      sortDeLEmpatage(f) ? { ...f, timing: timing(momentDuSucre(duree)) } : sansMoment(f) ? { ...f, timing: timing(momentHabituel(f.type, duree)) } : f;
    return {
      recette: { ...recette, ingredients: { ...recette.ingredients, fermentable_additions: liste.map(place) } },
      signalements: signalerDeplaces(liste.filter((f) => sortDeLEmpatage(f) || sansMoment(f))),
    };
  } catch {
    // Une ébullition illisible : le fichier reste tel quel, et le schéma dira ce qui ne va pas.
    return telle;
  }
}

const FORMES_HOUBLON: Record<string, NonNullable<AjoutHoublon["form"]>> = { PELLET: "pellet", PLUG: "plug", LEAF: "leaf" };
const TYPES_LEVURE: Record<string, "ale" | "lager" | "wine" | "champagne" | "other"> = { ALE: "ale", LAGER: "lager", WHEAT: "ale", WINE: "wine", CHAMPAGNE: "champagne" };
const FORMES_LEVURE: Record<string, "liquid" | "dry" | "slant" | "culture"> = { LIQUID: "liquid", DRY: "dry", SLANT: "slant", CULTURE: "culture" };
const TYPES_DIVERS: Record<string, NonNullable<AjoutDivers["type"]>> = { SPICE: "spice", FINING: "fining", "WATER AGENT": "water agent", HERB: "herb", FLAVOR: "flavor", OTHER: "other" };

/** Le moment d'un houblon BeerXML (USE, TIME en minutes). */
function momentHoublon(use: string, minutes: number): MomentAjout {
  switch (use.toUpperCase()) {
    case "MASH": return { etape: "empatage" };
    case "FIRST WORT": return { etape: "premier-mout" };
    case "AROMA": return minutes > 0 ? { etape: "hopstand", minutes, temperature: 80 } : { etape: "ebullition", minutesAvantFin: 0 };
    case "DRY HOP": return { etape: "fermentation", jours: Math.max(1, Math.round(minutes / 1440)) };
    default: return { etape: "ebullition", minutesAvantFin: minutes };
  }
}
function momentDivers(use: string, minutes: number): MomentAjout {
  switch (use.toUpperCase()) {
    case "MASH": return { etape: "empatage" };
    case "PRIMARY": case "SECONDARY": return { etape: "fermentation" };
    case "BOTTLING": return { etape: "conditionnement" };
    default: return { etape: "ebullition", minutesAvantFin: minutes };
  }
}

/**
 * Une recette BeerXML en BeerJSON ; ce qui manque prend une valeur raisonnable plutôt que de faire échouer l'import.
 * Un genre absent ou inconnu reste un grain, et se signale en nommant l'ingrédient.
 */
export function recetteDeBeerXml(r: Noeud): { recette: RecetteBeerJson; signalements: string[] } {
  const nom = texteDe(r, "NAME") || "Recette importée";
  const duree = nombreDe(r, "BOIL_TIME") ?? 60;
  const st = enfant(r, "STYLE");
  const fermentescibles = enfants(enfant(r, "FERMENTABLES"), "FERMENTABLE");
  const houblons = enfants(enfant(r, "HOPS"), "HOP");
  const divers = enfants(enfant(r, "MISCS"), "MISC");
  const levures = enfants(enfant(r, "YEASTS"), "YEAST");
  const momentsH = houblons.map((h) => momentHoublon(texteDe(h, "USE"), nombreDe(h, "TIME") ?? 0));
  const nomsF = fermentescibles.map((f) => texteDe(f, "NAME") || "Fermentescible");
  const genresF = fermentescibles.map((f) => genreLu(texteDe(f, "TYPE")));
  // BeerXML ne donne pas de moment à un fermentescible, sauf « après l'ébullition » : sans moment, chacun prend celui
  // de son genre (un sucre, 15 minutes avant la fin ; du miel, à la fin), et l'import l'annonce ; un grain reste empâté.
  const momentsF = fermentescibles.map((f, i): MomentAjout | null => {
    const g = genresF[i];
    if (vrai(f, "ADD_AFTER_BOIL")) return { etape: "ebullition", minutesAvantFin: 0 };
    return g && g !== "grain" ? momentHabituel(g, duree) : null;
  });
  const signalements = [
    ...genresF.flatMap((g, i) => (g ? [] : [`Genre inconnu pour "${nomsF[i]!}" : lu comme un grain, à vérifier`])),
    ...signalerDeplaces(fermentescibles.flatMap((f, i) => {
      const g = genresF[i];
      return g && g !== "grain" && !vrai(f, "ADD_AFTER_BOIL") ? [{ name: nomsF[i]!, type: g } as AjoutFermentescible] : [];
    })),
  ];
  const momentsD = divers.map((d) => momentDivers(texteDe(d, "USE"), nombreDe(d, "TIME") ?? 0));
  const etapes = etapesEbullition(duree, [...momentsH, ...momentsD, ...momentsF.filter((m): m is MomentAjout => !!m)]);
  const paliers = enfants(enfant(enfant(r, "MASH"), "MASH_STEPS"), "MASH_STEP");
  const ageP = nombreDe(r, "PRIMARY_AGE"), tempP = nombreDe(r, "PRIMARY_TEMP");
  const ageS = nombreDe(r, "SECONDARY_AGE"), tempS = nombreDe(r, "SECONDARY_TEMP");
  const fermentation = [
    ...(ageP || tempP ? [{ name: "Fermentation primaire", ...(tempP !== null ? { start_temperature: { unit: "C" as const, value: tempP } } : {}), ...(ageP ? { step_time: { unit: "day" as const, value: ageP } } : {}) }] : []),
    ...(ageS ? [{ name: "Garde", ...(tempS !== null ? { start_temperature: { unit: "C" as const, value: tempS } } : {}), step_time: { unit: "day" as const, value: ageS } }] : []),
  ];
  const recette: RecetteBeerJson = {
    name: nom,
    type: (texteDe(r, "TYPE").toUpperCase() === "EXTRACT" ? "extract" : texteDe(r, "TYPE").toUpperCase() === "PARTIAL MASH" ? "partial mash" : "all grain") as RecetteBeerJson["type"],
    author: texteDe(r, "BREWER") || "Import BeerXML",
    batch_size: { unit: "l", value: arrondi(nombreDe(r, "BATCH_SIZE") ?? 20, 2) },
    efficiency: { brewhouse: { unit: "%", value: arrondi(nombreDe(r, "EFFICIENCY") ?? 75, 1) } },
    ...(st && texteDe(st, "NAME")
      ? {
        style: {
          name: texteDe(st, "NAME"),
          category: texteDe(st, "CATEGORY") || texteDe(st, "NAME"),
          style_guide: texteDe(st, "STYLE_GUIDE") || "BJCP",
          type: "beer" as const,
          ...(nombreDe(st, "CATEGORY_NUMBER") !== null ? { category_number: nombreDe(st, "CATEGORY_NUMBER")! } : {}),
          ...(texteDe(st, "STYLE_LETTER") ? { style_letter: texteDe(st, "STYLE_LETTER") } : {}),
        },
      }
      : {}),
    ingredients: {
      fermentable_additions: fermentescibles.map((f, i): AjoutFermentescible => {
        const lovibond = nombreDe(f, "COLOR") ?? 2;
        const max = nombreDe(f, "MAX_IN_BATCH");
        const m = momentsF[i];
        return {
          name: nomsF[i]!,
          type: genresF[i] ?? "grain",
          yield: { fine_grind: { unit: "%", value: arrondi(nombreDe(f, "YIELD") ?? 75, 1) } },
          // BeerXML donne la couleur d'un grain en degrés Lovibond : SRM = 1,3546 × °L − 0,76, et EBC = 1,97 × SRM.
          color: { unit: "EBC", value: arrondi(Math.max(0, lovibond * 1.3546 - 0.76) * 1.97, 1) },
          ...(max !== null && max > 0 && max <= 100 ? { max_in_batch: { unit: "%", value: max } } : {}),
          ...(texteDe(f, "ORIGIN") ? { origin: texteDe(f, "ORIGIN") } : {}),
          ...(texteDe(f, "SUPPLIER") ? { producer: texteDe(f, "SUPPLIER") } : {}),
          amount: { unit: "kg", value: arrondi(nombreDe(f, "AMOUNT") ?? 0) },
          ...(m ? { timing: timingDe(m, etapes) } : {}),
        } as AjoutFermentescible;
      }),
      hop_additions: houblons.map((h, i): AjoutHoublon => ({
        name: texteDe(h, "NAME") || "Houblon",
        alpha_acid: { unit: "%", value: arrondi(nombreDe(h, "ALPHA") ?? 5, 1) },
        ...(FORMES_HOUBLON[texteDe(h, "FORM").toUpperCase()] ? { form: FORMES_HOUBLON[texteDe(h, "FORM").toUpperCase()] } : {}),
        ...(texteDe(h, "ORIGIN") ? { origin: texteDe(h, "ORIGIN") } : {}),
        amount: { unit: "g", value: arrondi((nombreDe(h, "AMOUNT") ?? 0) * 1000, 1) },
        timing: timingDe(momentsH[i]!, etapes),
      } as AjoutHoublon)),
      ...(divers.length
        ? {
          miscellaneous_additions: divers.map((d, i): AjoutDivers => {
            const poids = vrai(d, "AMOUNT_IS_WEIGHT");
            const q = nombreDe(d, "AMOUNT") ?? 0;
            return {
              name: texteDe(d, "NAME") || "Divers",
              type: TYPES_DIVERS[texteDe(d, "TYPE").toUpperCase()] ?? "other",
              amount: poids ? { unit: "g", value: arrondi(q * 1000, 2) } : { unit: "ml", value: arrondi(q * 1000, 1) },
              timing: timingDe(momentsD[i]!, etapes),
            } as AjoutDivers;
          }),
        }
        : {}),
      ...(levures.length
        ? {
          culture_additions: levures.map((l) => {
            const poids = vrai(l, "AMOUNT_IS_WEIGHT");
            const q = nombreDe(l, "AMOUNT");
            const att = nombreDe(l, "ATTENUATION");
            const tmin = nombreDe(l, "MIN_TEMPERATURE"), tmax = nombreDe(l, "MAX_TEMPERATURE");
            return {
              name: texteDe(l, "NAME") || "Levure",
              type: TYPES_LEVURE[texteDe(l, "TYPE").toUpperCase()] ?? "ale",
              form: FORMES_LEVURE[texteDe(l, "FORM").toUpperCase()] ?? "dry",
              ...(texteDe(l, "LABORATORY") ? { producer: texteDe(l, "LABORATORY") } : {}),
              ...(texteDe(l, "PRODUCT_ID") ? { product_id: texteDe(l, "PRODUCT_ID") } : {}),
              ...(att !== null ? { attenuation: { unit: "%", value: arrondi(att, 1) } } : {}),
              ...(tmin !== null && tmax !== null ? { temperature_range: { minimum: { unit: "C", value: tmin }, maximum: { unit: "C", value: tmax } } } : {}),
              // Sans quantité (un sachet, le plus souvent), BeerJSON en demande une : un sachet.
              amount: q !== null && q > 0 ? (poids ? { unit: "g", value: arrondi(q * 1000, 1) } : { unit: "ml", value: arrondi(q * 1000, 0) }) : { unit: "pkg", value: 1 },
            };
          }) as RecetteBeerJson["ingredients"]["culture_additions"],
        }
        : {}),
    },
    ...(paliers.length
      ? {
        mash: {
          name: texteDe(enfant(r, "MASH"), "NAME") || "Empâtage",
          grain_temperature: { unit: "C", value: nombreDe(enfant(r, "MASH"), "GRAIN_TEMP") ?? 20 },
          mash_steps: paliers.map((p) => {
            const type = texteDe(p, "TYPE").toUpperCase();
            const eau = nombreDe(p, "INFUSE_AMOUNT");
            return {
              name: texteDe(p, "NAME") || "Palier",
              type: type === "DECOCTION" ? "decoction" as const : type === "TEMPERATURE" ? "temperature" as const : "infusion" as const,
              step_temperature: { unit: "C" as const, value: nombreDe(p, "STEP_TEMP") ?? 66 },
              step_time: { unit: "min" as const, value: nombreDe(p, "STEP_TIME") ?? 60 },
              ...(eau && type !== "DECOCTION" ? { amount: { unit: "l" as const, value: arrondi(eau, 2) } } : {}),
            };
          }),
        },
      }
      : {}),
    boil: { boil_time: { unit: "min", value: duree }, boil_steps: etapes },
    ...(fermentation.length ? { fermentation: { name: "Fermentation", fermentation_steps: fermentation } } : {}),
    ...(nombreDe(r, "CARBONATION") ? { carbonation: arrondi(nombreDe(r, "CARBONATION")!, 1) } : {}),
    ...([texteDe(r, "NOTES"), texteDe(r, "TASTE_NOTES")].filter(Boolean).length ? { notes: [texteDe(r, "NOTES"), texteDe(r, "TASTE_NOTES")].filter(Boolean).join("\n\n") } : {}),
  } as RecetteBeerJson;
  return { recette, signalements };
}

/** `signalements` : ce que l'import a dû deviner ou corriger, chacun nommant l'ingrédient (ticket n° 39). */
export interface Importee { recette: RecetteBeerJson; erreur: string | null; signalements: string[] }

/**
 * Les signalements des recettes importées, en phrases, pour l'annonce de l'import. Avec plusieurs recettes, chacun dit
 * la sienne (« Triple » : …). Rien à signaler : un texte vide.
 */
export function annonceDesSignalements(importees: Pick<Importee, "recette" | "signalements">[]): string {
  const plusieurs = importees.length > 1;
  return importees.flatMap((x) => x.signalements.map((s) => `${plusieurs ? `« ${x.recette.name} » : ` : ""}${s}.`)).join(" ");
}

/**
 * Les recettes d'un fichier importé : BeerXML (.xml) ou BeerJSON (.json, .beerjson). Chacune est vérifiée par le
 * schéma BeerJSON ; celle qui ne passe pas est rendue avec son erreur, et ne s'importe pas.
 */
export function lireImport(texte: string): Importee[] {
  const debut = texte.trimStart();
  let recettes: { recette: RecetteBeerJson; signalements: string[] }[];
  if (debut.startsWith("<")) {
    const doc = lireXml(texte);
    const racine = enfant(doc, "RECIPES");
    const liste = racine ? enfants(racine, "RECIPE") : enfants(doc, "RECIPE");
    if (!liste.length) throw new Error("Ce fichier XML ne contient aucune recette BeerXML.");
    recettes = liste.map(recetteDeBeerXml);
  } else {
    let o: { beerjson?: { recipes?: RecetteBeerJson[] } };
    try {
      o = JSON.parse(texte) as typeof o;
    } catch {
      throw new Error("Ce fichier n’est ni du BeerXML ni du BeerJSON lisible.");
    }
    const lues = o.beerjson?.recipes ?? [];
    if (!lues.length) throw new Error("Ce fichier BeerJSON ne contient aucune recette.");
    recettes = lues.map(placerLesSucres);
  }
  // Les divers en cuillères, tasses, onces… passent en millilitres et en grammes (ticket n° 55).
  return recettes.map(({ recette: lue, signalements }) => {
    const recette = diversEnUnitesDeLAppli(lue);
    const v = verifierAvantEnregistrement(recette);
    return { recette, erreur: v.valide ? null : v.message, signalements };
  });
}

// ── BeerJSON → BeerXML ────────────────────────────────────────────────────────────────────────────────────────────

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const balise = (nom: string, v: string | number | boolean | null | undefined, retrait: string) =>
  v === null || v === undefined || v === "" ? "" : `${retrait}<${nom}>${typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : echapper(String(v))}</${nom}>\n`;

/** La recette en BeerXML 1.0, pour les logiciels qui ne lisent pas encore BeerJSON. */
export function beerxmlDe(recette: RecetteBeerJson): string {
  const r = recette, V = toLiters(r.batch_size), duree = dureeEbullition(r);
  const i4 = "    ", i6 = "      ", i8 = "        ";
  const hops = (r.ingredients.hop_additions ?? []).map((h) => {
    const m = momentAjout(r, h.timing, { houblon: true });
    const [use, temps] = m.etape === "empatage" ? ["Mash", duree] : m.etape === "premier-mout" ? ["First Wort", duree] : m.etape === "hopstand" ? ["Aroma", m.minutes]
      : m.etape === "fermentation" ? ["Dry Hop", (m.jours ?? 3) * 1440] : m.etape === "ebullition" ? ["Boil", m.minutesAvantFin] : ["Boil", 0];
    return `${i6}<HOP>\n${balise("NAME", h.name, i8)}${balise("VERSION", 1, i8)}${balise("ALPHA", h.alpha_acid?.value ?? 0, i8)}${balise("AMOUNT", isMass(h.amount) ? arrondi(toKilograms(h.amount), 5) : 0, i8)}${balise("USE", use, i8)}${balise("TIME", temps, i8)}${balise("FORM", h.form === "pellet" ? "Pellet" : h.form === "plug" ? "Plug" : "Leaf", i8)}${balise("ORIGIN", (h as { origin?: string }).origin, i8)}${i6}</HOP>\n`;
  }).join("");
  const ferms = r.ingredients.fermentable_additions.map((f) => {
    const ebc = !f.color ? 0 : f.color.unit === "EBC" ? f.color.value : f.color.value * 1.97;
    const type = { grain: "Grain", sugar: "Sugar", extract: "Extract", "dry extract": "Dry Extract" }[f.type as string] ?? "Adjunct";
    const m = momentAjout(r, f.timing, { grain: f.type === "grain" });
    return `${i6}<FERMENTABLE>\n${balise("NAME", f.name, i8)}${balise("VERSION", 1, i8)}${balise("TYPE", type, i8)}${balise("AMOUNT", isMass(f.amount) ? arrondi(toKilograms(f.amount), 4) : 0, i8)}${balise("YIELD", f.yield?.fine_grind?.value ?? 75, i8)}${balise("COLOR", arrondi((ebc / 1.97 + 0.76) / 1.3546, 1), i8)}${balise("ADD_AFTER_BOIL", m.etape === "ebullition" && m.minutesAvantFin === 0 && f.type !== "grain", i8)}${balise("ORIGIN", f.origin, i8)}${balise("SUPPLIER", f.producer, i8)}${balise("MAX_IN_BATCH", (f as { max_in_batch?: { value: number } }).max_in_batch?.value, i8)}${i6}</FERMENTABLE>\n`;
  }).join("");
  const miscs = (r.ingredients.miscellaneous_additions ?? []).map((d) => {
    const m = momentAjout(r, d.timing);
    const use = m.etape === "empatage" ? "Mash" : m.etape === "fermentation" ? "Primary" : m.etape === "conditionnement" ? "Bottling" : "Boil";
    const poids = isMass(d.amount);
    const q = poids ? toKilograms(d.amount as never) : "unit" in d.amount && d.amount.unit === "ml" ? d.amount.value / 1000 : "unit" in d.amount && d.amount.unit === "l" ? d.amount.value : 0;
    const type = { spice: "Spice", fining: "Fining", "water agent": "Water Agent", herb: "Herb", flavor: "Flavor" }[d.type as string] ?? "Other";
    return `${i6}<MISC>\n${balise("NAME", d.name, i8)}${balise("VERSION", 1, i8)}${balise("TYPE", type, i8)}${balise("USE", use, i8)}${balise("TIME", m.etape === "ebullition" ? m.minutesAvantFin : 0, i8)}${balise("AMOUNT", arrondi(q, 6), i8)}${balise("AMOUNT_IS_WEIGHT", poids, i8)}${i6}</MISC>\n`;
  }).join("");
  const yeasts = (r.ingredients.culture_additions ?? []).map((l) => {
    const t = (l as { temperature_range?: { minimum?: { unit: "C" | "F"; value: number }; maximum?: { unit: "C" | "F"; value: number } } }).temperature_range;
    const poids = l.amount && isMass(l.amount);
    return `${i6}<YEAST>\n${balise("NAME", l.name, i8)}${balise("VERSION", 1, i8)}${balise("TYPE", { lager: "Lager", wine: "Wine", champagne: "Champagne" }[l.type as string] ?? "Ale", i8)}${balise("FORM", { liquid: "Liquid", slant: "Slant", culture: "Culture" }[l.form as string] ?? "Dry", i8)}${balise("AMOUNT", l.amount && poids ? arrondi(toKilograms(l.amount as never), 4) : l.amount && "unit" in l.amount && l.amount.unit === "ml" ? l.amount.value / 1000 : "", i8)}${balise("AMOUNT_IS_WEIGHT", !!poids, i8)}${balise("LABORATORY", l.producer, i8)}${balise("PRODUCT_ID", l.product_id, i8)}${balise("ATTENUATION", l.attenuation?.value, i8)}${balise("MIN_TEMPERATURE", t?.minimum ? toCelsius(t.minimum) : null, i8)}${balise("MAX_TEMPERATURE", t?.maximum ? toCelsius(t.maximum) : null, i8)}${i6}</YEAST>\n`;
  }).join("");
  const mash = r.mash
    ? `${i4}<MASH>\n${balise("NAME", r.mash.name, i6)}${balise("VERSION", 1, i6)}${balise("GRAIN_TEMP", r.mash.grain_temperature ? toCelsius(r.mash.grain_temperature) : 20, i6)}${i6}<MASH_STEPS>\n${r.mash.mash_steps.map((p) => `${i8}<MASH_STEP>\n${balise("NAME", p.name, `${i8}  `)}${balise("VERSION", 1, `${i8}  `)}${balise("TYPE", p.type === "decoction" ? "Decoction" : p.type === "temperature" ? "Temperature" : "Infusion", `${i8}  `)}${balise("INFUSE_AMOUNT", p.amount ? toLiters(p.amount) : null, `${i8}  `)}${balise("STEP_TEMP", toCelsius(p.step_temperature), `${i8}  `)}${balise("STEP_TIME", toMinutes(p.step_time), `${i8}  `)}${i8}</MASH_STEP>\n`).join("")}${i6}</MASH_STEPS>\n${i4}</MASH>\n`
    : "";
  const ferm = r.fermentation?.fermentation_steps ?? [];
  const jours = (e: (typeof ferm)[number] | undefined) => (e?.step_time ? (e.step_time.unit === "day" ? e.step_time.value : e.step_time.unit === "week" ? e.step_time.value * 7 : toMinutes(e.step_time) / 1440) : null);
  const style = r.style
    ? `${i4}<STYLE>\n${balise("NAME", r.style.name, i6)}${balise("VERSION", 1, i6)}${balise("CATEGORY", r.style.category, i6)}${balise("CATEGORY_NUMBER", r.style.category_number, i6)}${balise("STYLE_LETTER", r.style.style_letter, i6)}${balise("STYLE_GUIDE", r.style.style_guide, i6)}${balise("TYPE", "Ale", i6)}${i4}</STYLE>\n`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>\n<RECIPES>\n  <RECIPE>\n${balise("NAME", r.name, i4)}${balise("VERSION", 1, i4)}${balise("TYPE", r.type === "extract" ? "Extract" : r.type === "partial mash" ? "Partial Mash" : "All Grain", i4)}${balise("BREWER", r.author, i4)}${balise("BATCH_SIZE", V, i4)}${balise("BOIL_SIZE", r.boil?.pre_boil_size ? toLiters(r.boil.pre_boil_size) : arrondi(V * 1.15, 2), i4)}${balise("BOIL_TIME", duree, i4)}${balise("EFFICIENCY", r.efficiency.brewhouse?.value ?? 75, i4)}${style}${i4}<HOPS>\n${hops}${i4}</HOPS>\n${i4}<FERMENTABLES>\n${ferms}${i4}</FERMENTABLES>\n${i4}<MISCS>\n${miscs}${i4}</MISCS>\n${i4}<YEASTS>\n${yeasts}${i4}</YEASTS>\n${i4}<WATERS/>\n${mash}${balise("FERMENTATION_STAGES", Math.min(2, ferm.length) || null, i4)}${balise("PRIMARY_AGE", jours(ferm[0]), i4)}${balise("PRIMARY_TEMP", ferm[0]?.start_temperature ? toCelsius(ferm[0].start_temperature) : null, i4)}${balise("SECONDARY_AGE", jours(ferm[1]), i4)}${balise("SECONDARY_TEMP", ferm[1]?.start_temperature ? toCelsius(ferm[1].start_temperature) : null, i4)}${balise("CARBONATION", r.carbonation, i4)}${balise("NOTES", r.notes, i4)}  </RECIPE>\n</RECIPES>\n`;
}

/** Le nom d'un fichier BeerXML exporté, d'après celui du fichier BeerJSON. */
export const nomBeerXml = (fichier: string) => fichier.replace(/\.beerjson$/, ".xml");

