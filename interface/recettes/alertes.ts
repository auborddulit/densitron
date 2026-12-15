// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les points d'attention d'une recette : les 18 règles du prototype (`docs/prototype.html`), avec ses seuils par
// défaut, réglables dans Réglages › Alertes ; chaque règle se désactive (étape 7). Trois niveaux, comme les badges :
//   - « mauvais » : à corriger (la cuve déborde, il manque la levure) ;
//   - « attente » : à vérifier (un taux, une température inhabituels) ;
//   - « info » : un simple signalement (hors des chiffres du style, sans style).
// Les règles lisent la recette et son analyse (`analyse.ts`) ; elles n'écrivent rien.

import { isMass, toCelsius, toGrams, toLiters } from "#adapters";
import type { RecetteBeerJson } from "./beerjson.ts";
import { analyserRecette, type Analyse, type Contexte } from "./analyse.ts";
import type { ReglagesAlertes } from "./reglages.ts";
import { dureeEbullition, momentAjout } from "./ajouts.ts";
import { levureDuCatalogue, profilFermentescible } from "./catalogue.ts";
import { lireFermentescibles } from "./densites.ts";
import { formaterCouleur, formaterLitres, formaterMasse, formaterNombre, formaterPlato } from "./fiche.ts";
import { plagesDe, styleDe } from "./styles.ts";
import { paliersDe } from "./volumes.ts";

export type Niveau = "mauvais" | "attente" | "info";
export type Groupe = "Recette" | "Grain" | "Style" | "Matériel" | "Empâtage" | "Ébullition" | "Fermentation" | "Eau";

export interface Alerte {
  regle: string;
  niveau: Niveau;
  titre: string;
  detail: string;
  conseil?: string;
  /** Le mot du badge, quand ce n'est pas celui du niveau (« Hors style »). */
  etiquette?: string;
  /** Ce sur quoi porte l'alerte, quand une règle en donne plusieurs (un malt, un palier, un chiffre du style). */
  sujet?: string;
  /** Un fermentescible que l'alerte propose d'ajouter, et combien : le bouton « Ajouter » (ticket n° 104). */
  ajout?: AjoutPropose;
}

/** Un ajout proposé par une alerte : le nom de l'entrée du catalogue, et sa masse en kilogrammes. */
export interface AjoutPropose { nom: string; kg: number }

/** Un seuil réglable : sa clé, son libellé, son unité, sa valeur par défaut et ses bornes. */
export interface Seuil { cle: string; nom: string; unite: string; valeur: number; min: number; max: number; decimales: number }

export interface Regle {
  id: string;
  nom: string;
  groupe: Groupe;
  explication: string;
  seuils: Seuil[];
  /** `s` : la valeur de chaque seuil, réglée ou par défaut. */
  tester: (r: RecetteBeerJson, a: Analyse, s: Record<string, number>) => Omit<Alerte, "regle">[];
}

const seuil = (cle: string, nom: string, unite: string, valeur: number, min: number, max: number, decimales = 0): Seuil => ({ cle, nom, unite, valeur, min, max, decimales });
const AU_DELA = "À vérifier au-delà de";

const part = (x: number, total: number) => (total > 0 ? (100 * x) / total : 0);
const somme = (l: number[]) => l.reduce((s, v) => s + v, 0);
const pc = (v: number, d = 0) => `${formaterNombre(v, d)} %`;
const degres = (v: number) => `${formaterNombre(v, 0)} °C`;

/** Les fermentescibles en masse, avec ce qu'on sait d'eux. */
function fermentescibles(r: RecetteBeerJson) {
  return lireFermentescibles(r).map((f) => ({ ...f, profil: profilFermentescible(f.ajout) }));
}

// ── Les balles de riz (ticket n° 104) ────────────────────────────────────────────────────────────────────────────
/** Le nom des balles de riz au catalogue, celui qu'écrit le bouton « Ajouter ». */
export const BALLES_DE_RIZ = "Balles de riz";
/** Les fournisseurs conseillent 2 à 5 % du grain, au plus 5 % ; les brasseurs, environ 10 % des grains sans enveloppe. */
const BALLES_PAR_GRAIN_SANS_ENVELOPPE = 0.1;
const BALLES_AU_PLUS = 0.05;

/** Une masse de balles de riz à peser : au centième de kilogramme sous le kilogramme, au dixième au-delà. */
const arrondirBalles = (kg: number): number => (kg >= 1 ? Math.round(kg * 10) / 10 : Math.round(kg * 100) / 100);
/** Cette masse, comme elle se pèse : « 4,6 kg », « 300 g ». */
export const formaterBalles = (kg: number): string => (kg >= 1 ? `${formaterNombre(kg, 1)}\u00a0kg` : `${formaterNombre(kg * 1000, 0)}\u00a0g`);

/**
 * Ce que l'alerte « Grain sans enveloppe » sait des grains empâtés, à l'empâtage : le grain et la part d'avoine, de blé et
 * de seigle se comptent sans les balles de riz, pour qu'en ajouter ne fasse pas baisser cette part ; la proposition vaut
 * 10 % des grains sans enveloppe, sans dépasser 5 % du grain, moins les balles de riz déjà empâtées (`complement`, 0
 * quand il y en a assez).
 */
export function ballesDeRiz(r: RecetteBeerJson): { grainKg: number; part: number; dejaKg: number; complement: number } {
  const grains = fermentescibles(r).filter((f) => f.empate && f.moment.etape === "empatage");
  const autres = grains.filter((f) => !f.profil.ballesDeRiz);
  const grainKg = somme(autres.map((f) => f.kg));
  const sansEnv = somme(autres.filter((f) => f.profil.sansEnveloppe).map((f) => f.kg));
  const dejaKg = somme(grains.filter((f) => f.profil.ballesDeRiz).map((f) => f.kg));
  const cible = Math.min(BALLES_PAR_GRAIN_SANS_ENVELOPPE * sansEnv, BALLES_AU_PLUS * grainKg);
  return { grainKg, part: part(sansEnv, grainKg), dejaKg, complement: Math.max(0, arrondirBalles(cible - dejaKg)) };
}

export const REGLES: Regle[] = [
  {
    id: "malt-max", nom: "Un malt au-dessus de son taux conseillé", groupe: "Grain",
    explication: "Chaque fermentescible du catalogue porte le taux d’incorporation maximal conseillé par le malteur (fiche technique). Au-delà : goût brûlé ou âcre, astringence, filtration difficile.",
    seuils: [seuil("marge", "À corriger au-delà de", "× le taux conseillé", 1.5, 1, 5, 1)],
    tester: (r, _a, s) => {
      const fs = fermentescibles(r), total = somme(fs.map((f) => f.kg));
      return fs.flatMap((f) => {
        const max = f.profil.max, p = part(f.kg, total);
        if (max === null || max >= 100 || p <= max + 0.05) return [];
        const cible = ((max / 100) * (total - f.kg)) / (1 - max / 100);
        return [{
          sujet: f.ajout.name,
          niveau: p > max * s.marge! ? "mauvais" as const : "attente" as const,
          titre: `${f.ajout.name} : ${pc(p, 1)} du grain`,
          detail: `Taux conseillé par le malteur : ${pc(max)} au plus.`,
          conseil: `Ramener à ${formaterMasse(cible)} pour revenir à ${pc(max)}.`,
        }];
      });
    },
  },
  {
    id: "torrefies", nom: "Trop de malts torréfiés au total", groupe: "Grain",
    explication: "Chocolat, noir, orge torréfiée, Carafa : au-delà d’environ 10 % du grain, l’amertume torréfiée et l’acidité prennent le dessus, même dans un stout.",
    seuils: [seuil("max", AU_DELA, "% du grain", 10, 0, 100)],
    tester: (r, _a, s) => {
      const fs = fermentescibles(r), p = part(somme(fs.filter((f) => f.profil.groupe === "roasted").map((f) => f.kg)), somme(fs.map((f) => f.kg)));
      return p > s.max! ? [{ niveau: "attente", titre: `Malts torréfiés : ${pc(p, 1)} du grain`, detail: `Au-delà de ${pc(s.max!)}, le torréfié devient âcre.` }] : [];
    },
  },
  {
    id: "crystal", nom: "Trop de malts caramel (crystal)", groupe: "Grain",
    explication: "Les malts crystal apportent sucres non fermentescibles et goût de caramel. Au-delà de 15 à 20 %, la bière devient lourde et sucrée.",
    seuils: [seuil("max", AU_DELA, "% du grain", 15, 0, 100)],
    tester: (r, _a, s) => {
      const fs = fermentescibles(r), p = part(somme(fs.filter((f) => f.profil.groupe === "caramel").map((f) => f.kg)), somme(fs.map((f) => f.kg)));
      return p > s.max! ? [{ niveau: "attente", titre: `Malts crystal : ${pc(p, 1)} du grain`, detail: `Au-delà de ${pc(s.max!)}, le caramel alourdit la bière.` }] : [];
    },
  },
  {
    id: "sans-enveloppe", nom: "Grain sans enveloppe : filtration difficile", groupe: "Grain",
    explication: "Avoine, blé et seigle n’ont pas d’enveloppe pour faire le lit filtrant. Au-delà d’un tiers du grain, la filtration peut se boucher : balles de riz, filtration lente.",
    seuils: [seuil("max", AU_DELA, "% du grain", 30, 0, 100)],
    tester: (r, _a, s) => {
      const b = ballesDeRiz(r);
      if (b.part <= s.max!) return [];
      const alerte = { niveau: "attente" as const, titre: `Avoine, blé, seigle : ${pc(b.part)} du grain`, detail: "Filtration lente à prévoir." };
      if (b.complement <= 0) return [{ ...alerte, conseil: "Les balles de riz de la recette suffisent : prévoir seulement une filtration lente." }];
      return [{
        ...alerte,
        conseil: `Ajouter ${formaterBalles(b.complement)} de balles de riz${b.dejaKg > 0 ? " de plus" : ""} (${pc(part(b.complement, b.grainKg))} du grain) ou filtrer plus lentement.`,
        ajout: { nom: BALLES_DE_RIZ, kg: b.complement },
      }];
    },
  },
  {
    id: "sucre", nom: "Trop de sucre", groupe: "Grain",
    explication: "Le sucre allège le corps. Au-delà de 20 % des fermentescibles, la bière devient mince et peut prendre un goût de cidre.",
    seuils: [seuil("max", AU_DELA, "% des fermentescibles", 20, 0, 100)],
    tester: (r, _a, s) => {
      const fs = fermentescibles(r), p = part(somme(fs.filter((f) => f.ajout.type === "sugar" || f.ajout.type === "honey").map((f) => f.kg)), somme(fs.map((f) => f.kg)));
      return p > s.max! ? [{ niveau: "attente", titre: `Sucre : ${pc(p)} des fermentescibles`, detail: "Corps mince, goût de cidre possible." }] : [];
    },
  },
  {
    id: "style", nom: "Hors des chiffres du style", groupe: "Style",
    explication: "Compare DI, DF, alcool, amertume et couleur aux plages du style BJCP choisi. Un simple signalement « Hors style » : une recette peut sortir de son style exprès, il n’y a rien à vérifier.",
    seuils: [seuil("tolerance", "Tolérance", "% de la plage", 0, 0, 100)],
    tester: (r, a, s) => {
      const st = styleDe(r);
      if (!st) return [];
      const pl = plagesDe(st), x = a.calcul, out: Omit<Alerte, "regle">[] = [];
      const verifier = (nom: string, v: number, plage: readonly [number, number], f: (v: number) => string) => {
        // La tolérance élargit la plage de chaque côté, en part de sa largeur.
        const marge = ((plage[1] - plage[0]) * s.tolerance!) / 100;
        if (v < plage[0] - marge - 1e-9 || v > plage[1] + marge + 1e-9) {
          out.push({ sujet: nom, niveau: "info", etiquette: "Hors style", titre: `${nom} ${f(v)} : ${v < plage[0] ? "sous le" : "au-dessus du"} style`, detail: `${st.nom} : ${f(plage[0])} à ${f(plage[1])}.` });
        }
      };
      verifier("DI", x.densites.di, pl.di, formaterPlato);
      verifier("DF", x.densites.df, pl.df, formaterPlato);
      verifier("Alcool", x.densites.alcool, pl.abv, (v) => pc(v, 1));
      verifier("Amertume", x.amertume.ibu, pl.ibu, (v) => `${formaterNombre(v, 0)} IBU`);
      verifier("Couleur", x.couleur.ebc, pl.ebc, (v) => formaterCouleur(v, a.uniteCouleur));
      return out;
    },
  },
  {
    id: "cuve-empatage", nom: "Cuve d’empâtage trop pleine", groupe: "Matériel",
    explication: "Volume de la maische (eau + grain) comparé au volume utile de la cuve d’empâtage-filtration du matériel choisi.",
    seuils: [seuil("max", AU_DELA, "% du volume utile", 95, 50, 100)],
    tester: (_r, a, s) => {
      const v = a.calcul.volumes, max = a.materiel?.volumeCuveEmpatage;
      if (!v || !max || v.grainKg <= 0) return [];
      const p = part(v.maische, max);
      if (p > 100) return [{ niveau: "mauvais", titre: `Maische : ${formaterLitres(v.maische)} pour une cuve de ${formaterLitres(max)}`, detail: "La cuve d’empâtage déborde.", conseil: "Épaissir l’empâtage, réduire le volume ou brasser en deux fois." }];
      return p > s.max! ? [{ niveau: "attente", titre: `Cuve d’empâtage pleine à ${pc(p)}`, detail: `${formaterLitres(v.maische)} de maische pour ${formaterLitres(max)}.` }] : [];
    },
  },
  {
    id: "chaudiere", nom: "Chaudière trop pleine", groupe: "Matériel",
    explication: "Volume avant ébullition comparé au volume utile de la chaudière.",
    seuils: [seuil("max", AU_DELA, "% du volume utile", 95, 50, 100)],
    tester: (_r, a, s) => {
      const v = a.calcul.volumes, max = a.materiel?.volumeChaudiere;
      if (!v || !max) return [];
      const p = part(v.avantEbullition, max);
      if (p > 100) return [{ niveau: "mauvais", titre: `Avant ébullition : ${formaterLitres(v.avantEbullition)} pour une chaudière de ${formaterLitres(max)}`, detail: "La chaudière déborde.", conseil: "Réduire le volume ou l’ébullition." }];
      return p > s.max! ? [{ niveau: "attente", titre: `Chaudière pleine à ${pc(p)}`, detail: "Risque de débordement à l’ébullition." }] : [];
    },
  },
  {
    id: "epaisseur", nom: "Empâtage trop épais ou trop liquide", groupe: "Empâtage",
    explication: "Rapport eau / grain. Trop épais : mélange difficile, rendement en baisse. Trop liquide : enzymes diluées, rinçage réduit.",
    seuils: [seuil("min", "Au-dessous de", "L/kg", 2.5, 1, 10, 1), seuil("max", "Au-dessus de", "L/kg", 4.5, 1, 10, 1)],
    tester: (_r, a, s) => {
      const v = a.calcul.volumes;
      if (!v || v.grainKg <= 0) return [];
      return v.rapport < s.min! || v.rapport > s.max! ? [{ niveau: "attente", titre: `Empâtage à ${formaterNombre(v.rapport, 1)} L/kg`, detail: `Plage habituelle : ${formaterNombre(s.min!, 1)} à ${formaterNombre(s.max!, 1)} L/kg.` }] : [];
    },
  },
  {
    id: "rincage", nom: "Pas d’eau de rinçage", groupe: "Empâtage",
    explication: "Si l’eau d’empâtage suffit déjà à remplir la chaudière, il ne reste rien pour rincer le grain : le rendement baisse.",
    seuils: [],
    tester: (_r, a) => {
      const v = a.calcul.volumes;
      if (!v || v.grainKg <= 0) return [];
      return v.eauRincage < 0.05 * v.avantEbullition
        ? [{ niveau: "attente", titre: "Presque pas d’eau de rinçage", detail: `Rinçage : ${formaterLitres(Math.max(0, v.eauRincage))}. Le rendement prévu ne sera pas atteint.`, conseil: "Épaissir l’empâtage." }]
        : [];
    },
  },
  {
    id: "saccharification", nom: "Température de saccharification inhabituelle", groupe: "Empâtage",
    explication: "Entre 62 et 72 °C, les amylases travaillent. En dehors, la conversion est incomplète.",
    seuils: [seuil("min", "Au-dessous de", "°C", 62, 40, 80), seuil("max", "Au-dessus de", "°C", 72, 40, 80)],
    tester: (r, _a, s) => {
      const paliers = paliersDe(r).map((x) => x.palier);
      const nommes = paliers.filter((p) => /sacchar|conversion/i.test(p.name));
      const vises = nommes.length ? nommes : paliers.length === 1 ? paliers : [];
      return vises.flatMap((p) => {
        const t = toCelsius(p.step_temperature);
        return t < s.min! || t > s.max! ? [{ sujet: p.name, niveau: "attente" as const, titre: `${p.name} à ${degres(t)}`, detail: `Plage habituelle : ${formaterNombre(s.min!, 0)} à ${degres(s.max!)}.` }] : [];
      });
    },
  },
  {
    id: "dms", nom: "Ébullition courte avec beaucoup de Pilsner", groupe: "Ébullition",
    explication: "Le malt Pilsner libère un précurseur du DMS (goût de maïs cuit) qu’une ébullition franche de 60 à 90 minutes chasse.",
    seuils: [seuil("part", "Part de Pilsner au-delà de", "%", 50, 0, 100), seuil("duree", "Ébullition de moins de", "min", 60, 0, 180)],
    tester: (r, _a, s) => {
      const fs = fermentescibles(r), p = part(somme(fs.filter((f) => f.profil.pilsner).map((f) => f.kg)), somme(fs.map((f) => f.kg)));
      const duree = dureeEbullition(r);
      return p > s.part! && duree < s.duree!
        ? [{ niveau: "attente", titre: `Ébullition de ${formaterNombre(duree, 0)} min avec ${pc(p)} de Pilsner`, detail: "Risque de DMS (goût de maïs cuit).", conseil: `Bouillir au moins ${formaterNombre(s.duree!, 0)} minutes.` }]
        : [];
    },
  },
  {
    id: "hopstand-ebullition", nom: "Hopstand au-dessus du point d’ébullition", groupe: "Ébullition",
    explication: "Le moût ne dépasse pas son point d’ébullition (Réglages › Avancé) : un hopstand plus chaud ne peut pas se tenir. En altitude, il est sous 100 °C.",
    seuils: [],
    tester: (r, a) => {
      const pe = a.pointEbullition, deg = (t: number) => `${formaterNombre(t, Number.isInteger(t) ? 0 : 1)}\u00a0°C`;
      const chauds = new Set<number>();
      for (const h of r.ingredients.hop_additions ?? []) {
        const m = momentAjout(r, h.timing, { houblon: true });
        if (m.etape === "hopstand" && m.temperature > pe + 1e-9) chauds.add(m.temperature);
      }
      return [...chauds].sort((x, y) => y - x).map((t) => ({
        sujet: deg(t), niveau: "attente" as const,
        titre: `Hopstand à ${deg(t)} : au-dessus du point d’ébullition`,
        detail: `Votre moût bout à ${deg(pe)}.`,
        conseil: `Descendre le hopstand à ${deg(Math.floor(pe))} au plus.`,
      }));
    },
  },
  {
    id: "houblonnage", nom: "Houblonnage à cru très fort", groupe: "Fermentation",
    explication: "Au-delà d’environ 15 g/L, le houblon donne des notes végétales et relance la fermentation (hop creep) : surveiller la DF.",
    seuils: [seuil("max", AU_DELA, "g/L", 15, 0, 100)],
    tester: (r, _a, s) => {
      const g = somme((r.ingredients.hop_additions ?? []).filter((h) => momentAjout(r, h.timing, { houblon: true }).etape === "fermentation" && isMass(h.amount)).map((h) => toGrams(h.amount as never)));
      const gl = g / toLiters(r.batch_size);
      return gl > s.max! ? [{ niveau: "attente", titre: `Houblonnage à cru : ${formaterNombre(gl, 1)} g/L`, detail: "Notes végétales et reprise de fermentation possibles." }] : [];
    },
  },
  {
    id: "levure-alcool", nom: "Alcool au-delà de ce que supporte la levure", groupe: "Fermentation",
    explication: "Chaque levure a une tolérance à l’alcool (fiche du fabricant). Au-delà, la fermentation s’arrête avant la DF prévue.",
    seuils: [],
    tester: (r, a) => {
      const l = r.ingredients.culture_additions?.[0];
      const cat = l ? levureDuCatalogue(l) : undefined;
      const max = (l as { alcohol_tolerance?: { value: number } } | undefined)?.alcohol_tolerance?.value ?? cat?.alcohol_tolerance?.value;
      const abv = a.calcul.densites.alcool;
      return l && max !== undefined && abv > max
        ? [{ niveau: "attente", titre: `${pc(abv, 1)} pour une levure qui tolère ${pc(max)}`, detail: "La fermentation risque de s’arrêter trop tôt." }]
        : [];
    },
  },
  {
    id: "ph", nom: "pH d’empâtage hors de la plage", groupe: "Eau",
    explication: "Les enzymes de l’empâtage travaillent le mieux entre 5,2 et 5,6 (mesuré à température ambiante). Au-dessus : extraction de tanins, rendement en baisse ; au-dessous : goût acide.",
    seuils: [seuil("min", "Au-dessous de", "pH", 5.2, 4, 7, 1), seuil("max", "Au-dessus de", "pH", 5.6, 4, 7, 1)],
    tester: (_r, a, s) => {
      const ph = a.eau?.resultat.ph;
      if (ph === null || ph === undefined) return [];
      if (ph > s.max!) return [{ niveau: "attente", titre: `pH d’empâtage estimé à ${formaterNombre(ph, 2)}`, detail: `Au-dessus de ${formaterNombre(s.max!, 1)}.`, conseil: "Plus d’acide dans l’eau d’empâtage." }];
      if (ph < s.min!) return [{ niveau: "attente", titre: `pH d’empâtage estimé à ${formaterNombre(ph, 2)}`, detail: `Au-dessous de ${formaterNombre(s.min!, 1)}.`, conseil: "Moins d’acide, ou un peu de bicarbonate." }];
      return [];
    },
  },
  {
    id: "fermentation", nom: "Température hors de la plage de la levure", groupe: "Fermentation",
    explication: "Chaque levure a sa plage de température (fiche du fabricant). En dehors : esters, alcools supérieurs, ou fermentation qui traîne.",
    seuils: [],
    tester: (r) => {
      const l = r.ingredients.culture_additions?.[0];
      if (!l) return [];
      const lu = (l as { temperature_range?: { minimum?: { unit: "C" | "F"; value: number }; maximum?: { unit: "C" | "F"; value: number } } }).temperature_range;
      const cat = levureDuCatalogue(l);
      const tmin = lu?.minimum ? toCelsius(lu.minimum) : cat?.temperature_range?.minimum.value;
      const tmax = lu?.maximum ? toCelsius(lu.maximum) : cat?.temperature_range?.maximum.value;
      if (tmin === undefined || tmax === undefined) return [];
      return (r.fermentation?.fermentation_steps ?? [])
        .filter((e) => /ferment|primaire|primary/i.test(e.name) && e.start_temperature)
        .flatMap((e) => {
          const t = toCelsius(e.start_temperature!);
          return t < tmin || t > tmax ? [{ sujet: e.name, niveau: "attente" as const, titre: `${e.name} à ${degres(t)}`, detail: `${l.name} : ${formaterNombre(tmin, 0)} à ${degres(tmax)}.` }] : [];
        });
    },
  },
  {
    id: "incomplete", nom: "Recette incomplète", groupe: "Recette",
    explication: "Sans fermentescible ou sans levure, la recette ne peut pas être brassée.",
    seuils: [],
    tester: (r) => {
      const out: Omit<Alerte, "regle">[] = [];
      if (!r.ingredients.fermentable_additions.length) out.push({ sujet: "fermentescible", niveau: "mauvais", titre: "Aucun fermentescible", detail: "Ajoutez au moins un malt." });
      if (!r.ingredients.culture_additions?.length) out.push({ sujet: "levure", niveau: "mauvais", titre: "Aucune levure", detail: "Choisissez une levure." });
      if (!r.style) out.push({ sujet: "style", niveau: "info", titre: "Pas de style", detail: "Sans style, pas de comparaison des chiffres." });
      return out;
    },
  },
];

const ORDRE: Record<Niveau, number> = { mauvais: 0, attente: 1, info: 2 };

/** La valeur de chaque seuil d'une règle : réglée (dans ses bornes), sinon par défaut. */
export function seuilsDe(regle: Regle, reglages: ReglagesAlertes = {}): Record<string, number> {
  const regles = reglages[regle.id]?.seuils ?? {};
  return Object.fromEntries(regle.seuils.map((x) => {
    const v = regles[x.cle];
    return [x.cle, typeof v === "number" && Number.isFinite(v) ? Math.min(x.max, Math.max(x.min, v)) : x.valeur];
  }));
}
export const regleActive = (regle: Regle, reglages: ReglagesAlertes = {}): boolean => reglages[regle.id]?.actif !== false;

/**
 * Les points d'attention d'une recette, du plus grave au plus léger ; les règles désactivées ne disent rien. Les
 * réglages viennent de l'analyse (son contexte), sauf s'ils sont donnés.
 */
export function alertesDe(r: RecetteBeerJson, a: Analyse, reglages: ReglagesAlertes = a.alertes): Alerte[] {
  return REGLES.filter((regle) => regleActive(regle, reglages))
    .flatMap((regle) => regle.tester(r, a, seuilsDe(regle, reglages)).map((x) => ({ ...x, regle: regle.id })))
    .sort((x, y) => ORDRE[x.niveau] - ORDRE[y.niveau]);
}

/**
 * Les points d'attention d'une recette, à partir des réglages (seuils et règles désactivées compris) : ceux de la fiche,
 * et ceux que compte la carte de la liste (`badgesCarte`), pour qu'elles disent toujours le même nombre.
 */
export const pointsDAttention = (r: RecetteBeerJson, contexte: Contexte = {}): Alerte[] => alertesDe(r, analyserRecette(r, contexte));

/**
 * Les alertes que `apres` a en plus de `avant` : ce que l'ajout d'un ingrédient ferait apparaître. Une alerte se
 * reconnaît à sa règle et à son sujet, pas à son titre, dont les chiffres bougent à chaque ajout.
 */
export function nouvellesAlertes(avant: Alerte[], apres: Alerte[]): Alerte[] {
  const cle = (x: Alerte) => `${x.regle}|${x.sujet ?? ""}`;
  const deja = new Set(avant.map(cle));
  return apres.filter((x) => !deja.has(cle(x)));
}

/** Le résumé des badges : « 1 à corriger », « 2 à vérifier », « 3 signalements ». */
export function resumeAlertes(a: Alerte[]): { niveau: Niveau; texte: string }[] {
  const n = (niv: Niveau) => a.filter((x) => x.niveau === niv).length;
  return ([["mauvais", "à corriger"], ["attente", "à vérifier"], ["info", "signalement"]] as const)
    .filter(([niv]) => n(niv) > 0)
    .map(([niv, t]) => ({ niveau: niv, texte: `${n(niv)} ${t}${niv === "info" && n(niv) > 1 ? "s" : ""}` }));
}

export const regleDe = (id: string): Regle | undefined => REGLES.find((r) => r.id === id);
