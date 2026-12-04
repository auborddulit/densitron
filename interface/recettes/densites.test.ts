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

// ── Densité à viser après filtration (ticket n° 38) ─────────────────────────────────────────────────────────────────
const DEUX_ETAPES = [{ name: "Montée en température", start_temperature: { unit: "C" as const, value: 70 } }, { name: "Ébullition", start_temperature: { unit: "C" as const, value: 100 } }];
/** La West Coast IPA sans maische : ses grains remplacés par de l'extrait sec, à l'ébullition. */
function toutEnExtraits(): RecetteBeerJson {
  const r = exemple("west-coast-ipa");
  r.ingredients.fermentable_additions = r.ingredients.fermentable_additions.map((f): AjoutFermentescible => (f.type === "grain" ? { ...f, type: "dry extract", timing: { use: "add_to_boil", time: min(60) } } : f));
  return r;
}

test("densité après filtration : un sucre au début de l'ébullition n'y compte pas, la recette sans ce sucre donne la même", () => {
  const V = 30;
  const sans = calculerDensites(sansSucre(), V).avantEbullition!;
  assert.ok(sans > 8, `${sans}`);
  // Sans moment précisé (tout entre au début de l'ébullition), au début de l'ébullition, en cours, et avant elle.
  const avantLEbullition = avecSucre({ use: "add_to_boil", step: 1 });
  avantLEbullition.boil = { boil_time: min(60), boil_steps: DEUX_ETAPES };
  const sansAvec = sansSucre();
  sansAvec.boil = { boil_time: min(60), boil_steps: DEUX_ETAPES };
  for (const [quand, r, repere] of [
    ["sans moment", avecSucre(), sans],
    ["au début de l'ébullition", avecSucre({ use: "add_to_boil", time: min(60) }), sans],
    ["en cours d'ébullition", avecSucre({ use: "add_to_boil", time: min(10) }), sans],
    ["à l'étape d'avant ébullition", avantLEbullition, calculerDensites(sansAvec, V).avantEbullition!],
  ] as const) {
    const d = calculerDensites(r, V).avantEbullition!;
    assert.ok(Math.abs(d - repere) < 1e-9, `${quand} : ${d} contre ${repere}`);
  }
});

test("densité après filtration : extrait et miel ajoutés à l'ébullition n'y comptent pas non plus", () => {
  const V = 30;
  const sans = calculerDensites(sansSucre(), V).avantEbullition!;
  for (const type of ["extract", "dry extract", "honey"] as const) {
    const r = avecSucre({ use: "add_to_boil", time: min(60) });
    r.ingredients.fermentable_additions = r.ingredients.fermentable_additions.map((f): AjoutFermentescible => (f.type === "sugar" ? { ...f, type } : f));
    assert.ok(Math.abs(calculerDensites(r, V).avantEbullition! - sans) < 1e-9, type);
  }
});

test("la densité initiale, elle, compte toujours le sucre, qu'il entre au début ou en cours d'ébullition", () => {
  const V = 30;
  const tard = calculerDensites(avecSucre({ use: "add_to_boil", time: min(10) }), V), debut = calculerDensites(avecSucre({ use: "add_to_boil", time: min(60) }), V), sans = calculerDensites(sansSucre(), V);
  assert.ok(Math.abs(tard.di - debut.di) < 1e-9 && debut.di > sans.di + 0.3, `${tard.di} / ${debut.di} / ${sans.di}`);
  assert.ok(debut.df > sans.df && debut.alcool > sans.alcool + 0.2);
});

test("densité après filtration : elle se calcule au volume d'avant ébullition, plus basse que la DI des mêmes grains", () => {
  const r = sansSucre();
  const d = calculerDensites(r, 25), plus = calculerDensites(r, 30);
  assert.ok(plus.avantEbullition! < d.avantEbullition! && d.avantEbullition! < d.di, `${plus.avantEbullition} / ${d.avantEbullition} / ${d.di}`);
  // les mêmes grains, dans un volume final égal au volume d'avant ébullition : la même densité
  const autant = structuredClone(r); autant.batch_size = { unit: "l", value: 25 };
  assert.ok(Math.abs(calculerDensites(autant).di - d.avantEbullition!) < 1e-9);
});

test("densité après filtration : une recette tout en extraits, sans maische, n'en a pas ; un grain infusé en donne une", () => {
  const extraits = calculerDensites(toutEnExtraits(), 25);
  assert.equal(extraits.avantEbullition, null);
  assert.ok(extraits.di > 8, "la DI se calcule toujours");
  const r = toutEnExtraits();
  r.boil = { boil_time: min(60), boil_steps: DEUX_ETAPES };
  r.ingredients.fermentable_additions.push({ ...exemple("oatmeal-stout").ingredients.fermentable_additions.find((f) => f.name === "Roasted Barley")!, timing: { use: "add_to_boil", step: 1, duration: min(30) } });
  const infuse = calculerDensites(r, 25).avantEbullition;
  assert.ok(infuse !== null && infuse > 0 && infuse < 2, `${infuse}`);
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
