// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le validateur compilé d'avance est à jour, ne fabrique aucun code à la volée et juge comme celui du moteur.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { validateBeerJson } from "#validate";
import { verifierSchema } from "../interface/recettes/schema.ts";
import { FICHIER_VALIDATEUR, genererValidateur } from "./generer-validateur.ts";

const exemples = new URL("../moteur/exemples/", import.meta.url);
const lire = (f: string): unknown => JSON.parse(readFileSync(new URL(f, exemples), "utf8"));

test("le validateur rangé dans le dépôt est celui que fabrique npm run validateur (sinon, relancez-le)", () => {
  assert.equal(readFileSync(FICHIER_VALIDATEUR, "utf8"), genererValidateur());
});

test("le validateur compilé ne fabrique pas de code à la volée et ne charge aucun module", () => {
  const code = readFileSync(FICHIER_VALIDATEUR, "utf8");
  assert.doesNotMatch(code, /new Function|\beval\(|require\(|^import /m);
});

test("les six recettes d'exemple passent le schéma, comme avec le validateur du moteur", () => {
  for (const f of readdirSync(exemples).filter((f) => f.endsWith(".beerjson"))) {
    assert.equal(validateBeerJson(lire(f)).valid, true, f);
    assert.deepEqual(verifierSchema(lire(f)), { valide: true }, f);
  }
});

test("un fichier abîmé est refusé par les deux validateurs, avec un message en français qui dit où et quoi", () => {
  const base = lire("cascade-pale-ale.beerjson") as { beerjson: { recipes: Record<string, unknown>[] } };
  const recette = () => base.beerjson.recipes[0]!;
  const cas: [string, () => unknown, RegExp][] = [
    ["sans auteur", () => { const c = structuredClone(base); delete (c.beerjson.recipes[0] as Record<string, unknown>).author; return c; }, /\/beerjson\/recipes\/0 : il manque « author »/],
    ["champ inconnu", () => { const c = structuredClone(base); (c.beerjson.recipes[0] as Record<string, unknown>).statut = "brouillon"; return c; }, /« statut » n’existe pas en BeerJSON/],
    ["add_to_whirlpool", () => {
      const c = structuredClone(base);
      const h = (c.beerjson.recipes[0] as { ingredients: { hop_additions: { timing: { use: string } }[] } }).ingredients.hop_additions[0]!;
      h.timing.use = "add_to_whirlpool";
      return c;
    }, /valeur refusée/],
    ["volume en texte", () => { const c = structuredClone(base); (c.beerjson.recipes[0] as { batch_size: { value: unknown } }).batch_size.value = "20"; return c; }, /batch_size\/value : « number » attendu/],
  ];
  assert.ok(recette());
  for (const [nom, fabriquer, attendu] of cas) {
    const fichier = fabriquer();
    assert.equal(validateBeerJson(fichier).valid, false, nom);
    const v = verifierSchema(fichier);
    assert.equal(v.valide, false, nom);
    if (!v.valide) assert.match(v.message, attendu, nom);
  }
});
