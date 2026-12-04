// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { isMass, toGrams } from "#adapters";
import { computeIbu } from "#calc";
import { calculerAmertume, REGLAGES_AMERTUME } from "./amertume.ts";
import type { Moment, RecetteBeerJson } from "./beerjson.ts";
import { calculerDensites } from "./densites.ts";
import { exemple } from "./essais.ts";

const c = (value: number) => ({ unit: "C" as const, value });
const min = (value: number) => ({ unit: "min" as const, value });

/** L'Oatmeal Stout, son premier houblon au moment donné, avec les étapes d'avant ébullition et de hopstand. */
function variante(timing: Moment): { r: RecetteBeerJson; di: number } {
  const r = exemple("oatmeal-stout");
  r.boil = { boil_time: min(60), boil_steps: [
    { name: "Montée en température", start_temperature: c(70), end_temperature: c(100), step_time: min(30) },
    { name: "Ébullition", start_temperature: c(100), step_time: min(60) },
    { name: "Hopstand à 80 °C", start_temperature: c(80), step_time: min(20) },
  ] };
  r.ingredients.hop_additions = [{ ...r.ingredients.hop_additions![0]!, timing }];
  return { r, di: calculerDensites(r).sg.di };
}
const ibu = (timing: Moment, reglages = REGLAGES_AMERTUME) => { const { r, di } = variante(timing); return calculerAmertume(r, di, reglages).ibu; };

test("à l'ébullition, l'amertume est celle du moteur", () => {
  const { r, di } = variante({ use: "add_to_boil", step: 2, time: min(60) });
  const h = r.ingredients.hop_additions![0]!;
  const moteur = computeIbu({ method: "Tinseth", og: di, batch_size_l: r.batch_size.value, hops: [{ amount_g: isMass(h.amount) ? toGrams(h.amount) : 0, alpha_acid_pct: h.alpha_acid!.value, time_min: 60, form: h.form ?? "pellet" }] });
  assert.ok(Math.abs(calculerAmertume(r, di).ibu - moteur.total_ibu) < 1e-9);
});

test("premier moût : une ébullition complète majorée de 10 % ; houblon à l'empâtage : 20 % d'une ébullition complète", () => {
  const complete = ibu({ use: "add_to_boil", step: 2, time: min(60) });
  assert.ok(Math.abs(ibu({ use: "add_to_boil", step: 1 }) - 1.1 * complete) < 1e-9);
  assert.ok(Math.abs(ibu({ use: "add_to_mash" }) - 0.2 * complete) < 1e-9);
  assert.equal(ibu({ use: "add_to_mash" }, { ...REGLAGES_AMERTUME, houblonEmpatage: 0 }), 0);
});

test("hopstand à la température de son étape : bien moins amer qu'à l'ébullition ; à cru, aucune amertume", () => {
  const stand = ibu({ use: "add_to_boil", step: 3, duration: min(20) }), boil = ibu({ use: "add_to_boil", step: 2, time: min(20) });
  assert.ok(stand > 0 && stand < 0.5 * boil, `${stand} / ${boil}`);
  assert.equal(ibu({ use: "add_to_fermentation", time: { unit: "day", value: 3 } }), 0);
});
