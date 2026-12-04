// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import type { AjoutDivers, RecetteBeerJson } from "./beerjson.ts";
import { preparerEditeur } from "./editeur.ts";
import { exemple, fichier, CONTEXTE_ESSAI } from "./essais.ts";
import { preparerFiche } from "./fiche.ts";
import { diversEnUnitesDeLAppli } from "./unites.ts";

/** L'Oatmeal Stout, dont l'Irish Moss est mesuré autrement (ticket n° 55). */
const stoutAvec = (amount: { unit: string; value: number }): RecetteBeerJson => {
  const r = exemple("oatmeal-stout");
  r.ingredients.miscellaneous_additions![0]!.amount = amount as AjoutDivers["amount"];
  return r;
};
const valide = (r: RecetteBeerJson, quoi: string) => {
  const v = validateBeerJson(fichier(r));
  assert.ok(v.valid, `${quoi} : ${v.valid ? "" : describeErrors(fichier(r), v.errors)}`);
};

// Deux mesures de chaque unité de volume du schéma BeerJSON, et ce qu'elles font en millilitres (au dixième).
const VOLUMES: [string, string, number][] = [
  ["tsp", "cuillère à café", 9.9],
  ["tbsp", "cuillère à soupe", 29.6],
  ["cup", "tasse", 473.2],
  ["floz", "once liquide", 59.1],
  ["pt", "pinte", 946.4],
  ["qt", "quart", 1892.7],
  ["gal", "gallon", 7570.8],
  ["bbl", "baril", 234696],
  ["ifloz", "once liquide impériale", 56.8],
  ["ipt", "pinte impériale", 1136.5],
  ["iqt", "quart impérial", 2273],
  ["igal", "gallon impérial", 9092.2],
  ["ibbl", "baril impérial", 327318],
];
// Deux mesures de chaque unité de masse non métrique du schéma, et ce qu'elles font en grammes.
const MASSES: [string, string, number][] = [
  ["oz", "once", 56.7],
  ["lb", "livre", 907.2],
];

for (const [unite, nom, ml] of VOLUMES) {
  test(`un divers de 2 « ${unite} » (${nom}) passe en millilitres : ${String(ml).replace(".", ",")} mL, à l'écran comme dans le fichier`, () => {
    const r = diversEnUnitesDeLAppli(stoutAvec({ unit: unite, value: 2 }));
    assert.deepEqual(r.ingredients.miscellaneous_additions![0]!.amount, { unit: "ml", value: ml });
    valide(r, unite);
    const ligne = preparerEditeur(r, CONTEXTE_ESSAI).divers[0]!;
    assert.deepEqual([ligne.quantite, ligne.unite], [ml, "mL"]);
  });
}

for (const [unite, nom, g] of MASSES) {
  test(`un divers de 2 « ${unite} » (${nom}) passe en grammes : ${String(g).replace(".", ",")} g, à l'écran comme dans le fichier`, () => {
    const r = diversEnUnitesDeLAppli(stoutAvec({ unit: unite, value: 2 }));
    assert.deepEqual(r.ingredients.miscellaneous_additions![0]!.amount, { unit: "g", value: g });
    valide(r, unite);
    const ligne = preparerEditeur(r, CONTEXTE_ESSAI).divers[0]!;
    assert.deepEqual([ligne.quantite, ligne.unite], [g, "g"]);
  });
}

test("les unités métriques et les nombres d'unités restent tels quels, et la recette d'origine n'est pas touchée", () => {
  for (const amount of [{ unit: "ml", value: 7 }, { unit: "l", value: 1.5 }, { unit: "g", value: 5 }, { unit: "kg", value: 0.2 }, { unit: "mg", value: 300 }, { unit: "each", value: 2 }]) {
    const depart = stoutAvec(amount);
    assert.deepEqual(diversEnUnitesDeLAppli(depart), depart, amount.unit);
  }
  const depart = stoutAvec({ unit: "tsp", value: 2 });
  const avant = JSON.stringify(depart);
  const r = diversEnUnitesDeLAppli(depart);
  assert.equal(JSON.stringify(depart), avant);
  // rien d'autre ne change que la quantité du divers, et convertir deux fois ne change plus rien
  assert.deepEqual({ ...r, ingredients: { ...r.ingredients, miscellaneous_additions: [] } }, { ...depart, ingredients: { ...depart.ingredients, miscellaneous_additions: [] } });
  assert.deepEqual(diversEnUnitesDeLAppli(r), r);
  // une recette sans divers se rend telle quelle
  const sans = exemple("cascade-pale-ale");
  delete sans.ingredients.miscellaneous_additions;
  assert.deepEqual(diversEnUnitesDeLAppli(sans), sans);
});

test("la fiche montre la quantité d'un divers dans l'unité de l'appli, même quand le fichier dit des cuillères", () => {
  const valeur = (r: RecetteBeerJson) => preparerFiche(r, CONTEXTE_ESSAI).recette.divers[0]!.valeur;
  assert.equal(valeur(stoutAvec({ unit: "tsp", value: 2 })), "9,9 mL");
  assert.equal(valeur(stoutAvec({ unit: "ml", value: 9.9 })), "9,9 mL");
  assert.equal(valeur(stoutAvec({ unit: "ml", value: 250 })), "250 mL");
  assert.equal(valeur(stoutAvec({ unit: "cup", value: 4 })), "946 mL");
  assert.equal(valeur(stoutAvec({ unit: "gal", value: 1 })), "3,8 L");
  assert.equal(valeur(stoutAvec({ unit: "oz", value: 1 })), "28 g");
  assert.equal(valeur(stoutAvec({ unit: "each", value: 2 })), "2 unités");
});
