// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Volumes et températures de l'empâtage, du matériel à la recette : eau d'empâtage et sa température, eau de rinçage,
// volume avant ébullition, et ce que contiennent la cuve d'empâtage et la chaudière. Le calcul est celui du moteur
// (computeWater, computeStrikeTemp) ; seuls les grains empâtés comptent pour l'eau, pas ceux infusés ni le sucre.
//
// Un palier « infusion » après le premier se monte en ajoutant de l'eau bouillante : sa quantité suit la formule de
// Palmer (cahier des charges, fonction 2), W = (T2 − T1)(0,41 G + Wm) / (Tw − T2). Cette eau vient en déduction du
// rinçage : le total d'eau ne change pas. Une étape « sparge » de BeerJSON est le rinçage, pas un palier. L'eau ajoutée
// ne dépasse pas le point d'ébullition de la brasserie (ticket n° 98) : en altitude, elle bout sous 100 °C.
//
// L'eau d'empâtage remplit d'abord la cuve sous le grain (ticket n° 105, le modèle de Brewtarget) : le volume sous le
// faux fond, qui ressort avec le moût, et la perte, sous la sortie, qui reste dans la cuve. Eau d'empâtage = grain ×
// rapport + volume sous le faux fond + perte ; eau de rinçage = avant ébullition + absorption − grain × rapport − volume
// sous le faux fond. L'eau totale ne change pas, et toute l'eau d'empâtage chauffe avec la maische.

import { toCelsius, toLiters } from "#adapters";
import { computeStrikeTemp, computeWater } from "#calc";
import type { PalierEmpatage, RecetteBeerJson } from "./beerjson.ts";
import { dureeEbullition } from "./ajouts.ts";
import { grainsEmpates, lireFermentescibles } from "./densites.ts";
import type { ParametresMateriel } from "./materiel.ts";

/** Rapport eau / grain quand la recette n'en donne pas, en L/kg. */
export const RAPPORT_PAR_DEFAUT = 3.0;
/** Volume que prend un kilo de grain dans la maische, en litres. */
export const VOLUME_GRAIN = 0.67;
const LITRES_PAR_KG = { "l/kg": 1, "qt/lb": 2.08635, "gal/lb": 8.3454 } as const;

/** L'étape de rinçage (type « sparge » de BeerJSON) : elle porte l'eau de rinçage et ses sels, ce n'est pas un palier. */
export const estRincage = (p: PalierEmpatage): boolean => p.type === "sparge";
/** Les paliers de l'empâtage, avec leur place dans `mash_steps`, sans l'étape de rinçage. */
export const paliersDe = (recette: RecetteBeerJson): { palier: PalierEmpatage; indice: number }[] =>
  (recette.mash?.mash_steps ?? []).flatMap((palier, indice) => (estRincage(palier) ? [] : [{ palier, indice }]));

/** Température de l'eau ajoutée pour monter un palier par infusion, quand le palier n'en donne pas : l'eau bouillante, au
 * niveau de la mer ; ailleurs, le point d'ébullition des réglages. */
export const EAU_BOUILLANTE = 100;
/** Chaleur du grain rapportée à celle de l'eau (formule de Palmer en métrique), en L par kg. */
const CHALEUR_GRAIN = 0.41;

export interface Infusion { indice: number; litres: number; temperature: number }

export interface Volumes {
  grainKg: number;
  rapport: number;
  eauEmpatage: number;
  /** Température de l'eau d'empâtage, pour atteindre le premier palier, en °C (null sans palier). */
  temperatureEau: number | null;
  eauRincage: number;
  /** Eau bouillante ajoutée pour monter les paliers par infusion, après le premier. */
  infusions: Infusion[];
  absorption: number;
  evaporation: number;
  avantEbullition: number;
  /** Volume de la maische dans la cuve d'empâtage (eau et grain). */
  maische: number;
  /** Ce qui dépasse : cuve trop petite, chaudière trop petite. */
  depassements: { cuve: "empatage" | "chaudiere"; volume: number; contenance: number }[];
}

/** `pointEbullition` : celui de la brasserie (Réglages › Avancé), qui plafonne l'eau des infusions. */
export function calculerVolumes(recette: RecetteBeerJson, materiel: ParametresMateriel, pointEbullition = EAU_BOUILLANTE): Volumes {
  const grainKg = grainsEmpates(lireFermentescibles(recette)).reduce((a, f) => a + f.kg, 0);
  const paliers = paliersDe(recette).map((x) => x.palier);
  const ratioLu = paliers.find((p) => p.water_grain_ratio)?.water_grain_ratio;
  const rapport = ratioLu ? ratioLu.value * LITRES_PAR_KG[ratioLu.unit] : RAPPORT_PAR_DEFAUT;
  const eau = computeWater({
    batch_size_l: toLiters(recette.batch_size),
    total_grain_kg: grainKg,
    boil_time_min: dureeEbullition(recette),
    mash_thickness_l_per_kg: rapport,
    grain_absorption_l_per_kg: materiel.absorptionGrain,
    mash_dead_space_l: materiel.pertesCuveEmpatage,
    false_bottom_volume_l: materiel.volumeSousFauxFond,
    kettle_dead_space_l: materiel.pertesChaudiere,
    evaporation_rate_l_per_hour: materiel.evaporation,
    kettle_to_fermenter_loss_l: 0,
  });
  const premier = paliers[0];
  const temperatureEau = premier && grainKg > 0
    ? computeStrikeTemp({
        mash_target_c: toCelsius(premier.step_temperature),
        grain_temp_c: recette.mash?.grain_temperature ? toCelsius(recette.mash.grain_temperature) : 18,
        // Toute l'eau d'empâtage, faux fond et perte compris, se mélange au grain.
        thickness_l_per_kg: eau.mash_water_l / grainKg,
      }).strike_temp_c
    : null;
  // Paliers suivants montés par infusion : l'eau à ajouter, palier après palier.
  const infusions: Infusion[] = [];
  let dansLaCuve = eau.mash_water_l;
  for (let k = 1; k < paliers.length && grainKg > 0; k++) {
    const p = paliers[k]!, t1 = toCelsius(paliers[k - 1]!.step_temperature), t2 = toCelsius(p.step_temperature);
    const tw = Math.min(p.infuse_temperature ? toCelsius(p.infuse_temperature) : pointEbullition, pointEbullition);
    if (p.type !== "infusion" || t2 <= t1 || tw <= t2) continue;
    const litres = ((t2 - t1) * (CHALEUR_GRAIN * grainKg + dansLaCuve)) / (tw - t2);
    infusions.push({ indice: paliersDe(recette)[k]!.indice, litres, temperature: tw });
    dansLaCuve += litres;
  }
  const eauInfusions = infusions.reduce((a, x) => a + x.litres, 0);
  const maische = dansLaCuve + grainKg * VOLUME_GRAIN;
  const depassements: Volumes["depassements"] = [];
  if (materiel.volumeCuveEmpatage !== null && maische > materiel.volumeCuveEmpatage) depassements.push({ cuve: "empatage", volume: maische, contenance: materiel.volumeCuveEmpatage });
  if (materiel.volumeChaudiere !== null && eau.pre_boil_volume_l > materiel.volumeChaudiere) depassements.push({ cuve: "chaudiere", volume: eau.pre_boil_volume_l, contenance: materiel.volumeChaudiere });
  return {
    grainKg,
    rapport,
    eauEmpatage: eau.mash_water_l,
    temperatureEau,
    eauRincage: Math.max(0, eau.sparge_water_l - eauInfusions),
    infusions,
    absorption: eau.grain_absorption_l,
    evaporation: eau.boil_off_l,
    avantEbullition: eau.pre_boil_volume_l,
    maische,
    depassements,
  };
}

const auDixieme = (x: number) => Math.round(x * 10) / 10;

/**
 * Écrit dans les paliers l'eau que l'écran leur montre (ticket n° 47), en champs du schéma BeerJSON : le premier,
 * quel que soit son type (infusion, chauffe ou décoction), reçoit l'eau d'empâtage (`amount`) et la température de
 * l'eau à verser (`infuse_temperature`) ; les suivants montés par infusion, l'eau ajoutée, à la température lue dans
 * le palier ou à l'eau bouillante. Une température écrite au-dessus du point d'ébullition prend celle du calcul, qui
 * la plafonne (ticket n° 109) : le palier dit l'eau pour laquelle son volume est calculé. Un palier par infusion qui ne
 * reçoit pas d'eau perd le volume écrit auparavant. Les autres paliers suivants (chauffe, décoction) ne changent pas.
 */
export function ecrireEauDesPaliers(recette: RecetteBeerJson, v: Volumes): RecetteBeerJson {
  const x = structuredClone(recette);
  paliersDe(x).forEach(({ palier: p, indice }, i) => {
    if (i === 0) {
      if (v.temperatureEau) {
        p.amount = { unit: "l", value: auDixieme(v.eauEmpatage) };
        p.infuse_temperature = { unit: "C", value: auDixieme(v.temperatureEau) };
      } else {
        delete p.amount;
        delete p.infuse_temperature;
      }
      return;
    }
    if (p.type !== "infusion") return;
    const infusion = v.infusions.find((f) => f.indice === indice);
    if (!infusion) { delete p.amount; return; }
    p.amount = { unit: "l", value: auDixieme(infusion.litres) };
    // La température d'un palier suivant entre dans le calcul : écrite sous le point d'ébullition, c'est un choix du
    // brasseur, elle reste telle quelle ; au-dessus, le calcul l'a plafonnée, et le palier écrit l'eau réellement versée.
    if (!p.infuse_temperature || toCelsius(p.infuse_temperature) > infusion.temperature) p.infuse_temperature = { unit: "C", value: infusion.temperature };
  });
  return x;
}
