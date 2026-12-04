// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { toGrams } from "#adapters";
import { analyserRecette } from "./analyse.ts";
import { momentAjout } from "./ajouts.ts";
import type { RecetteBeerJson } from "./beerjson.ts";
import { annonceDesSignalements, beerxmlDe, genreLu, lireImport, lireXml } from "./beerxml.ts";
import { exemple, CONTEXTE_ESSAI } from "./essais.ts";
import { texteDuFichier, verifierAvantEnregistrement } from "./fichiers.ts";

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

// ── Ticket n° 39 : le genre et le moment d'un sucre importé ───────────────────────────────────────────────────────
const lire = (nom: string) => readFileSync(new URL(`./essais/${nom}`, import.meta.url), "utf8");
const fermentescibles = (r: RecetteBeerJson) => r.ingredients.fermentable_additions.map((f) => [f.name, f.type, momentAjout(r, f.timing, { grain: f.type === "grain" })]);

test("BeerXML : le genre se lit en français, sans souci des majuscules ni des accents", () => {
  const [lue] = lireImport(lire("import-sucres.xml"));
  assert.equal(lue!.erreur, null);
  assert.deepEqual(lue!.recette.ingredients.fermentable_additions.slice(0, 4).map((f) => [f.name, f.type]), [
    ["Pilsner", "grain"], ["Sucre blanc", "sugar"], ["Extrait clair", "extract"], ["Extrait en poudre", "dry extract"],
  ]);
  for (const [mot, genre] of [["Céréale", "grain"], ["cereale", "grain"], ["Sucre", "sugar"], ["Extrait", "extract"], ["EXTRAIT SEC", "dry extract"], ["Grain", "grain"], ["Sugar", "sugar"], ["Extract", "extract"], ["Dry Extract", "dry extract"], ["Adjunct", "other"], ["Miel", "honey"]] as const) {
    assert.equal(genreLu(mot), genre, mot);
  }
  assert.equal(genreLu("Candi"), null);
  assert.equal(genreLu(""), null);
});

test("BeerXML : un genre absent ou inconnu reste un grain, et l'import le signale en nommant l'ingrédient", () => {
  const [lue] = lireImport(lire("import-sucres.xml"));
  const r = lue!.recette;
  assert.deepEqual(fermentescibles(r).slice(5), [["Sucre candi", "grain", { etape: "empatage" }], ["Flocons du placard", "grain", { etape: "empatage" }]]);
  assert.deepEqual(lue!.signalements, [
    "Genre inconnu pour \"Sucre candi\" : lu comme un grain, à vérifier",
    "Genre inconnu pour \"Flocons du placard\" : lu comme un grain, à vérifier",
    // sans moment, chacun prend celui de son genre, et l'import le dit (ticket n° 82)
    "1 sucre placé à l’ébullition : Sucre blanc",
    "2 extraits placés à l’ébullition : Extrait clair, Extrait en poudre",
  ]);
  // un fichier sans rien à signaler ne signale rien ; le sucre sans moment de l'export de Brewtarget s'annonce (ticket n° 82)
  assert.deepEqual(lireImport(xml).map((x) => x.signalements), [["1 sucre placé à l’ébullition : Candi Sugar, Clear"], []]);
});

test("BeerXML : un sucre sans moment va à l'ébullition, 15 minutes avant la fin, et ne compte pas dans l'eau d'empâtage", () => {
  const [lue] = lireImport(lire("import-sucres.xml"));
  const r = lue!.recette;
  const m = Object.fromEntries(fermentescibles(r).map(([nom, , moment]) => [nom, moment]));
  assert.deepEqual(m["Sucre blanc"], { etape: "ebullition", minutesAvantFin: 15 });
  // celui que le fichier met après l'ébullition garde son moment ; un extrait sans moment prend le sien, 60 minutes avant la fin
  assert.deepEqual(m["Sucre de fin"], { etape: "ebullition", minutesAvantFin: 0 });
  assert.deepEqual(m["Extrait clair"], { etape: "ebullition", minutesAvantFin: 60 });
  assert.deepEqual(r.ingredients.fermentable_additions[1]!.timing, { use: "add_to_boil", step: 1, time: { unit: "min", value: 15 }, duration: { unit: "min", value: 15 } });
  // l'eau d'empâtage ne compte que les grains : Pilsner, et les deux ingrédients lus comme des grains faute de genre
  assert.equal(analyserRecette(r, CONTEXTE_ESSAI).calcul.volumes!.grainKg, 5.8);
  // une ébullition plus courte que 15 minutes : le sucre entre à son début
  const courte = lireImport(lire("import-sucres.xml").replace("<BOIL_TIME>60</BOIL_TIME>", "<BOIL_TIME>10</BOIL_TIME>").replace("<TIME>60</TIME>", "<TIME>10</TIME>"))[0]!.recette;
  assert.deepEqual(fermentescibles(courte)[1], ["Sucre blanc", "sugar", { etape: "ebullition", minutesAvantFin: 10 }]);
});

test("BeerJSON : un sucre, un extrait ou du miel que le fichier place à l'empâtage passent à l'ébullition, 15 minutes avant la fin, et l'import l'annonce", () => {
  const [lue] = lireImport(lire("import-sucre-empatage.beerjson"));
  assert.equal(lue!.erreur, null);
  const r = lue!.recette;
  const quinze = { etape: "ebullition", minutesAvantFin: 15 };
  assert.deepEqual(fermentescibles(r), [
    ["Pilsner", "grain", { etape: "empatage" }],
    ["Sucre candi", "sugar", quinze],
    ["Extrait clair", "extract", quinze],
    ["Miel du rucher", "honey", quinze],
    // sans moment : à l'ébullition, 15 minutes avant la fin, annoncé lui aussi (ticket n° 82)
    ["Dextrose", "sugar", quinze],
    // un moment qui n'est pas l'empâtage se garde
    ["Sucre de garde", "sugar", { etape: "fermentation", declencheur: { type: "jour", jour: 3 } }],
  ]);
  assert.deepEqual(lue!.signalements, [
    "2 sucres placés à l’ébullition : Sucre candi, Dextrose",
    "1 extrait placé à l’ébullition : Extrait clair",
    "1 miel placé à l’ébullition : Miel du rucher",
  ]);
  assert.equal(analyserRecette(r, CONTEXTE_ESSAI).calcul.volumes!.grainKg, 5);
  // deux sucres : un seul signalement, qui les nomme tous les deux
  const deux = JSON.parse(lire("import-sucre-empatage.beerjson")) as { beerjson: { recipes: RecetteBeerJson[] } };
  deux.beerjson.recipes[0]!.ingredients.fermentable_additions[4]!.timing = { use: "add_to_mash" };
  assert.equal(lireImport(JSON.stringify(deux))[0]!.signalements[0], "2 sucres placés à l’ébullition : Sucre candi, Dextrose");
});

test("import : le fichier BeerJSON enregistré porte le genre et le moment corrigés, et reste valide au schéma", () => {
  for (const nom of ["import-sucres.xml", "import-sucre-empatage.beerjson"]) {
    const [lue] = lireImport(lire(nom));
    assert.equal(verifierAvantEnregistrement(lue!.recette).valide, true, nom);
    const relue = (JSON.parse(texteDuFichier(lue!.recette)) as { beerjson: { recipes: RecetteBeerJson[] } }).beerjson.recipes[0]!;
    const sucre = relue.ingredients.fermentable_additions.find((f) => f.name === (nom.endsWith(".xml") ? "Sucre blanc" : "Sucre candi"))!;
    assert.equal(sucre.type, "sugar", nom);
    assert.equal(sucre.timing?.use, "add_to_boil", nom);
    assert.deepEqual(sucre.timing?.time, { unit: "min", value: 15 }, nom);
    assert.ok(!texteDuFichier(lue!.recette).includes("add_to_whirlpool"));
  }
});

test("import : chaque signalement nomme l'ingrédient, et l'annonce de l'import les porte tous", () => {
  const [xmlLue] = lireImport(lire("import-sucres.xml"));
  const [jsonLue] = lireImport(lire("import-sucre-empatage.beerjson"));
  for (const s of xmlLue!.signalements) assert.match(s, /"(Sucre candi|Flocons du placard)"| : (Sucre blanc|Extrait clair, Extrait en poudre)$/);
  for (const s of jsonLue!.signalements) assert.match(s, / : (Sucre candi, Dextrose|Extrait clair|Miel du rucher)$/);
  // une seule recette : ses signalements, en phrases
  assert.equal(annonceDesSignalements([jsonLue!]), "2 sucres placés à l’ébullition : Sucre candi, Dextrose. 1 extrait placé à l’ébullition : Extrait clair. 1 miel placé à l’ébullition : Miel du rucher.");
  // plusieurs recettes : chaque signalement dit sa recette
  assert.equal(annonceDesSignalements([xmlLue!, { recette: jsonLue!.recette, signalements: [jsonLue!.signalements[0]!] }]),
    "« Triple des Essais » : Genre inconnu pour \"Sucre candi\" : lu comme un grain, à vérifier. « Triple des Essais » : Genre inconnu pour \"Flocons du placard\" : lu comme un grain, à vérifier. « Triple des Essais » : 1 sucre placé à l’ébullition : Sucre blanc. « Triple des Essais » : 2 extraits placés à l’ébullition : Extrait clair, Extrait en poudre. « Blonde forte des Essais » : 2 sucres placés à l’ébullition : Sucre candi, Dextrose.");
  // rien à signaler : rien à annoncer
  assert.equal(annonceDesSignalements([lireImport(xml)[1]!]), "");
  assert.equal(annonceDesSignalements([]), "");
});

test("import : du miel sans moment arrive en fin d'ébullition, et l'import le dit ; chaque genre prend le moment du catalogue (ticket n° 82)", () => {
  const [lue] = lireImport(lire("import-sans-moment.xml"));
  assert.equal(lue!.erreur, null);
  const r = lue!.recette;
  assert.deepEqual(fermentescibles(r), [
    // un grain sans moment reste empâté, sans annonce
    ["Pale Ale", "grain", { etape: "empatage" }],
    ["Flocons d'avoine", "other", { etape: "empatage" }],
    ["Miel de fleurs", "honey", { etape: "ebullition", minutesAvantFin: 0 }],
    ["Miel de châtaignier", "honey", { etape: "ebullition", minutesAvantFin: 0 }],
    // l'extrait : 60 minutes avant la fin, comme au catalogue, même dans une ébullition de 90 minutes
    ["Extrait ambré", "extract", { etape: "ebullition", minutesAvantFin: 60 }],
    ["Dextrose", "sugar", { etape: "ebullition", minutesAvantFin: 15 }],
    ["Purée de mûre", "fruit", { etape: "fermentation", declencheur: { type: "jour", jour: 3 } }],
    ["Jus de pomme", "juice", { etape: "fermentation", declencheur: { type: "jour", jour: 3 } }],
    // un moment donné par le fichier se garde, sans annonce
    ["Miel de fin", "honey", { etape: "ebullition", minutesAvantFin: 0 }],
  ]);
  assert.deepEqual(lue!.signalements, [
    "1 sucre placé à l’ébullition : Dextrose",
    "1 extrait placé à l’ébullition : Extrait ambré",
    "2 miels placés à l’ébullition : Miel de fleurs, Miel de châtaignier",
    "1 fruit placé en fermentation : Purée de mûre",
    "1 jus placé en fermentation : Jus de pomme",
    "1 ingrédient (flocons et autres) placé à l’empâtage : Flocons d'avoine",
  ]);
  assert.equal(annonceDesSignalements([lue!]).split(". ").length, 6);
  assert.equal(verifierAvantEnregistrement(r).valide, true);
  // le miel est écrit à la fin de l'ébullition dans le fichier
  const miel = r.ingredients.fermentable_additions[2]!;
  assert.equal(miel.timing?.use, "add_to_boil");
  assert.deepEqual(miel.timing?.time, { unit: "min", value: 0 });

  // BeerJSON : mêmes règles pour un fermentescible sans moment
  const o = JSON.parse(lire("import-sucre-empatage.beerjson")) as { beerjson: { recipes: RecetteBeerJson[] } };
  const liste = o.beerjson.recipes[0]!.ingredients.fermentable_additions;
  for (const f of liste) if (f.name !== "Pilsner") delete f.timing;
  liste.push(
    { name: "Flocons d'orge", type: "other", yield: { fine_grind: { unit: "%", value: 70 } }, color: { unit: "EBC", value: 2 }, amount: { unit: "kg", value: 0.3 } },
    { name: "Malt sans moment", type: "grain", yield: { fine_grind: { unit: "%", value: 80 } }, color: { unit: "EBC", value: 5 }, amount: { unit: "kg", value: 0.2 } },
  );
  const [json] = lireImport(JSON.stringify(o));
  assert.equal(json!.erreur, null);
  const m = Object.fromEntries(fermentescibles(json!.recette).map(([nom, , moment]) => [nom, moment]));
  assert.deepEqual(m["Miel du rucher"], { etape: "ebullition", minutesAvantFin: 0 });
  assert.deepEqual(m["Extrait clair"], { etape: "ebullition", minutesAvantFin: 60 });
  assert.deepEqual(m["Sucre candi"], { etape: "ebullition", minutesAvantFin: 15 });
  assert.deepEqual(m["Flocons d'orge"], { etape: "empatage" });
  assert.deepEqual(m["Malt sans moment"], { etape: "empatage" });
  assert.equal("timing" in json!.recette.ingredients.fermentable_additions.at(-1)!, false);
  assert.deepEqual(json!.signalements, [
    "3 sucres placés à l’ébullition : Sucre candi, Dextrose, Sucre de garde",
    "1 extrait placé à l’ébullition : Extrait clair",
    "1 miel placé à l’ébullition : Miel du rucher",
    "1 ingrédient (flocons et autres) placé à l’empâtage : Flocons d'orge",
  ]);
});
