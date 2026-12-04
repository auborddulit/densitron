// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toGrams } from "#adapters";
import { analyserRecette } from "./analyse.ts";
import { momentAjout } from "./ajouts.ts";
import { beerxmlDe, lireImport, lireXml } from "./beerxml.ts";
import { exemple, CONTEXTE_ESSAI } from "./essais.ts";
import { texteDuFichier } from "./fichiers.ts";

const xml = readFileSync(new URL("./essais/import-brewtarget.xml", import.meta.url), "utf8");

test("BeerXML : un export de Brewtarget donne une recette BeerJSON valide par recette, en français dans le texte", () => {
  const lues = lireImport(xml);
  assert.equal(lues.length, 2);
  assert.deepEqual(lues.map((x) => x.erreur), [null, null]);
  const r = lues[0]!.recette;
  assert.equal(r.name, "Blonde de Val-Claire & houblons");
  assert.equal(r.author, "Alix");
  assert.equal(r.style?.name, "Belgian Blond Ale");
  assert.equal(r.notes, "Essai de Camille : <garder> le sucre en fin d'ébullition.");
  assert.deepEqual(r.ingredients.hop_additions!.map((h) => momentAjout(r, h.timing, { houblon: true }).etape), ["premier-mout", "ebullition", "hopstand", "fermentation"]);
  assert.equal(toGrams(r.ingredients.hop_additions![0]!.amount as never), 30);
  assert.equal(r.ingredients.fermentable_additions[0]!.color?.value, 2.8, "1,6 °L → 1,41 SRM → 2,8 EBC");
  assert.equal(r.mash?.mash_steps.length, 2);
  assert.equal(r.fermentation?.fermentation_steps.length, 2);
  assert.ok(analyserRecette(r, CONTEXTE_ESSAI).calcul.densites.di > 10, "la recette se calcule");
});

test("BeerXML : l'export d'une recette se réimporte avec les mêmes chiffres", () => {
  for (const nom of ["cascade-pale-ale", "oatmeal-stout", "mosaic-smash-neipa"]) {
    const r = exemple(nom);
    const [x] = lireImport(beerxmlDe(r));
    assert.equal(x?.erreur, null, nom);
    const a = analyserRecette(r, CONTEXTE_ESSAI).calcul, b = analyserRecette(x!.recette, CONTEXTE_ESSAI).calcul;
    assert.ok(Math.abs(a.densites.di - b.densites.di) < 0.15, `${nom} DI ${a.densites.di} / ${b.densites.di}`);
    assert.ok(Math.abs(a.amertume.ibu - b.amertume.ibu) < 1.5, `${nom} IBU ${a.amertume.ibu} / ${b.amertume.ibu}`);
    assert.ok(Math.abs(a.couleur.ebc - b.couleur.ebc) < 1.5, `${nom} EBC ${a.couleur.ebc} / ${b.couleur.ebc}`);
  }
});

test("import : un fichier BeerJSON à plusieurs recettes se découpe ; un fichier illisible se dit en français", () => {
  const deux = JSON.stringify({ beerjson: { version: 2.06, recipes: [exemple("oatmeal-stout"), exemple("cascade-pale-ale")] } });
  assert.deepEqual(lireImport(deux).map((x) => x.recette.name), ["Oatmeal Stout", "Cascade Pale Ale"]);
  assert.equal(lireImport(texteDuFichier(exemple("oatmeal-stout"))).length, 1);
  assert.throws(() => lireImport("bonjour"), /ni du BeerXML ni du BeerJSON/);
  assert.throws(() => lireImport("<RECIPES><RECIPE><NAME>x</RECIPE></RECIPES>"), /XML mal formé/);
  assert.throws(() => lireImport("<FOO/>"), /aucune recette BeerXML/);
  const mauvaise = { ...exemple("oatmeal-stout"), type: "inconnu" };
  assert.match(lireImport(JSON.stringify({ beerjson: { version: 2.06, recipes: [mauvaise] } }))[0]!.erreur ?? "", /schéma BeerJSON/);
});

test("XML : entités, CDATA, commentaires et éléments vides se lisent", () => {
  const d = lireXml(`<?xml version="1.0"?><!-- c --><A x="1"><B>&lt;&#233;&#x41;&gt;</B><C/><D><![CDATA[a & b]]></D></A>`);
  const a = d.enfants[0]!;
  assert.equal(a.nom, "A");
  assert.deepEqual(a.enfants.map((e) => [e.nom, e.texte]), [["B", "<éA>"], ["C", ""], ["D", "a & b"]]);
});

test("BeerJSON : un divers importé à 2 cuillères à café arrive en millilitres, à 9,9 mL (ticket n° 55)", () => {
  const r = exemple("oatmeal-stout");
  r.ingredients.miscellaneous_additions![0]!.amount = { unit: "tsp", value: 2 };
  r.ingredients.miscellaneous_additions!.push({ name: "Écorce d'orange", type: "flavor", amount: { unit: "oz", value: 1 } } as never);
  const [lue] = lireImport(JSON.stringify({ beerjson: { version: 1, recipes: [r] } }));
  assert.equal(lue!.erreur, null);
  assert.deepEqual(lue!.recette.ingredients.miscellaneous_additions!.map((d) => d.amount), [{ unit: "ml", value: 9.9 }, { unit: "g", value: 28.3 }]);
});
