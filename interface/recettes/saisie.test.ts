// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { formaterSaisie, lireNombre, lireNombreEntre } from "./saisie.ts";

test("un nombre se saisit avec une virgule ou un point, avec ou sans espace de milliers", () => {
  assert.equal(lireNombre("4,25"), 4.25);
  assert.equal(lireNombre("4.25"), 4.25);
  assert.equal(lireNombre(" 1 200 "), 1200);
  assert.equal(lireNombre("1 200,5"), 1200.5);
  assert.equal(lireNombre(",5"), 0.5);
  assert.equal(lireNombre("12"), 12);
});

test("une saisie qui n'est pas un nombre ne se lit pas : elle n'est ni vidée ni tronquée", () => {
  for (const t of ["", "abc", "4,2,5", "4kg", "1e3", "--2", "."]) assert.equal(lireNombre(t), null, t);
});

test("une saisie hors de ses bornes est refusée", () => {
  assert.equal(lireNombreEntre("0", 0.001, 100), null);
  assert.equal(lireNombreEntre("101", 0, 100), null);
  assert.equal(lireNombreEntre("72", 0, 100), 72);
});

test("un nombre se remet dans un champ avec une virgule, sans zéros inutiles, et se relit tel quel", () => {
  assert.equal(formaterSaisie(3.8, 3), "3,8");
  assert.equal(formaterSaisie(1200, 1), "1200");
  assert.equal(formaterSaisie(0.25, 3), "0,25");
  for (const v of [3.8, 1200, 0.25, 66.5]) assert.equal(lireNombre(formaterSaisie(v, 3)), v);
});
