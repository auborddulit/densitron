// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { differences } from "./comparaison.ts";
import { changerNom } from "./edition.ts";
import { exemple } from "./essais.ts";

test("deux versions d'une recette se comparent ligne par ligne : seul ce qui diffère est montré", () => {
  const a = exemple("oatmeal-stout");
  const b = changerNom("Stout du dimanche")(exemple("oatmeal-stout"));
  b.ingredients.hop_additions![0]!.amount = { unit: "g", value: 55 };
  const d = differences(a, b);
  assert.deepEqual(d.map(([n]) => n), ["Nom", "Chiffres", "Ingrédients"]);
  assert.deepEqual(d[0], ["Nom", "Oatmeal Stout", "Stout du dimanche"]);
  assert.match(d[2]![1], /East Kent Goldings 40 g/);
  assert.match(d[2]![2], /East Kent Goldings 55 g/);
});

test("deux versions qui ne diffèrent que dans le détail le disent", () => {
  const a = exemple("oatmeal-stout");
  const b = exemple("oatmeal-stout");
  b.mash!.mash_steps[0]!.step_time = { unit: "min", value: 61 };
  assert.deepEqual(differences(a, b), [["Contenu", "identique en apparence", "détails différents (empâtage, eau, fermentation…)"]]);
});
