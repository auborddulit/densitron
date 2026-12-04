// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les champs BeerJSON dont Densitron a besoin et que les types du moteur (repris de Werb) ne décrivent pas :
// les étapes d'ébullition, les déclencheurs d'un ajout (densité, pH), le matériel, l'eau, la fermentation.
// Les noms suivent le schéma officiel BeerJSON 1.0 : un fichier écrit avec ces types reste valide (`#validate`).

import type {
  BeerJsonRecipe,
  MashProcedure,
  MashStep,
  FermentableAddition,
  GravityType,
  HopAddition,
  MassType,
  MiscAddition,
  TempType,
  TimeType,
  TimingType,
  VolumeType,
} from "#adapters";

/** Une étape d'ébullition (BoilStepType) : montée en température, ébullition, hopstand… */
export interface EtapeEbullition {
  name: string;
  start_temperature?: TempType;
  end_temperature?: TempType;
  step_time?: TimeType;
}

/** Le TimingType complet de BeerJSON : un ajout se déclenche aussi à une densité ou à un pH. */
export interface Moment extends TimingType {
  specific_gravity?: GravityType;
  pH?: { unit: "pH"; value: number };
  continuous?: boolean;
}

export type AjoutFermentescible = Omit<FermentableAddition, "amount"> & { amount: MassType | VolumeType; timing?: Moment };
export type AjoutHoublon = Omit<HopAddition, "timing"> & { timing: Moment };
export type AjoutDivers = Omit<MiscAddition, "timing"> & { timing?: Moment };

/** Ions d'une eau (WaterBase de BeerJSON), en mg/L. */
export interface AjoutEau {
  name: string;
  amount?: VolumeType;
  calcium: { unit: "mg/l"; value: number };
  magnesium: { unit: "mg/l"; value: number };
  sodium: { unit: "mg/l"; value: number };
  sulfate: { unit: "mg/l"; value: number };
  chloride: { unit: "mg/l"; value: number };
  bicarbonate: { unit: "mg/l"; value: number };
}

export interface EtapeFermentation {
  name: string;
  start_temperature?: TempType;
  step_time?: TimeType;
}

/** Un palier d'empâtage, avec le rapport eau / grain que BeerJSON permet (water_grain_ratio). */
export type PalierEmpatage = MashStep & {
  water_grain_ratio?: { unit: "l/kg" | "qt/lb" | "gal/lb"; value: number };
  /** pH au début et à la fin du palier (AcidityType) : Densitron écrit le pH d'empâtage visé au premier palier. */
  start_ph?: { unit: "pH"; value: number };
  end_ph?: { unit: "pH"; value: number };
};
export type Empatage = Omit<MashProcedure, "mash_steps"> & { mash_steps: PalierEmpatage[] };

/** Une recette BeerJSON, avec les champs que Densitron lit et écrit en plus de ceux du moteur. */
export type RecetteBeerJson = Omit<BeerJsonRecipe, "boil" | "ingredients" | "mash"> & {
  mash?: Empatage;
  ingredients: Omit<BeerJsonRecipe["ingredients"], "fermentable_additions" | "hop_additions" | "miscellaneous_additions" | "water_additions"> & {
    fermentable_additions: AjoutFermentescible[];
    hop_additions?: AjoutHoublon[];
    miscellaneous_additions?: AjoutDivers[];
    water_additions?: AjoutEau[];
  };
  boil?: { boil_time?: TimeType; pre_boil_size?: VolumeType; boil_steps?: EtapeEbullition[] };
  fermentation?: { name: string; fermentation_steps: EtapeFermentation[] };
  carbonation?: number;
};

/** Un élément de matériel (EquipmentItemType) : cuve d'empâtage, chaudière, fermenteur… */
export interface ElementMateriel {
  name: string;
  form: "HLT" | "Mash Tun" | "Lauter Tun" | "Brew Kettle" | "Fermenter" | "Aging Vessel" | "Packaging Vessel";
  maximum_volume: VolumeType;
  loss: VolumeType;
  grain_absorption_rate?: { unit: "l/kg" | "qt/lb" | "gal/lb" | "ml/g" | "floz/oz" | "gal/oz" | "qt/oz"; value: number };
  boil_rate_per_hour?: VolumeType;
}

/** Un matériel (EquipmentType) : le profil d'une installation, rangé à part des recettes. */
export interface MaterielBeerJson {
  name: string;
  equipment_items: ElementMateriel[];
}
