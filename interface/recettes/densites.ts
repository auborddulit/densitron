// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Densités d'une recette, comme Brewtarget les compte (Recipe::kettleSugars), sauf avant ébullition :
//   - avant ébullition : la maische seule (grains empâtés et infusés), au volume d'avant ébullition. C'est la densité à
//     viser après filtration, celle qu'on vérifie au densimètre avant d'ajouter quoi que ce soit : aucun sucre, extrait
//     ou miel ajouté ensuite n'y compte, quel que soit son moment. Brewtarget y compte ce qui entre dès le début de
//     l'ébullition ; Densitron s'en écarte (décidé le 4 décembre 2026, ticket n° 38) ;
//   - DI, au fermenteur : tout ce qui passe par la chaudière, du début à la fin de l'ébullition ;
//   - DI équivalente, pour l'alcool et la DF : la DI et ce qui est ajouté pendant la fermentation ;
//   - un ajout au conditionnement (sucre de refermentation, lactose) ne compte pour aucune.
// Les grains et les « autres » (flocons) passent par le rendement de l'empâtage ; sucre, extraits, miel, fruits et jus
// apportent leur sucre tel quel. Un grain infusé au lieu d'être empâté rend 60 % de son extrait (Brewtarget,
// equivSucrose_kg). Le calcul lui-même est celui du moteur (computeGravity, computeFg, computeAbv).

import { isMass, recipeApparentAttenuationPct, toKilograms, toLiters } from "#adapters";
import type { BeerJsonRecipe } from "#adapters";
import { computeAbv, computeFg, computeGravity } from "#calc";
import type { AjoutFermentescible, RecetteBeerJson } from "./beerjson.ts";
import { momentAjout, type MomentAjout } from "./ajouts.ts";
import { platoDepuisSg } from "./unites.ts";

const EMPATES = new Set<AjoutFermentescible["type"]>(["grain", "other"]);
export const RENDEMENT_INFUSION = 0.6;

export interface FermentescibleLu {
  ajout: AjoutFermentescible;
  kg: number;
  moment: MomentAjout;
  /** Passe par le rendement de l'empâtage. */
  empate: boolean;
}

/** Les fermentescibles de la recette, avec leur masse et leur moment ; ceux qui ne sont pas en masse sont écartés. */
export function lireFermentescibles(recette: RecetteBeerJson): FermentescibleLu[] {
  return recette.ingredients.fermentable_additions.flatMap((ajout) => {
    if (!isMass(ajout.amount)) return [];
    const grain = ajout.type === "grain";
    return [{ ajout, kg: toKilograms(ajout.amount), moment: momentAjout(recette, ajout.timing, { grain }), empate: EMPATES.has(ajout.type) }];
  });
}

/** Les grains de la maische : empâtés, et à l'étape d'empâtage. C'est leur masse qui règle l'eau d'empâtage. */
export const grainsEmpates = (f: FermentescibleLu[]): FermentescibleLu[] => f.filter((x) => x.empate && x.moment.etape === "empatage");

export interface Densites {
  /** Densité à viser après filtration : la maische seule, au volume d'avant ébullition, en °P (null sans ce volume, ou sans maische). */
  avantEbullition: number | null;
  /** DI, au fermenteur, en °P. */
  di: number;
  /** DI comptant aussi les ajouts de fermentation, en °P : celle de l'alcool et de la DF. */
  diEquivalente: number;
  /** DF, en °P, d'après l'atténuation de la levure. */
  df: number;
  /** Alcool, en % du volume. */
  alcool: number;
  /** Densités spécifiques, pour le moteur. */
  sg: { di: number; diEquivalente: number; df: number };
}

function densiteSg(recette: RecetteBeerJson, choisis: FermentescibleLu[], volume: number): number {
  const fermentables = choisis.map((f) => ({
    name: f.ajout.name,
    mass_kg: f.kg,
    yield_pct: (f.ajout.yield?.fine_grind?.value ?? 0) * (f.moment.etape === "infusion" ? RENDEMENT_INFUSION : 1),
    category: (f.empate ? "mashed" : "extract") as "mashed" | "extract",
  }));
  if (fermentables.length === 0 || !(volume > 0)) return 1;
  return computeGravity({
    batch_size_l: volume,
    efficiency_pct: recette.efficiency.brewhouse?.value ?? 75,
    fermentables: [fermentables[0]!, ...fermentables.slice(1)],
  }).og;
}

export function calculerDensites(recette: RecetteBeerJson, volumeAvantEbullition: number | null = null): Densites {
  const ferm = lireFermentescibles(recette);
  const maische = ferm.filter((f) => f.moment.etape === "empatage" || f.moment.etape === "infusion");
  const chaudiere = (f: FermentescibleLu) => f.moment.etape === "empatage" || f.moment.etape === "infusion" || f.moment.etape === "ebullition";
  const V = toLiters(recette.batch_size);
  const di = densiteSg(recette, ferm.filter(chaudiere), V);
  const diEquivalente = densiteSg(recette, ferm.filter((f) => chaudiere(f) || f.moment.etape === "fermentation"), V);
  const df = computeFg(diEquivalente, recipeApparentAttenuationPct(recette as unknown as BeerJsonRecipe));
  return {
    avantEbullition: volumeAvantEbullition && maische.length ? platoDepuisSg(densiteSg(recette, maische, volumeAvantEbullition)) : null,
    di: platoDepuisSg(di),
    diEquivalente: platoDepuisSg(diEquivalente),
    df: platoDepuisSg(df),
    alcool: computeAbv(diEquivalente, df),
    sg: { di, diEquivalente, df },
  };
}
