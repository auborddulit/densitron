// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOUBLONS, NOMBRE_COURANTS } from "./catalogue.ts";
import { ingredientsUtilises, MONTREES_DU_CATALOGUE, sectionsDuChoix } from "./choix.ts";
import type { EntreeCatalogue } from "./editeur.ts";
import { exemple } from "./essais.ts";

const houblons: EntreeCatalogue[] = HOUBLONS.map((entree) => ({ quoi: "houblon", entree }));

test("choix : les ingrédients de vos recettes, du plus employé au moins employé, une fois par recette", () => {
  const r = [exemple("west-coast-ipa"), exemple("cascade-pale-ale"), exemple("mosaic-smash-neipa")];
  const h = ingredientsUtilises(r, "houblon");
  assert.equal(new Set(h).size, h.length, "chaque nom une fois");
  assert.ok(h.includes("Cascade"));
  // Citra revient deux fois dans la West Coast IPA, mais ne compte qu'une fois pour elle.
  const avecDeuxFois = ingredientsUtilises([exemple("west-coast-ipa")], "houblon");
  assert.equal(avecDeuxFois.filter((n) => n === "Citra").length, 1);
  assert.deepEqual(ingredientsUtilises([], "levure"), []);
});

test("choix : trois sections, sans doublon, la recherche filtre les trois, le catalogue est limité tant qu'on ne cherche pas", () => {
  const courant = HOUBLONS[0]!.name, duCatalogue = HOUBLONS[NOMBRE_COURANTS.houblon + 5]!.name;
  const s = sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [duCatalogue, courant], "");
  assert.deepEqual(s.map((x) => x.titre), ["Dans vos recettes", "Courants", "Catalogue de Brewtarget"]);
  assert.deepEqual(s[0]!.entrees.map((x) => x.entree.name), [duCatalogue, courant], "dans l'ordre de vos recettes");
  assert.ok(!s[1]!.entrees.some((x) => x.entree.name === courant), "pas deux fois");
  assert.ok(!s[2]!.entrees.some((x) => x.entree.name === duCatalogue));
  assert.equal(s[2]!.entrees.length, MONTREES_DU_CATALOGUE);
  assert.equal(s[1]!.entrees.length + s[2]!.entrees.length + s[2]!.autres + 2, houblons.length);
  // Une recherche, sans accents ni majuscules ; une section vide disparaît.
  const r = sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [], "CASCADE");
  assert.ok(r.every((x) => x.entrees.every((e) => /cascade/i.test(e.entree.name))));
  assert.ok(!r.some((x) => x.titre === "Dans vos recettes"));
  assert.deepEqual(sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [], "zzzz"), []);
});
