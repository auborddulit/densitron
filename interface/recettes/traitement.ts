// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le traitement de l'eau, écrit dans le fichier de la recette en BeerJSON standard (décidé le 3 décembre 2026) :
//   - l'eau de départ est le premier `water_additions`, avec ses six ions et le volume total d'eau ;
//   - chaque sel et l'acide sont des `miscellaneous_additions` de type « water agent », en g ou en mL ;
//   - ceux de l'eau d'empâtage s'ajoutent à l'empâtage (`add_to_mash`) ; ceux de l'eau de rinçage renvoient, par
//     `timing.step`, à une étape « sparge » de l'empâtage, qui porte le volume de rinçage ;
//   - le pH d'empâtage visé est le `start_ph` du premier palier.
// Le logiciel de brassage reçoit ainsi les sels comme des ingrédients. Un agent de l'eau que Densitron ne reconnaît pas reste un divers.

import { isMass, toGrams, toLiters } from "#adapters";
import type { AjoutDivers, AjoutEau, PalierEmpatage, RecetteBeerJson } from "./beerjson.ts";
import { ACIDES, CONCENTRATIONS_PAR_DEFAUT, SELS, arrondiSel, concentrationDuNom, nomDeLAcide, type Acide, type Ions, type Sel, type Sels, type TraitementEau } from "./eau.ts";
import type { EauDepart } from "./reference.ts";
import { estRincage, paliersDe } from "./volumes.ts";

const cle = (t: string) => t.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Les noms qu'un sel ou un acide porte dans Densitron, Brewtarget, Brewfather ou BeerSmith. */
const NOMS: Record<Sel | Acide, RegExp> = {
  gypse: /gyps|sulfate de calcium|calcium sulfate|caso4/,
  chlorure: /chlorure de calcium|calcium chloride|cacl/,
  epsom: /epsom|sulfate de magnesium|magnesium sulfate|mgso4/,
  sel: /sel de table|table salt|chlorure de sodium|sodium chloride|canning salt|kosher salt|nacl/,
  bicarbonate: /bicarbonate|baking soda|nahco3/,
  craie: /craie|chalk|carbonate de calcium|calcium carbonate|caco3/,
  lactique: /lacti/,
  phosphorique: /phosphor/,
};
const reconnaitre = (nom: string): Sel | Acide | null => {
  const n = cle(nom);
  return (Object.keys(NOMS) as (Sel | Acide)[]).find((k) => NOMS[k].test(n)) ?? null;
};
const estAcide = (k: Sel | Acide): k is Acide => k in ACIDES;

/** Les eaux de départ toujours proposées, en plus de la vôtre : l'osmosée, générique. */
export const EAUX_DE_DEPART: EauDepart[] = [
  { nom: "Eau osmosée", source: "Eau osmosée, presque sans minéraux.", ions: { ca: 1, mg: 0, na: 2, so4: 1, cl: 1, hco3: 5 } },
];

/** Les ajouts de la recette qui sont son traitement de l'eau (agents reconnus), par leur place dans la liste. */
export function indicesTraitement(r: RecetteBeerJson): Set<number> {
  return new Set((r.ingredients.miscellaneous_additions ?? []).flatMap((d, i) => (d.type === "water agent" && reconnaitre(d.name) ? [i] : [])));
}

/** Le traitement écrit dans la recette, ou null s'il n'y en a pas. */
export function lireTraitement(r: RecetteBeerJson): TraitementEau | null {
  const divers = r.ingredients.miscellaneous_additions ?? [];
  const indices = indicesTraitement(r);
  if (indices.size === 0) return null;
  const etapes = r.mash?.mash_steps ?? [];
  const t: TraitementEau = { empatage: {}, rincage: {}, acide: "lactique", acideEmpatage: 0, acideRincage: 0 };
  for (const i of indices) {
    const d = divers[i]!;
    const k = reconnaitre(d.name)!;
    const etape = d.timing?.step !== undefined ? etapes[d.timing.step - 1] : undefined;
    const rincage = !!etape && estRincage(etape);
    const a = d.amount as { unit: string; value: number };
    if (estAcide(k)) {
      const ml = isMass(a as never) ? toGrams(a as never) : toLiters(a as never) * 1000;
      t.acide = k;
      // La concentration que le nom annonce (« Acide lactique 80 % », « Lactic Acid 88% ») : ces millilitres sont les siens.
      const annoncee = concentrationDuNom(k, d.name);
      if (annoncee !== null) t.concentration = annoncee;
      else delete t.concentration;
      if (rincage) t.acideRincage += ml;
      else t.acideEmpatage += ml;
    } else {
      const g = isMass(a as never) ? toGrams(a as never) : 0;
      const ou = rincage ? t.rincage : t.empatage;
      ou[k] = (ou[k] ?? 0) + g;
    }
  }
  return t;
}

/** Le pH d'empâtage visé, écrit au premier palier ; null s'il n'y en a pas. */
export function lirePhVise(r: RecetteBeerJson): number | null {
  return paliersDe(r)[0]?.palier.start_ph?.value ?? null;
}

/** L'eau de départ de la recette (son premier `water_additions`), ou null. */
export function lireEauDepart(r: RecetteBeerJson): EauDepart | null {
  const w = r.ingredients.water_additions?.[0];
  if (!w) return null;
  return {
    nom: w.name,
    source: EAUX_DE_DEPART.find((e) => e.nom === w.name)?.source ?? "Analyse écrite dans la recette.",
    ions: { ca: w.calcium.value, mg: w.magnesium.value, na: w.sodium.value, so4: w.sulfate.value, cl: w.chloride.value, hco3: w.bicarbonate.value },
  };
}

const mgl = (value: number) => ({ unit: "mg/l" as const, value: Math.round(value * 10) / 10 });
function eauBeerJson(nom: string, ions: Ions, litres?: number): AjoutEau {
  return {
    name: nom,
    ...(litres !== undefined && litres > 0 ? { amount: { unit: "l" as const, value: Math.round(litres * 10) / 10 } } : {}),
    calcium: mgl(ions.ca), magnesium: mgl(ions.mg), sodium: mgl(ions.na), sulfate: mgl(ions.so4), chloride: mgl(ions.cl), bicarbonate: mgl(ions.hco3),
  };
}

/** Change l'eau de départ (nom et analyse), en gardant le volume écrit s'il y en a un. */
export function changerEauDepart(nom: string, ions: Ions): (r: RecetteBeerJson) => RecetteBeerJson {
  return (r) => {
    const x = structuredClone(r);
    const [ancienne, ...autres] = x.ingredients.water_additions ?? [];
    const litres = ancienne?.amount ? toLiters(ancienne.amount) : undefined;
    x.ingredients.water_additions = [eauBeerJson(nom, ions, litres), ...autres];
    return x;
  };
}

/** Écrit le pH d'empâtage visé au premier palier. */
export function changerPhVise(ph: number): (r: RecetteBeerJson) => RecetteBeerJson {
  return (r) => {
    const x = structuredClone(r);
    const premier = paliersDe(x)[0];
    if (premier) x.mash!.mash_steps[premier.indice]!.start_ph = { unit: "pH", value: Math.round(ph * 100) / 100 };
    return x;
  };
}

export const NOM_RINCAGE = "Rinçage";

/**
 * Écrit un traitement dans la recette : retire l'ancien (agents reconnus), ajoute les sels et l'acide de chaque eau,
 * tient à jour l'étape de rinçage (créée s'il y a quelque chose à mettre dans l'eau de rinçage, retirée sinon si c'est
 * la nôtre) et le volume total de l'eau de départ.
 */
export function ecrireTraitement(r: RecetteBeerJson, t: TraitementEau, volumes: { empatage: number; rincage: number }, depart: EauDepart): RecetteBeerJson {
  const x = structuredClone(r);
  const anciens = indicesTraitement(x);
  const autres = (x.ingredients.miscellaneous_additions ?? []).filter((_, i) => !anciens.has(i));
  const pourRincage = Object.values(t.rincage).some((g) => (g ?? 0) > 0) || t.acideRincage > 0;

  // L'étape de rinçage : la première étape « sparge », sinon la nôtre, ajoutée en fin d'empâtage.
  let indiceRincage = -1;
  if (x.mash) {
    const etapes = x.mash.mash_steps;
    indiceRincage = etapes.findIndex(estRincage);
    if (pourRincage && indiceRincage < 0) {
      etapes.push({ name: NOM_RINCAGE, type: "sparge", step_temperature: { unit: "C", value: 78 }, step_time: { unit: "min", value: 0 } } as PalierEmpatage);
      indiceRincage = etapes.length - 1;
    }
    if (!pourRincage && indiceRincage >= 0 && etapes[indiceRincage]!.name === NOM_RINCAGE && indiceRincage === etapes.length - 1) {
      etapes.pop();
      indiceRincage = -1;
    }
    if (indiceRincage >= 0) etapes[indiceRincage]!.amount = { unit: "l", value: Math.round(volumes.rincage * 10) / 10 };
  }

  const ajouts: AjoutDivers[] = [];
  const sels = (s: Sels, litres: number, rincage: boolean) => {
    for (const [k, g] of Object.entries(s) as [Sel, number][]) {
      const v = arrondiSel(g, litres);
      if (v <= 0) continue;
      ajouts.push({ name: SELS[k].nom, type: "water agent", amount: { unit: "g", value: v }, timing: rincage && indiceRincage >= 0 ? { use: "add_to_mash", step: indiceRincage + 1 } : { use: "add_to_mash" } } as AjoutDivers);
    }
  };
  const acide = (ml: number, rincage: boolean) => {
    const v = Math.round(ml * 10) / 10;
    if (v > 0) ajouts.push({ name: nomDeLAcide(t.acide, t.concentration ?? CONCENTRATIONS_PAR_DEFAUT[t.acide]), type: "water agent", amount: { unit: "ml", value: v }, timing: rincage && indiceRincage >= 0 ? { use: "add_to_mash", step: indiceRincage + 1 } : { use: "add_to_mash" } } as AjoutDivers);
  };
  sels(t.empatage, volumes.empatage, false);
  acide(t.acideEmpatage, false);
  if (indiceRincage >= 0) { sels(t.rincage, volumes.rincage, true); acide(t.acideRincage, true); }

  x.ingredients.miscellaneous_additions = [...autres, ...ajouts];
  if (x.ingredients.miscellaneous_additions.length === 0) delete x.ingredients.miscellaneous_additions;
  const [, ...eauxSuivantes] = x.ingredients.water_additions ?? [];
  x.ingredients.water_additions = [eauBeerJson(depart.nom, depart.ions, volumes.empatage + volumes.rincage), ...eauxSuivantes];
  return x;
}

/** Retire le traitement écrit (retour au calcul automatique) : les agents reconnus et notre étape de rinçage. */
export function retirerTraitement(r: RecetteBeerJson): RecetteBeerJson {
  const x = structuredClone(r);
  const anciens = indicesTraitement(x);
  const autres = (x.ingredients.miscellaneous_additions ?? []).filter((_, i) => !anciens.has(i));
  if (autres.length) x.ingredients.miscellaneous_additions = autres;
  else delete x.ingredients.miscellaneous_additions;
  const etapes = x.mash?.mash_steps;
  if (etapes && etapes.at(-1)?.name === NOM_RINCAGE && estRincage(etapes.at(-1)!)) etapes.pop();
  return x;
}
