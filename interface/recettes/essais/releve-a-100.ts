// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le relevé des valeurs calculées des recettes d'exemple (ticket n° 98) : densités, volumes, températures, amertume
// de chaque houblon et couleur, avec Tinseth et Rager, et l'amertume du moteur avec et sans refroidissement lent.
// S'y ajoutent trois variantes, pour ce que les exemples n'ont pas : premier moût, houblon à l'empâtage et hopstand,
// et des paliers montés par infusion. `valeurs-a-100.json` est ce relevé fait avant le ticket, à 100 °C ; il se
// refait par `node interface/recettes/essais/releve-a-100.ts`, ce qu'on ne fait que si un calcul change exprès.
// Refait au ticket n° 105 : la perte de la cuve d'empâtage passe du rinçage à l'empâtage. N'y ont changé que l'eau
// d'empâtage, sa température, l'eau de rinçage, l'eau des infusions et la maische (avec ce qui en déborde).

import { writeFileSync } from "node:fs";
import { recipeToIbuInput, type BeerJsonRecipe } from "#adapters";
import { computeIbu } from "#calc";
import { analyserRecette } from "../analyse.ts";
import type { RecetteBeerJson } from "../beerjson.ts";
import { REGLAGES_CALCUL, type ReglagesCalcul } from "../calculs.ts";
import { CONTEXTE_ESSAI, exemple } from "../essais.ts";

export const EXEMPLES = ["brewdog-punk-ipa-2007", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"];

const c = (value: number) => ({ unit: "C" as const, value });
const min = (value: number) => ({ unit: "min" as const, value });

/** Les recettes relevées : les six exemples, et trois variantes. */
export function recettesDuReleve(): [string, RecetteBeerJson][] {
  const stout = (): RecetteBeerJson => {
    const r = exemple("oatmeal-stout");
    r.boil = { boil_time: min(60), boil_steps: [
      { name: "Montée en température", start_temperature: c(70), end_temperature: c(100), step_time: min(30) },
      { name: "Ébullition", start_temperature: c(100), step_time: min(60) },
      { name: "Hopstand à 80 °C", start_temperature: c(80), step_time: min(20) },
    ] };
    return r;
  };
  const moments = stout();
  const [h0, h1] = moments.ingredients.hop_additions!;
  moments.ingredients.hop_additions = [
    { ...h0!, timing: { use: "add_to_boil", step: 1 } },
    { ...h1!, timing: { use: "add_to_mash" } },
    { ...h0!, timing: { use: "add_to_boil", step: 3, duration: min(20) } },
    { ...h1!, timing: { use: "add_to_boil", step: 2, time: min(15), duration: min(15) } },
  ];
  const infusions = exemple("west-coast-ipa");
  const paliers = infusions.mash!.mash_steps;
  paliers[1] = { ...paliers[1]!, type: "infusion" };
  paliers[2] = { ...paliers[2]!, type: "infusion", infuse_temperature: c(90) };
  return [
    ...EXEMPLES.map((n): [string, RecetteBeerJson] => [n, exemple(n)]),
    ["variante : premier moût, empâtage, hopstand, 15 min", moments],
    ["variante : paliers par infusion", infusions],
  ];
}

/** Toutes les valeurs calculées, pour des réglages de calcul donnés (`plus` s'ajoute à ceux des essais). */
export function releve(plus: Partial<ReglagesCalcul> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [nom, r] of recettesDuReleve()) {
    for (const methode of ["Tinseth", "Rager"] as const) {
      const reglages = { ...REGLAGES_CALCUL, ...plus, methode };
      const { calcul } = analyserRecette(r, { ...CONTEXTE_ESSAI, reglages });
      out[`${nom} · ${methode}`] = {
        densites: calcul.densites,
        volumes: calcul.volumes,
        ibu: calcul.amertume.ibu,
        houblons: calcul.amertume.houblons.map((h) => [h.ajout.name, h.moment, h.ibu]),
        couleur: calcul.couleur,
      };
    }
    for (const refroidissement of [0, 30]) {
      const entree = recipeToIbuInput(r as unknown as BeerJsonRecipe, { post_boil_minutes_to_80c: refroidissement });
      out[`${nom} · moteur, ${refroidissement} min jusqu'à 80 °C`] = computeIbu(entree);
    }
  }
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL("./valeurs-a-100.json", import.meta.url), `${JSON.stringify(releve(), null, 1)}\n`);
}
