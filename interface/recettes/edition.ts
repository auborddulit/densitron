// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les modifications qu'on fait à une recette dans l'éditeur. Chacune prend une recette BeerJSON et en rend une
// nouvelle, sans toucher à l'ancienne : l'éditeur garde ainsi l'original intact jusqu'à « Enregistrer », et sait dire
// s'il y a quelque chose à perdre. Tout ce qui s'écrit reste du BeerJSON 1.0 valide.
//
// Les moments d'ajout passent par `ajouts.ts` : après chaque changement de moment, les étapes d'ébullition (montée en
// température, ébullition, un hopstand par température) se recomposent, et chaque ajout y renvoie de nouveau.
// Les renvois aux étapes de l'empâtage (sels et acide de l'eau de rinçage, malt ou houblon importé) ne dépendent pas de
// l'ébullition : ils restent tels quels.

import { isMass, isVolume, toCelsius, toLiters } from "#adapters";
import type { AjoutDivers, AjoutFermentescible, AjoutHoublon, EtapeFermentation, Moment, RecetteBeerJson } from "./beerjson.ts";
import { dureeEbullition, etapesEbullition, momentAjout, timingDe, type MomentAjout } from "./ajouts.ts";
import type { DiversCatalogue, FermentescibleCatalogue, HoublonCatalogue, LevureCatalogue, TypeFermentescible } from "./catalogue.ts";
import { STYLES, styleBeerJson } from "./styles.ts";

export type Modification = (r: RecetteBeerJson) => RecetteBeerJson;

const copie = (r: RecetteBeerJson): RecetteBeerJson => structuredClone(r);
const arrondi = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
const min = (v: number) => ({ unit: "min" as const, value: Math.round(v) });
const c = (v: number) => ({ unit: "C" as const, value: arrondi(v, 1) });
const jours = (v: number) => ({ unit: "day" as const, value: Math.round(v) });

// ── Moments ───────────────────────────────────────────────────────────────────────────────────────────────────────
interface Moments { fermentescibles: MomentAjout[]; houblons: MomentAjout[]; divers: (MomentAjout | null)[] }

/** Lit le moment de chaque ajout, laisse `changer` en modifier, puis réécrit les étapes d'ébullition et les timings. */
function avecMoments(r: RecetteBeerJson, changer: (m: Moments) => void = () => {}, duree = dureeEbullition(r)): RecetteBeerJson {
  const x = copie(r);
  const ing = x.ingredients;
  const m: Moments = {
    fermentescibles: ing.fermentable_additions.map((f) => momentAjout(r, f.timing, { grain: f.type === "grain" })),
    houblons: (ing.hop_additions ?? []).map((h) => momentAjout(r, h.timing, { houblon: true })),
    divers: (ing.miscellaneous_additions ?? []).map((d) => (d.timing ? momentAjout(r, d.timing) : null)),
  };
  changer(m);
  const tous = [...m.fermentescibles, ...m.houblons, ...m.divers.filter((d): d is MomentAjout => d !== null)];
  const etapes = etapesEbullition(duree, tous);
  x.boil = { ...x.boil, boil_time: min(duree), boil_steps: etapes };
  ing.fermentable_additions = ing.fermentable_additions.map((f, i) => ({ ...f, timing: gardeLePalier(timingDe(m.fermentescibles[i]!, etapes), f.timing) }));
  if (ing.hop_additions) ing.hop_additions = ing.hop_additions.map((h, i) => ({ ...h, timing: gardeLePalier(timingDe(m.houblons[i]!, etapes), h.timing) }));
  if (ing.miscellaneous_additions) {
    ing.miscellaneous_additions = ing.miscellaneous_additions.map((d, i) => {
      const mo = m.divers[i];
      const { timing: ancien, ...reste } = d;
      if (!mo) return reste;
      return { ...reste, timing: gardeLePalier(timingDe(mo, etapes), ancien) };
    });
  }
  return x;
}

/**
 * Un ajout de l'empâtage qui y reste garde son renvoi à une étape de l'empâtage : le moment lu n'en dit rien. C'est lui
 * qui met un sel ou l'acide dans l'eau de rinçage (étape « Rinçage », `traitement.ts`, ticket n° 45) ; un malt ou un
 * houblon importé peut aussi renvoyer à un palier, que Densitron garde sans l'écrire de lui-même (ticket n° 70).
 */
function gardeLePalier(timing: Moment, ancien: Moment | undefined): Moment {
  if (timing.use === "add_to_mash" && ancien?.use === "add_to_mash" && ancien.step !== undefined) timing.step = ancien.step;
  return timing;
}

// ── Général ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const changerNom = (nom: string): Modification => (r) => ({ ...copie(r), name: nom });

/** `code` : un style de `STYLES`, ou null pour « sans style ». */
export const changerStyle = (code: string | null): Modification => (r) => {
  const x = copie(r);
  const st = code ? STYLES.find((s) => s.code === code) : undefined;
  if (st) x.style = styleBeerJson(st);
  else delete x.style;
  return x;
};

export const changerVolume = (litres: number): Modification => (r) => ({ ...copie(r), batch_size: { unit: "l", value: arrondi(litres, 1) } });

export const changerRendement = (pourcent: number): Modification => (r) => {
  const x = copie(r);
  x.efficiency = { ...x.efficiency, brewhouse: { unit: "%", value: arrondi(pourcent, 1) } };
  return x;
};

export const changerEbullition = (minutes: number): Modification => (r) => avecMoments(r, () => {}, Math.round(minutes));

// ── Fermentescibles ───────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Le moment habituel de chaque genre. Un sucre s'ajoute 15 minutes avant la fin de l'ébullition, partout : choisi dans
 * le catalogue, saisi à la main, importé (`MINUTES_DU_SUCRE`, ticket n° 39). Une recette déjà enregistrée garde le sien.
 */
export const MINUTES_DU_SUCRE = 15;
const MOMENT_PAR_TYPE: Record<TypeFermentescible, MomentAjout> = {
  grain: { etape: "empatage" },
  other: { etape: "empatage" },
  sugar: { etape: "ebullition", minutesAvantFin: MINUTES_DU_SUCRE },
  extract: { etape: "ebullition", minutesAvantFin: 60 },
  "dry extract": { etape: "ebullition", minutesAvantFin: 60 },
  honey: { etape: "ebullition", minutesAvantFin: 0 },
  fruit: { etape: "fermentation", declencheur: { type: "jour", jour: 3 } },
  juice: { etape: "fermentation", declencheur: { type: "jour", jour: 3 } },
};

/**
 * Le moment habituel d'un genre, celui du catalogue, dans une ébullition de `duree` minutes : un ajout prévu plus tôt
 * que son début y entre à son début. L'import le donne à un fermentescible sans moment (ticket n° 82).
 */
export function momentHabituel(genre: TypeFermentescible, duree: number): MomentAjout {
  const m = MOMENT_PAR_TYPE[genre];
  return m.etape === "ebullition" ? { ...m, minutesAvantFin: Math.min(m.minutesAvantFin, duree) } : structuredClone(m);
}

/** Ce qu'il faut pour ajouter un fermentescible : une entrée du catalogue, ou un fermentescible saisi à la main. */
export type NouveauFermentescible = Pick<FermentescibleCatalogue, "name" | "type" | "color" | "yield"> & Partial<Pick<FermentescibleCatalogue, "grain_group">>;

export const ajouterFermentescible = (f: NouveauFermentescible, kg: number): Modification => (r) => {
  const ajout: AjoutFermentescible = {
    name: f.name, type: f.type, ...(f.grain_group ? { grain_group: f.grain_group } : {}),
    color: f.color, yield: f.yield, amount: { unit: "kg", value: arrondi(kg, 3) },
  } as AjoutFermentescible;
  const x = copie(r);
  x.ingredients.fermentable_additions = [...x.ingredients.fermentable_additions, ajout];
  return avecMoments(x, (m) => { m.fermentescibles[m.fermentescibles.length - 1] = MOMENT_PAR_TYPE[f.type]; });
};

/** Le genre d'un fermentescible : son `type` BeerJSON. Une saisie à la main part d'un grain. */
export type GenreFermentescible = TypeFermentescible;
export const GENRE_PAR_DEFAUT: GenreFermentescible = "grain";

/** Un fermentescible saisi à la main : son nom, son genre, sa couleur (EBC) et son rendement (%). */
export const fermentescibleSaisi = (nom: string, genre: GenreFermentescible, ebc: number, rendement: number): NouveauFermentescible => ({
  name: nom, type: genre, color: { unit: "EBC", value: ebc }, yield: { fine_grind: { unit: "%", value: rendement } },
});

/**
 * Les valeurs de départ d'un fermentescible saisi à la main, selon son genre (ticket n° 82) : la valeur du milieu de
 * chaque genre au catalogue, arrondie, sauf le sucre ; le jus, absent du catalogue, prend celles du fruit.
 */
export const VALEURS_DE_DEPART: Record<GenreFermentescible, { ebc: number; rendement: number }> = {
  grain: { ebc: 10, rendement: 78 },
  other: { ebc: 2, rendement: 70 },
  sugar: { ebc: 0, rendement: 100 },
  extract: { ebc: 10, rendement: 78 },
  "dry extract": { ebc: 15, rendement: 95 },
  honey: { ebc: 4, rendement: 76 },
  fruit: { ebc: 10, rendement: 10 },
  juice: { ebc: 10, rendement: 10 },
};

/**
 * La saisie à la main d'un fermentescible, en cours : son genre, sa couleur (EBC) et son rendement (%), et ce qu'on a
 * modifié soi-même. Changer de genre remplace la couleur et le rendement par ceux du nouveau genre, sauf ceux qu'on a
 * modifiés ; tout reste modifiable.
 */
export interface SaisieFermentescible { genre: GenreFermentescible; ebc: number; rendement: number; ebcAMain: boolean; rendementAMain: boolean }

export const saisieDeDepart = (genre: GenreFermentescible = GENRE_PAR_DEFAUT): SaisieFermentescible =>
  ({ genre, ...VALEURS_DE_DEPART[genre], ebcAMain: false, rendementAMain: false });

export const saisieAvecGenre = (s: SaisieFermentescible, genre: GenreFermentescible): SaisieFermentescible => ({
  ...s, genre,
  ebc: s.ebcAMain ? s.ebc : VALEURS_DE_DEPART[genre].ebc,
  rendement: s.rendementAMain ? s.rendement : VALEURS_DE_DEPART[genre].rendement,
});
export const saisieAvecCouleur = (s: SaisieFermentescible, ebc: number): SaisieFermentescible => ({ ...s, ebc, ebcAMain: true });
export const saisieAvecRendement = (s: SaisieFermentescible, rendement: number): SaisieFermentescible => ({ ...s, rendement, rendementAMain: true });

/**
 * Change le genre d'un fermentescible (ticket n° 39) : il prend le moment habituel de son nouveau genre, et les calculs
 * suivent (seuls les grains et les « flocons et autres » passent par l'empâtage et son rendement). Le groupe de grain
 * (`grain_group`) ne vaut que pour un grain : il s'en va avec lui. Le même genre ne change rien.
 */
export const changerGenreFermentescible = (i: number, genre: GenreFermentescible): Modification => (r) => {
  const x = copie(r);
  const f = x.ingredients.fermentable_additions[i];
  if (!f || f.type === genre) return x;
  f.type = genre;
  if (genre !== "grain") delete (f as { grain_group?: unknown }).grain_group;
  return avecMoments(x, (m) => { m.fermentescibles[i] = MOMENT_PAR_TYPE[genre]; });
};

export const changerQuantiteFermentescible = (i: number, kg: number): Modification => (r) => {
  const x = copie(r);
  const f = x.ingredients.fermentable_additions[i];
  if (f) f.amount = isMass(f.amount) ? { unit: "kg", value: arrondi(kg, 3) } : { unit: "l", value: arrondi(kg, 3) };
  return x;
};

export const retirerFermentescible = (i: number): Modification => (r) => {
  const x = copie(r);
  x.ingredients.fermentable_additions = x.ingredients.fermentable_additions.filter((_, k) => k !== i);
  return avecMoments(x);
};

/** Remet à sa place un fermentescible retiré, avec sa quantité et son moment (« Annuler » de l'annonce, ticket n° 31). */
export const remettreFermentescible = (i: number, ajout: AjoutFermentescible, moment: MomentAjout): Modification => (r) => {
  const x = copie(r);
  const liste = x.ingredients.fermentable_additions;
  const ou = Math.min(Math.max(i, 0), liste.length);
  x.ingredients.fermentable_additions = [...liste.slice(0, ou), structuredClone(ajout), ...liste.slice(ou)];
  return avecMoments(x, (m) => { m.fermentescibles[ou] = moment; });
};

export const changerMomentFermentescible = (i: number, moment: MomentAjout): Modification => (r) => avecMoments(r, (m) => { m.fermentescibles[i] = moment; });

// ── Houblons ──────────────────────────────────────────────────────────────────────────────────────────────────────
export type NouveauHoublon = Pick<HoublonCatalogue, "name" | "alpha_acid"> & Partial<Pick<HoublonCatalogue, "origin" | "form">>;

export const ajouterHoublon = (h: NouveauHoublon, grammes: number): Modification => (r) => {
  const ajout = {
    name: h.name, alpha_acid: h.alpha_acid, ...(h.origin ? { origin: h.origin } : {}), ...(h.form ? { form: h.form } : {}),
    amount: { unit: "g", value: arrondi(grammes, 1) }, timing: { use: "add_to_boil" },
  } as AjoutHoublon;
  const x = copie(r);
  x.ingredients.hop_additions = [...(x.ingredients.hop_additions ?? []), ajout];
  return avecMoments(x, (m) => { m.houblons[m.houblons.length - 1] = { etape: "ebullition", minutesAvantFin: 10 }; });
};

export const changerQuantiteHoublon = (i: number, grammes: number): Modification => (r) => {
  const x = copie(r);
  const h = x.ingredients.hop_additions?.[i];
  if (h) h.amount = { unit: "g", value: arrondi(grammes, 1) };
  return x;
};

export const changerAlphaHoublon = (i: number, pourcent: number): Modification => (r) => {
  const x = copie(r);
  const h = x.ingredients.hop_additions?.[i];
  if (h) h.alpha_acid = { unit: "%", value: arrondi(pourcent, 2) };
  return x;
};

export const retirerHoublon = (i: number): Modification => (r) => {
  const x = copie(r);
  x.ingredients.hop_additions = (x.ingredients.hop_additions ?? []).filter((_, k) => k !== i);
  return avecMoments(x);
};

/** Remet à sa place un houblon retiré, avec ses grammes, ses acides alpha et son moment (« Annuler » de l'annonce). */
export const remettreHoublon = (i: number, ajout: AjoutHoublon, moment: MomentAjout): Modification => (r) => {
  const x = copie(r);
  const liste = x.ingredients.hop_additions ?? [];
  const ou = Math.min(Math.max(i, 0), liste.length);
  x.ingredients.hop_additions = [...liste.slice(0, ou), structuredClone(ajout), ...liste.slice(ou)];
  return avecMoments(x, (m) => { m.houblons[ou] = moment; });
};

export const changerMomentHoublon = (i: number, moment: MomentAjout): Modification => (r) => avecMoments(r, (m) => { m.houblons[i] = moment; });

// ── Divers ────────────────────────────────────────────────────────────────────────────────────────────────────────
const MOMENT_DIVERS: Record<DiversCatalogue["moment"], MomentAjout> = {
  empatage: { etape: "empatage" },
  ebullition: { etape: "ebullition", minutesAvantFin: 10 },
  fermentation: { etape: "fermentation", declencheur: { type: "jour", jour: 3 } },
  conditionnement: { etape: "conditionnement" },
};

export const ajouterDivers = (d: Pick<DiversCatalogue, "name" | "type"> & { moment?: DiversCatalogue["moment"] }, grammes: number): Modification => (r) => {
  const ajout = { name: d.name, type: d.type, amount: { unit: "g", value: arrondi(grammes, 1) }, timing: { use: "add_to_boil" } } as AjoutDivers;
  const x = copie(r);
  x.ingredients.miscellaneous_additions = [...(x.ingredients.miscellaneous_additions ?? []), ajout];
  return avecMoments(x, (m) => { m.divers[m.divers.length - 1] = MOMENT_DIVERS[d.moment ?? "ebullition"]; });
};

/** La quantité d'un divers, dans l'unité qu'il a déjà : grammes pour une masse, millilitres pour un volume, nombre sinon. */
export const changerQuantiteDivers = (i: number, valeur: number): Modification => (r) => {
  const x = copie(r);
  const d = x.ingredients.miscellaneous_additions?.[i];
  if (d) {
    const a = d.amount as { unit: string; value: number };
    d.amount = (isMass(a as never) ? { unit: "g", value: arrondi(valeur, 1) } : isVolume(a as never) ? { unit: "ml", value: arrondi(valeur, 1) } : { unit: a.unit, value: arrondi(valeur, 2) }) as AjoutDivers["amount"];
  }
  return x;
};

export const retirerDivers = (i: number): Modification => (r) => {
  const x = copie(r);
  x.ingredients.miscellaneous_additions = (x.ingredients.miscellaneous_additions ?? []).filter((_, k) => k !== i);
  return avecMoments(x);
};

/** Remet un divers retiré à son rang, avec sa quantité et son moment (« Annuler » de l'annonce, ticket n° 32). */
export const remettreDivers = (i: number, ajout: AjoutDivers, moment: MomentAjout | null): Modification => (r) => {
  const x = copie(r);
  const liste = x.ingredients.miscellaneous_additions ?? [];
  const ou = Math.min(Math.max(i, 0), liste.length);
  x.ingredients.miscellaneous_additions = [...liste.slice(0, ou), structuredClone(ajout), ...liste.slice(ou)];
  return avecMoments(x, (m) => { m.divers[ou] = moment; });
};

export const changerMomentDivers = (i: number, moment: MomentAjout): Modification => (r) => avecMoments(r, (m) => { m.divers[i] = moment; });

// ── Levure ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Sachets nécessaires pour le lot : la dose du fabricant (g/hL), arrondie au sachet supérieur. */
export function sachets(l: Pick<LevureCatalogue, "dose">, litres: number): number {
  if (!l.dose) return 1;
  return Math.max(1, Math.ceil(((litres / 100) * l.dose.grammesParHl) / l.dose.sachet - 1e-9));
}

export type NouvelleLevure = Pick<LevureCatalogue, "name" | "type" | "attenuation"> & Partial<Pick<LevureCatalogue, "producer" | "product_id" | "dose" | "form">>;

/** Le type BeerJSON d'une levure : « blé » n'en est pas un, une levure de blé est une ale. */
const typeBeerJson = (t: LevureCatalogue["type"]) => (t === "wheat" ? "ale" : t);

/** Remplace la levure de la recette (une recette Densitron n'en a qu'une). */
export const choisirLevure = (l: NouvelleLevure): Modification => (r) => {
  const x = copie(r);
  const n = l.dose ? sachets({ dose: l.dose }, toLiters(r.batch_size)) : 1;
  x.ingredients.culture_additions = [{
    name: l.name, type: typeBeerJson(l.type), form: l.form ?? "dry",
    ...(l.producer ? { producer: l.producer } : {}), ...(l.product_id ? { product_id: l.product_id } : {}),
    attenuation: l.attenuation, amount: { unit: "pkg", value: n },
  } as NonNullable<RecetteBeerJson["ingredients"]["culture_additions"]>[number]];
  return x;
};

// ── Fermentation, carbonatation, notes ────────────────────────────────────────────────────────────────────────────
const etapesFermentation = (x: RecetteBeerJson): EtapeFermentation[] => {
  x.fermentation ??= { name: "Fermentation", fermentation_steps: [] };
  return x.fermentation.fermentation_steps;
};

export const ajouterEtapeFermentation = (): Modification => (r) => {
  const x = copie(r);
  const e = etapesFermentation(x);
  e.push(e.length === 0 ? { name: "Fermentation", start_temperature: c(19), step_time: jours(7) } : { name: "Garde", start_temperature: c(2), step_time: jours(10) });
  return x;
};

export const changerEtapeFermentation = (i: number, champ: { nom?: string; temperature?: number; jours?: number }): Modification => (r) => {
  const x = copie(r);
  const e = etapesFermentation(x)[i];
  if (e) {
    if (champ.nom !== undefined) e.name = champ.nom;
    if (champ.temperature !== undefined) e.start_temperature = c(champ.temperature);
    if (champ.jours !== undefined) e.step_time = jours(champ.jours);
  }
  return x;
};

export const retirerEtapeFermentation = (i: number): Modification => (r) => {
  const x = copie(r);
  if (x.fermentation) x.fermentation.fermentation_steps = x.fermentation.fermentation_steps.filter((_, k) => k !== i);
  return x;
};

/** Volumes de CO₂ ; zéro retire la carbonatation. */
export const changerCarbonatation = (volumes: number): Modification => (r) => {
  const x = copie(r);
  if (volumes > 0) x.carbonation = arrondi(volumes, 2);
  else delete x.carbonation;
  return x;
};

export const changerNotes = (texte: string): Modification => (r) => {
  const x = copie(r);
  if (texte.trim()) x.notes = texte;
  else delete x.notes;
  return x;
};

// ── Empâtage ──────────────────────────────────────────────────────────────────────────────────────────────────────
// Les indices sont ceux de `mash_steps`. Un palier ajouté ou retiré décale les étapes suivantes : les ajouts qui
// renvoient à une étape de l'empâtage (sels de l'eau de rinçage, malt ou houblon importé) suivent leur étape.

const EMPATAGE_PAR_DEFAUT = (): NonNullable<RecetteBeerJson["mash"]> => ({
  name: "Empâtage",
  grain_temperature: c(18),
  mash_steps: [{ name: "Saccharification", type: "infusion", step_temperature: c(66), step_time: min(60), water_grain_ratio: { unit: "l/kg", value: 3 } }],
});

/**
 * Réécrit les renvois aux étapes de l'empâtage après un ajout ou un retrait : `nouvelIndice(ancien)`, ou -1 s'il a
 * disparu. Ceux des sels et de l'acide, et ceux d'un malt ou d'un houblon importé (ticket n° 70).
 */
function suivreEtapes(x: RecetteBeerJson, nouvelIndice: (ancien: number) => number) {
  const ing = x.ingredients;
  for (const a of [...ing.fermentable_additions, ...(ing.hop_additions ?? []), ...(ing.miscellaneous_additions ?? [])]) {
    if (a.timing?.use === "add_to_mash" && a.timing.step !== undefined) {
      const k = nouvelIndice(a.timing.step - 1);
      if (k < 0) delete a.timing.step;
      else a.timing.step = k + 1;
    }
  }
}

export const creerEmpatage = (): Modification => (r) => (r.mash ? r : { ...copie(r), mash: EMPATAGE_PAR_DEFAUT() });

export const changerTemperatureGrain = (celsius: number): Modification => (r) => {
  const x = copie(r);
  x.mash ??= EMPATAGE_PAR_DEFAUT();
  x.mash.grain_temperature = c(celsius);
  return x;
};

/** Le rapport eau / grain, porté par le premier palier (et retiré des autres). */
export const changerRapportEauGrain = (litresParKg: number): Modification => (r) => {
  const x = copie(r);
  x.mash ??= EMPATAGE_PAR_DEFAUT();
  const paliers = x.mash.mash_steps.filter((p) => p.type !== "sparge");
  paliers.forEach((p, k) => {
    if (k === 0) p.water_grain_ratio = { unit: "l/kg", value: arrondi(litresParKg, 2) };
    else delete p.water_grain_ratio;
  });
  return x;
};

export type TypePalier = "infusion" | "temperature" | "decoction";
export const changerPalier = (indice: number, champ: { nom?: string; type?: TypePalier; temperature?: number; duree?: number }): Modification => (r) => {
  const x = copie(r);
  const p = x.mash?.mash_steps[indice];
  if (p && p.type !== "sparge") {
    if (champ.nom !== undefined) p.name = champ.nom;
    if (champ.type !== undefined) p.type = champ.type;
    if (champ.temperature !== undefined) p.step_temperature = c(champ.temperature);
    if (champ.duree !== undefined) p.step_time = min(champ.duree);
  }
  return x;
};

/** Un palier de plus : avant le mash-out s'il y en a un, sinon après le dernier palier, 4 °C plus chaud, 20 min. */
export const ajouterPalier = (): Modification => (r) => {
  const x = copie(r);
  x.mash ??= EMPATAGE_PAR_DEFAUT();
  const etapes = x.mash.mash_steps;
  const paliers = etapes.map((p, k) => ({ p, k })).filter(({ p }) => p.type !== "sparge");
  const mashOut = paliers.find(({ p }) => /mash.?out|fin d.emp/i.test(p.name));
  const place = mashOut ? mashOut.k : (paliers.at(-1)?.k ?? -1) + 1;
  const avant = paliers.filter(({ k }) => k < place).at(-1)?.p;
  const t = Math.min(78, (avant ? toCelsius(avant.step_temperature) : 62) + 4);
  etapes.splice(place, 0, { name: `Palier ${paliers.length + 1}`, type: "temperature", step_temperature: c(t), step_time: min(20) });
  suivreEtapes(x, (ancien) => (ancien >= place ? ancien + 1 : ancien));
  return x;
};

/** Retire un palier ; le dernier palier ne se retire pas. */
export const retirerPalier = (indice: number): Modification => (r) => {
  const x = copie(r);
  const etapes = x.mash?.mash_steps;
  if (!etapes || etapes[indice]?.type === "sparge" || etapes.filter((p) => p.type !== "sparge").length <= 1) return x;
  const ratio = etapes[indice]!.water_grain_ratio;
  etapes.splice(indice, 1);
  // le rapport eau / grain reste sur le premier palier
  const premier = etapes.find((p) => p.type !== "sparge");
  if (ratio && premier && !premier.water_grain_ratio) premier.water_grain_ratio = ratio;
  suivreEtapes(x, (ancien) => (ancien === indice ? -1 : ancien > indice ? ancien - 1 : ancien));
  return x;
};

// ── Nouvelle recette ──────────────────────────────────────────────────────────────────────────────────────────────
/** Le volume (L) et le rendement (%) d'une recette nouvelle : ceux des réglages, 20 L et 72 % sans eux (ticket n° 57). */
export interface Habitudes { volume: number; rendement: number }

/** Une recette vide, valide au schéma : vos habitudes, un palier de saccharification, une étape de fermentation. */
export function recetteVide(nom = "Nouvelle recette", habitudes: Habitudes = { volume: 20, rendement: 72 }): RecetteBeerJson {
  return {
    name: nom,
    type: "all grain",
    author: "Densitron",
    batch_size: { unit: "l", value: arrondi(habitudes.volume, 1) },
    efficiency: { brewhouse: { unit: "%", value: arrondi(habitudes.rendement, 1) } },
    ingredients: { fermentable_additions: [] },
    mash: {
      name: "Empâtage",
      grain_temperature: c(18),
      mash_steps: [{ name: "Saccharification", type: "infusion", step_temperature: c(66), step_time: min(60), water_grain_ratio: { unit: "l/kg", value: 3 } }],
    },
    boil: { boil_time: min(60), boil_steps: [{ name: "Ébullition", start_temperature: c(100), step_time: min(60) }] },
    fermentation: { name: "Fermentation", fermentation_steps: [{ name: "Fermentation", start_temperature: c(19), step_time: jours(7) }] },
  } as RecetteBeerJson;
}

/** Une copie d'une recette, sous un autre nom. */
export function copierRecette(r: RecetteBeerJson, nom = `${r.name} (copie)`): RecetteBeerJson {
  return { ...copie(r), name: nom };
}

/** Vrai si deux recettes sont identiques : sert à dire s'il y a des modifications à perdre. */
export const memeRecette = (a: RecetteBeerJson, b: RecetteBeerJson): boolean => JSON.stringify(a) === JSON.stringify(b);
