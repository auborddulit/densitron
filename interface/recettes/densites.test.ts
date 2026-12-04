// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { recipeToGravityInput } from "#adapters";
import type { BeerJsonRecipe } from "#adapters";
import { computeGravity } from "#calc";
import type { AjoutFermentescible, Moment, RecetteBeerJson } from "./beerjson.ts";
import { calculerDensites, grainsEmpates, lireFermentescibles } from "./densites.ts";
import { exemple } from "./essais.ts";
import { platoDepuisSg, sgDepuisPlato } from "./unites.ts";

const min = (value: number) => ({ unit: "min" as const, value });
/** La West Coast IPA, avec un moment donné à son dextrose. */
function avecSucre(timing?: Moment): RecetteBeerJson {
  const r = exemple("west-coast-ipa");
  r.ingredients.fermentable_additions = r.ingredients.fermentable_additions.map((f): AjoutFermentescible => (f.type === "sugar" ? { ...f, ...(timing ? { timing } : {}) } : f));
  return r;
}
const sansSucre = () => { const r = exemple("west-coast-ipa"); r.ingredients.fermentable_additions = r.ingredients.fermentable_additions.filter((f) => f.type !== "sugar"); return r; };

test("°P et densité spécifique : aller et retour à 0,01 °P près", () => {
  for (const p of [0, 5, 12, 18, 25]) assert.ok(Math.abs(platoDepuisSg(sgDepuisPlato(p)) - p) < 0.01, `${p} °P`);
  assert.ok(Math.abs(platoDepuisSg(1.048) - 11.9) < 0.1);
});

test("sans moment précisé, la DI est celle du moteur (tout entre au début de l'ébullition, comme dans Brewtarget)", () => {
  const r = exemple("west-coast-ipa");
  const moteur = computeGravity(recipeToGravityInput(r as unknown as BeerJsonRecipe)).og;
  assert.ok(Math.abs(calculerDensites(r).sg.di - moteur) < 1e-9);
});

test("densité avant ébullition : le sucre ajouté en cours d'ébullition n'y compte pas, la DI si", () => {
  const V = 30;
  const tard = calculerDensites(avecSucre({ use: "add_to_boil", time: min(10) }), V), debut = calculerDensites(avecSucre({ use: "add_to_boil", time: min(60) }), V), sans = calculerDensites(sansSucre(), V);
  assert.ok(Math.abs(tard.avantEbullition! - sans.avantEbullition!) < 1e-9, `${tard.avantEbullition} / ${sans.avantEbullition}`);
  assert.ok(debut.avantEbullition! > sans.avantEbullition! + 0.3);
  assert.ok(Math.abs(tard.di - debut.di) < 1e-9 && tard.di > sans.di + 0.3);
});

test("au fermenteur, le sucre ne compte que pour l'alcool et la DF ; au conditionnement, pour rien", () => {
  const ferm = calculerDensites(avecSucre({ use: "add_to_fermentation", time: { unit: "day", value: 3 } })), sans = calculerDensites(sansSucre());
  assert.ok(Math.abs(ferm.di - sans.di) < 1e-9);
  assert.ok(ferm.diEquivalente > ferm.di + 0.3 && ferm.alcool > sans.alcool + 0.2, JSON.stringify(ferm));
  const cond = calculerDensites(avecSucre({ use: "add_to_package" }));
  assert.ok(Math.abs(cond.diEquivalente - sans.diEquivalente) < 1e-9);
});

test("un grain infusé sort de la maische et ne rend que 60 % de son extrait", () => {
  const r = exemple("oatmeal-stout");
  const k = r.ingredients.fermentable_additions.findIndex((f) => f.name === "Roasted Barley");
  const infuse = structuredClone(r);
  infuse.boil = { boil_time: min(60), boil_steps: [{ name: "Montée en température", start_temperature: { unit: "C", value: 70 } }, { name: "Ébullition", start_temperature: { unit: "C", value: 100 } }] };
  infuse.ingredients.fermentable_additions[k]!.timing = { use: "add_to_boil", step: 1, duration: min(30) };
  const avant = grainsEmpates(lireFermentescibles(r)).length, apres = grainsEmpates(lireFermentescibles(infuse)).length;
  assert.equal(apres, avant - 1);
  const sans = structuredClone(r); sans.ingredients.fermentable_additions.splice(k, 1);
  const [d, dI, dS] = [r, infuse, sans].map((x) => calculerDensites(x).sg.di - 1);
  assert.ok(Math.abs((dI! - dS!) / (d! - dS!) - 0.6) < 1e-6, `part de l'extrait : ${(dI! - dS!) / (d! - dS!)}`);
});
