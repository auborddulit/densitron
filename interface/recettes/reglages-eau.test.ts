// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import { analyserRecette } from "./analyse.ts";
import { FERMENTESCIBLES } from "./catalogue.ts";
import { ajouterFermentescible } from "./edition.ts";
import { exemple, fichier, CONTEXTE_ESSAI } from "./essais.ts";
import { contexteEau, finaliserEau, libelleRapport, modifierTraitement, passerALaMain, positionDuRapport, rapportDeLaPosition, reglagesParDefaut, revenirAuCalcul } from "./reglages-eau.ts";
import { lireTraitement } from "./traitement.ts";

test("le curseur malté ↔ amer va de 0,25 à 9, et se relit à sa place", () => {
  assert.equal(rapportDeLaPosition(0), 0.3);
  assert.equal(rapportDeLaPosition(100), 9);
  assert.equal(rapportDeLaPosition(50), 1.5);
  assert.ok(Math.abs(positionDuRapport(1.5) - 50) < 0.1);
  assert.deepEqual([0.4, 0.7, 1, 2, 5].map(libelleRapport), ["Très malté", "Malté", "Équilibré", "Amer", "Très amer"]);
});

test("à la main : le traitement calculé s'écrit, puis un sel se règle seul ; revenir au calcul l'efface", () => {
  const r = exemple("oatmeal-stout");
  const g = reglagesParDefaut(r);
  assert.deepEqual(g, { auto: true, rapport: null });
  const main = passerALaMain(g, CONTEXTE_ESSAI)(r);
  const t = lireTraitement(main)!;
  assert.ok(t !== null && t.acideEmpatage > 0);
  const plus = modifierTraitement((x) => ({ ...x, empatage: { ...x.empatage, gypse: 3 } }), CONTEXTE_ESSAI)(main);
  assert.equal(lireTraitement(plus)!.empatage.gypse, 3);
  assert.equal(lireTraitement(plus)!.acideEmpatage, t.acideEmpatage, "le reste ne bouge pas");
  // en mode manuel, l'analyse lit ce qui est écrit
  assert.equal(analyserRecette(plus, contexteEau({ auto: false, rapport: null }, CONTEXTE_ESSAI)).eau!.traitement.empatage.gypse, 3);
  assert.equal(lireTraitement(revenirAuCalcul()(plus)), null);
  assert.deepEqual(reglagesParDefaut(plus), { auto: false, rapport: null });
});

test("à l'enregistrement, le traitement suit les volumes définitifs de la recette, et le fichier reste valide", () => {
  const r = exemple("oatmeal-stout");
  const avant = finaliserEau(r, { auto: true, rapport: null }, CONTEXTE_ESSAI);
  const plusGrand = finaliserEau(ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Maris Otter")!, 1)(r), { auto: true, rapport: null }, CONTEXTE_ESSAI);
  for (const x of [avant, plusGrand]) {
    const v = validateBeerJson(fichier(x));
    assert.ok(v.valid, v.valid ? "" : describeErrors(fichier(x), v.errors));
  }
  const eau = (x: typeof r) => x.ingredients.water_additions![0]!.amount!.value;
  assert.ok(eau(plusGrand) > eau(avant), "plus de grain, plus d'eau");
  assert.ok(lireTraitement(plusGrand)!.acideEmpatage > lireTraitement(avant)!.acideEmpatage, "plus de grain, plus d'acide");
});
