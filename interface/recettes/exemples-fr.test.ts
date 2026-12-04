// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { enFrancais, NOTES_DES_EXEMPLES } from "./exemples-fr.ts";
import { exemple } from "./essais.ts";
import { verifierSchema } from "./schema.ts";

const fichiers = readdirSync(new URL("../../moteur/exemples/", import.meta.url)).filter((f) => f.endsWith(".beerjson"));

test("exemples : chaque note en anglais des recettes d'exemple a sa version française, et le fichier reste valide", () => {
  for (const f of fichiers) {
    const brut = exemple(f.replace(".beerjson", ""));
    const fr = enFrancais(f, brut);
    if (brut.notes) {
      assert.ok(NOTES_DES_EXEMPLES[f]?.notes, `${f} : note sans version française`);
      assert.notEqual(fr.notes, brut.notes);
    }
    for (const h of brut.ingredients.hop_additions ?? []) {
      // Une note de houblon en anglais (des mots anglais courants) doit être traduite ; une note déjà en français reste.
      if (h.notes && /\b(the|not|actual|boil|whirlpool)\b/i.test(h.notes)) {
        assert.ok(fr.ingredients.hop_additions!.every((x) => x.notes !== h.notes), `${f} : « ${h.notes} »`);
      }
    }
    assert.deepEqual(verifierSchema({ beerjson: { version: 2.06, recipes: [fr] } }), { valide: true }, f);
  }
  assert.equal(enFrancais("autre.beerjson", exemple("oatmeal-stout")).notes, exemple("oatmeal-stout").notes, "une autre recette n'est pas touchée");
});
