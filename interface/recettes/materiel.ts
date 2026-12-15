// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le profil de matériel, rangé à part des recettes au format BeerJSON (EquipmentType). Densitron en tire ce dont les
// volumes ont besoin. Les valeurs par défaut sont celles du moteur (Werb), sauf l'absorption du grain : 1,0 L/kg,
// la valeur d'une cuve-filtre de la documentation BeerJSON (1,04 L/kg).

import { toLiters } from "#adapters";
import type { ElementMateriel, MaterielBeerJson } from "./beerjson.ts";
import { familleDuNom } from "./fichiers.ts";
import { verifierSchema, type Verdict } from "./schema.ts";

export interface ParametresMateriel {
  nom: string;
  /** Contenance utile de la cuve d'empâtage, en litres (null si le profil n'en a pas). */
  volumeCuveEmpatage: number | null;
  /** La perte de la cuve d'empâtage, en litres : ce qui reste dans la cuve, sous la sortie (le `loss` de BeerJSON). */
  pertesCuveEmpatage: number;
  /**
   * Le volume sous le faux fond, au-dessus de la sortie, en litres : l'eau d'empâtage le remplit avant d'atteindre le
   * grain, et il ressort avec le moût (ticket n° 105). BeerJSON n'a pas ce champ : il se garde dans les réglages, une
   * valeur par matériel (`Reglages.sousFauxFond`), jamais dans le fichier du matériel ; 0 sans entrée.
   */
  volumeSousFauxFond: number;
  /** Eau retenue par le grain, en L/kg. */
  absorptionGrain: number;
  volumeChaudiere: number | null;
  /** Évaporation, en litres par heure. */
  evaporation: number;
  /** Ce qui reste dans la chaudière (trub, houblon), en litres. */
  pertesChaudiere: number;
  volumeFermenteur: number | null;
  /** Ce qui reste au fond du fermenteur, en litres. */
  pertesFermenteur: number;
  /** La cuve d'eau chaude, facultative (null si le profil n'en a pas). */
  volumeEauChaude: number | null;
  pertesEauChaude: number;
}

const LITRES_PAR_KG: Record<string, number> = { "l/kg": 1, "ml/g": 1, "qt/lb": 2.08635, "gal/lb": 8.3454, "floz/oz": 1.04318, "gal/oz": 133.526, "qt/oz": 33.3816 };

const element = (m: MaterielBeerJson, ...formes: ElementMateriel["form"][]) => m.equipment_items.find((e) => formes.includes(e.form));

export function lireMateriel(m: MaterielBeerJson): ParametresMateriel {
  const cuve = element(m, "Mash Tun", "Lauter Tun");
  const chaudiere = element(m, "Brew Kettle");
  const fermenteur = element(m, "Fermenter");
  const eauChaude = element(m, "HLT");
  const absorption = cuve?.grain_absorption_rate;
  return {
    nom: m.name,
    volumeCuveEmpatage: cuve ? toLiters(cuve.maximum_volume) : null,
    pertesCuveEmpatage: cuve ? toLiters(cuve.loss) : 0,
    // Le fichier n'en dit rien : le volume des réglages s'y ajoute (analyse.ts, l'écran du matériel).
    volumeSousFauxFond: 0,
    absorptionGrain: absorption ? absorption.value * (LITRES_PAR_KG[absorption.unit] ?? 1) : 1.0,
    volumeChaudiere: chaudiere ? toLiters(chaudiere.maximum_volume) : null,
    evaporation: chaudiere?.boil_rate_per_hour ? toLiters(chaudiere.boil_rate_per_hour) : 3,
    pertesChaudiere: chaudiere ? toLiters(chaudiere.loss) : 0,
    volumeFermenteur: fermenteur ? toLiters(fermenteur.maximum_volume) : null,
    pertesFermenteur: fermenteur ? toLiters(fermenteur.loss) : 0,
    volumeEauChaude: eauChaude ? toLiters(eauChaude.maximum_volume) : null,
    pertesEauChaude: eauChaude ? toLiters(eauChaude.loss) : 0,
  };
}

// ── Le matériel sur le Nextcloud (étape 7) ──────────────────────────────────────────────────────────────────────────
// Un fichier par matériel dans Brassage/materiel/, au format BeerJSON : un objet « equipment » et une entrée par cuve,
// comme dans Brewtarget (décidé le 2 décembre 2026). Rien de propre à Densitron n'y entre.

const l = (value: number) => ({ unit: "l" as const, value: Math.round(value * 100) / 100 });

/** Le profil BeerJSON d'un matériel saisi : une entrée par cuve, la cuve d'eau chaude seulement si elle a un volume. */
export function ecrireMateriel(p: ParametresMateriel): MaterielBeerJson {
  const items: ElementMateriel[] = [];
  if (p.volumeEauChaude) items.push({ name: "Cuve d’eau chaude", form: "HLT", maximum_volume: l(p.volumeEauChaude), loss: l(p.pertesEauChaude) });
  items.push({ name: "Cuve d’empâtage-filtration", form: "Mash Tun", maximum_volume: l(p.volumeCuveEmpatage ?? 0), loss: l(p.pertesCuveEmpatage), grain_absorption_rate: { unit: "l/kg", value: Math.round(p.absorptionGrain * 100) / 100 } });
  items.push({ name: "Chaudière-whirlpool", form: "Brew Kettle", maximum_volume: l(p.volumeChaudiere ?? 0), loss: l(p.pertesChaudiere), boil_rate_per_hour: l(p.evaporation) });
  items.push({ name: "Fermenteur", form: "Fermenter", maximum_volume: l(p.volumeFermenteur ?? 0), loss: l(p.pertesFermenteur) });
  return { name: p.nom.trim(), equipment_items: items };
}

export const contenuDuMateriel = (m: MaterielBeerJson) => ({ beerjson: { version: 2.06, equipments: [m] } });
export const texteDuMateriel = (m: MaterielBeerJson): string => `${JSON.stringify(contenuDuMateriel(m), null, 2)}\n`;

/** Le matériel d'un fichier, s'il en contient un et un seul, lisible ; sinon null. */
export function lireFichierMateriel(texte: string): MaterielBeerJson | null {
  try {
    const o = JSON.parse(texte) as { beerjson?: { equipments?: MaterielBeerJson[] } };
    const m = o.beerjson?.equipments;
    if (!Array.isArray(m) || m.length !== 1 || typeof m[0]?.name !== "string" || !Array.isArray(m[0].equipment_items)) return null;
    return m[0];
  } catch {
    return null;
  }
}

/** Avant d'enregistrer : un nom, des volumes plausibles, et le schéma BeerJSON. */
export function verifierMateriel(p: ParametresMateriel): Verdict {
  if (!p.nom.trim()) return { valide: false, message: "Donnez un nom au matériel." };
  if (!(p.volumeCuveEmpatage && p.volumeCuveEmpatage > 0)) return { valide: false, message: "Indiquez le volume utile de la cuve d’empâtage." };
  if (!(p.volumeChaudiere && p.volumeChaudiere > 0)) return { valide: false, message: "Indiquez le volume utile de la chaudière." };
  if (!(p.volumeFermenteur && p.volumeFermenteur > 0)) return { valide: false, message: "Indiquez le volume utile du fermenteur." };
  const v = verifierSchema(contenuDuMateriel(ecrireMateriel(p)));
  return v.valide ? v : { valide: false, message: `Le fichier ne passerait pas le schéma BeerJSON. ${v.message}` };
}

/** Le chemin d'un nouveau matériel, sous materiel/, d'après son nom, unique. */
export function cheminDuMateriel(nom: string, existants: Iterable<string>): string {
  const pris = new Set(existants);
  const base = familleDuNom(nom).replace(/^recette$/, "materiel");
  for (let n = 1; ; n++) {
    const c = `materiel/${n === 1 ? base : `${base}-${n}`}.beerjson`;
    if (!pris.has(c)) return c;
  }
}

/** Ce que l'écran du matériel dit de la cuve d'eau chaude (ticket n° 57). */
export const NOTE_EAU_CHAUDE = "Pour mémoire : elle part dans le fichier pour le logiciel de brassage, sans effet sur les calculs de Densitron.";

/**
 * La remarque des matériels enregistrés avant le ticket n° 105, quand « Pertes sous faux fond » comptait les deux
 * volumes : elle s'affiche tant que les réglages n'ont aucune entrée pour ce matériel et que sa perte n'est pas nulle,
 * et disparaît dès qu'on modifie l'un des deux champs. Enregistrer le matériel écrit son entrée (0 compris) : elle ne
 * revient plus. Un matériel neuf écrit son entrée dès son premier enregistrement, et ne l'affiche jamais (réponses de
 * l'administrateur du 15 décembre 2026).
 */
export const REMARQUE_FAUX_FOND = "Vérifiez ces deux volumes : la perte ne compte plus que ce qui reste sous la sortie.";
export function remarqueDuFauxFond(x: { entree: boolean; modifie: boolean; perte: number }): string | null {
  return !x.entree && !x.modifie && x.perte !== 0 ? REMARQUE_FAUX_FOND : null;
}

/** Un matériel neuf à remplir : celui du pilote d'exemple, à modifier. */
export const MATERIEL_NEUF: ParametresMateriel = {
  nom: "Mon matériel", volumeEauChaude: null, pertesEauChaude: 0,
  volumeCuveEmpatage: 30, pertesCuveEmpatage: 1, volumeSousFauxFond: 0, absorptionGrain: 1,
  volumeChaudiere: 30, evaporation: 3, pertesChaudiere: 1.2,
  volumeFermenteur: 30, pertesFermenteur: 0.5,
};
