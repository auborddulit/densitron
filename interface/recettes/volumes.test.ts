// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { exemple, PILOTE } from "./essais.ts";
import { lireMateriel } from "./materiel.ts";
import { calculerVolumes, ecrireEauDesPaliers, RAPPORT_PAR_DEFAUT } from "./volumes.ts";
import { FERMENTESCIBLES } from "./catalogue.ts";
import { ajouterFermentescible, recetteVide } from "./edition.ts";

test("le matériel se lit dans son profil BeerJSON", () => {
  const m = lireMateriel(PILOTE);
  assert.deepEqual([m.volumeCuveEmpatage, m.pertesCuveEmpatage, m.absorptionGrain, m.volumeChaudiere, m.evaporation, m.pertesChaudiere], [30, 1, 1, 30, 3, 1.2]);
  const qtlb = lireMateriel({ ...PILOTE, equipment_items: [{ ...PILOTE.equipment_items[0]!, grain_absorption_rate: { unit: "qt/lb", value: 0.125 } }] });
  assert.ok(Math.abs(qtlb.absorptionGrain - 0.26) < 0.01);
});

test("eau d'empâtage : le rapport eau / grain fois les grains empâtés, plus la perte de la cuve ; sa température atteint le premier palier", () => {
  const r = exemple("oatmeal-stout");
  const v = calculerVolumes(r, lireMateriel(PILOTE));
  // La perte de 1 L du pilote se remplit avec l'eau d'empâtage (ticket n° 105) ; pas de faux fond dans son fichier.
  assert.ok(Math.abs(v.eauEmpatage - (RAPPORT_PAR_DEFAUT * v.grainKg + 1)) < 1e-6);
  assert.ok(v.temperatureEau! > r.mash!.mash_steps[0]!.step_temperature.value, `${v.temperatureEau} °C`);
  // avant ébullition = ce qui reste après les pertes, plus l'évaporation ; le rinçage comble l'écart
  assert.ok(Math.abs(v.eauEmpatage + v.eauRincage - v.absorption - 1 - v.avantEbullition) < 1e-6);
});

test("une cuve trop petite est signalée", () => {
  const r = exemple("oatmeal-stout");
  const petit = lireMateriel({ ...PILOTE, equipment_items: PILOTE.equipment_items.map((e) => ({ ...e, maximum_volume: { unit: "l" as const, value: 10 } })) });
  assert.deepEqual(calculerVolumes(r, petit).depassements.map((d) => d.cuve), ["empatage", "chaudiere"]);
  assert.deepEqual(calculerVolumes(r, lireMateriel(PILOTE)).depassements, []);
});

test("un palier monté par infusion reçoit l'eau bouillante de la formule de Palmer, prise sur le rinçage", () => {
  // 4 kg de grain empâtés à 3 L/kg (12 L), plus la perte de 1 L du pilote (ticket n° 105 : toute l'eau d'empâtage
  // chauffe avec le grain), à 50 °C, puis infusion jusqu'à 65 °C :
  // W = (65 − 50) × (0,41 × 4 + 13) / (100 − 65) = 6,274 L
  const r = ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Malt Pale Ale")!, 4)(recetteVide());
  r.mash!.mash_steps = [
    { name: "Protéines", type: "infusion", step_temperature: { unit: "C", value: 50 }, step_time: { unit: "min", value: 15 }, water_grain_ratio: { unit: "l/kg", value: 3 } },
    { name: "Saccharification", type: "infusion", step_temperature: { unit: "C", value: 65 }, step_time: { unit: "min", value: 60 } },
  ];
  const sans = calculerVolumes({ ...r, mash: { ...r.mash!, mash_steps: [r.mash!.mash_steps[0]!] } }, lireMateriel(PILOTE));
  const v = calculerVolumes(r, lireMateriel(PILOTE));
  assert.equal(v.infusions.length, 1);
  assert.equal(v.infusions[0]!.indice, 1);
  assert.ok(Math.abs(v.infusions[0]!.litres - 6.274) < 0.001, `${v.infusions[0]!.litres}`);
  // l'eau totale ne change pas : ce qui part en infusion manque au rinçage
  assert.ok(Math.abs(v.eauRincage - (sans.eauRincage - v.infusions[0]!.litres)) < 1e-9);
  assert.ok(v.maische > sans.maische + 5.8);
  // une chauffe directe n'ajoute pas d'eau
  r.mash!.mash_steps[1]!.type = "temperature";
  assert.deepEqual(calculerVolumes(r, lireMateriel(PILOTE)).infusions, []);
});

test("l'étape de rinçage (« sparge ») n'est pas un palier : ni pour l'eau d'empâtage ni pour sa température", () => {
  const r = exemple("oatmeal-stout");
  const avant = calculerVolumes(r, lireMateriel(PILOTE));
  r.mash!.mash_steps.unshift({ name: "Rinçage", type: "sparge", step_temperature: { unit: "C", value: 78 }, step_time: { unit: "min", value: 0 } });
  const apres = calculerVolumes(r, lireMateriel(PILOTE));
  assert.equal(apres.temperatureEau, avant.temperatureEau);
  assert.deepEqual(apres.infusions, []);
});

test("l'eau des paliers par infusion s'écrit dans les paliers ; une température d'infusion déjà écrite reste telle quelle", () => {
  const r = ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Malt Pale Ale")!, 4)(recetteVide());
  r.mash!.mash_steps = [
    { name: "Protéines", type: "infusion", step_temperature: { unit: "C", value: 50 }, step_time: { unit: "min", value: 15 }, water_grain_ratio: { unit: "l/kg", value: 3 } },
    { name: "Saccharification", type: "infusion", step_temperature: { unit: "C", value: 65 }, step_time: { unit: "min", value: 60 }, infuse_temperature: { unit: "F", value: 194 } },
    { name: "Mash-out", type: "temperature", step_temperature: { unit: "C", value: 76 }, step_time: { unit: "min", value: 10 } },
  ];
  const v = calculerVolumes(r, lireMateriel(PILOTE));
  const [premier, second, mashOut] = ecrireEauDesPaliers(r, v).mash!.mash_steps;
  assert.deepEqual(premier!.amount, { unit: "l", value: Math.round(v.eauEmpatage * 10) / 10 });
  assert.deepEqual(premier!.infuse_temperature, { unit: "C", value: Math.round(v.temperatureEau! * 10) / 10 });
  assert.deepEqual(second!.infuse_temperature, { unit: "F", value: 194 }, "90 °C, la température qui entre dans le calcul");
  assert.deepEqual(second!.amount, { unit: "l", value: Math.round(v.infusions[0]!.litres * 10) / 10 });
  assert.equal(mashOut!.amount, undefined);
  // relu, le calcul ne bouge pas
  assert.deepEqual(calculerVolumes(ecrireEauDesPaliers(r, v), lireMateriel(PILOTE)), v);
  assert.ok(r.mash!.mash_steps[0]!.amount === undefined, "la recette passée n'est pas modifiée");
});
