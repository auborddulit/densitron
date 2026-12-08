// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { DIVERS, FERMENTESCIBLES, HOUBLONS, LEVURES, familleDevinee, levureDuCatalogue, profilFermentescible, trouverDansCatalogue } from "./catalogue.ts";
import { plagesDe, STYLES, styleBeerJson, styleDe } from "./styles.ts";
import { exemple } from "./essais.ts";

test("le catalogue a des noms uniques (une levure : nom et laboratoire) et des chiffres plausibles", () => {
  for (const liste of [FERMENTESCIBLES, HOUBLONS, DIVERS] as { name: string }[][]) {
    const noms = liste.map((x) => x.name.toLowerCase());
    assert.equal(new Set(noms).size, noms.length);
  }
  // Le catalogue complet a plusieurs levures du même nom chez des laboratoires différents (« American Ale »).
  const levures = LEVURES.map((x) => `${x.name} ${x.producer}`.toLowerCase());
  assert.equal(new Set(levures).size, levures.length);
  assert.ok(FERMENTESCIBLES.length > 400 && HOUBLONS.length > 250 && LEVURES.length > 500, "le catalogue complet de Brewtarget est là");
  for (const f of FERMENTESCIBLES) {
    assert.ok(f.max_in_batch.value > 0 && f.max_in_batch.value <= 100, f.name);
    assert.ok(f.yield.fine_grind.value >= 0 && f.yield.fine_grind.value <= 100, f.name);
  }
  for (const l of LEVURES) if (l.temperature_range) assert.ok(l.temperature_range.minimum.value <= l.temperature_range.maximum.value, l.name);
});

test("un ingrédient se retrouve dans le catalogue sans majuscules ni accents ; une levure, par sa référence", () => {
  assert.equal(trouverDansCatalogue(FERMENTESCIBLES, "malt de BLE")?.name, "Malt de blé");
  assert.equal(trouverDansCatalogue(FERMENTESCIBLES, "Flocons d'avoine")?.name, "Flocons d’avoine");
  assert.equal(levureDuCatalogue({ name: "S-04 de Fermentis", product_id: "S-04" })?.name, "SafAle S-04");
  assert.equal(levureDuCatalogue({ name: "Levure des Essais", product_id: "ESSAI-000" }), undefined);
  assert.equal(levureDuCatalogue({ name: "Opshaug Farmhouse Yeast", product_id: "WLP518" })?.producer, "White Labs", "le catalogue complet la connaît");
});

test("un fermentescible venu d'ailleurs se reconnaît à son nom : torréfié, caramel, sans enveloppe, Pilsner", () => {
  const p = (name: string, type = "grain", color = 6) => profilFermentescible({ name, type, color: { unit: "EBC", value: color } });
  assert.equal(p("Roasted Barley", "grain", 1300).groupe, "roasted");
  assert.equal(p("Chocolate Malt", "grain", 900).groupe, "roasted");
  assert.equal(p("Caramel / Crystal 60L", "grain", 120).groupe, "caramel");
  assert.equal(p("Carapils (Dextrine)", "grain", 3).groupe, "base");
  assert.ok(p("Flaked Oats").sansEnveloppe && p("Gladfield Wheat Malt").sansEnveloppe && p("Malt de blé").sansEnveloppe);
  assert.ok(!p("Malt chocolat de blé", "grain", 1000).sansEnveloppe);
  assert.ok(p("Malt Pilsner").pilsner && !p("Maris Otter").pilsner);
  assert.equal(p("Malt de blé").max, 70);
  assert.equal(p("Maris Otter Pale").max, null);
  assert.ok(p("Caramel / Crystal 60L", "grain", 120).peutInfuser && !p("Malt Pale Ale").peutInfuser);
  assert.equal(p("Dextrose", "sugar", 0).groupe, null);
});

test("la famille d'un grain se devine par son nom et sa couleur, comme à l'import (ticket n° 8)", () => {
  assert.equal(familleDevinee("Chocolate Malt", "grain", 900), "roasted");
  assert.equal(familleDevinee("CHÂTEAU CARA RUBY", "grain", 50), "caramel");
  assert.equal(familleDevinee("Flaked Maize", "grain", 2), "flaked");
  assert.equal(familleDevinee("Beech Smoked Barley Malt", "grain", 5), "smoked");
  assert.equal(familleDevinee("Midnight Fictif", "grain", 1000), "roasted", "très foncé : torréfié");
  assert.equal(familleDevinee("Pale Ale Malt", "grain", 6), "base");
  assert.equal(familleDevinee("Dextrose", "sugar", 0), null);
  // L'import devine de la même façon.
  for (const [nom, ebc] of [["Chocolate Malt", 900], ["Crystal Fictif", 120], ["Rolled Oats", 3], ["Pale Ale Malt", 6]] as const) {
    assert.equal(profilFermentescible({ name: nom, type: "grain", color: { unit: "EBC", value: ebc } }).groupe, familleDevinee(nom, "grain", ebc), nom);
  }
});

test("le catalogue complet a les malts de BeerProto, et garde la mention du rendement estimé (ticket n° 8)", () => {
  const malteries = new Set(FERMENTESCIBLES.map((f) => (f as { producer?: string }).producer));
  for (const m of ["Castle Malting", "Mouterij Dingemans", "BestMalz", "Weyermann"]) assert.ok(malteries.has(m), m);
  const estimes = FERMENTESCIBLES.filter((f) => f.rendementEstime);
  assert.ok(estimes.length > 0);
  assert.ok(estimes.every((f) => f.type === "grain" && f.yield.fine_grind.value > 0));
  // Les ingrédients courants et ceux de Brewtarget n'en ont pas.
  assert.ok(!FERMENTESCIBLES.find((f) => f.name === "Malt Pilsner")!.rendementEstime);
  assert.ok(!("rendementEstime" in FERMENTESCIBLES.find((f) => f.name === "Malt Pilsner")!));
});

test("les styles BJCP 2021 : plages en °P et EBC, et le style d'une recette d'exemple", () => {
  const stout = STYLES.find((x) => x.code === "16B")!;
  const pl = plagesDe(stout);
  assert.ok(Math.abs(pl.di[0] - 11.2) < 0.1 && Math.abs(pl.di[1] - 15.9) < 0.1, `${pl.di}`);
  assert.deepEqual(pl.ebc.map(Math.round), [43, 79]);
  assert.equal(styleDe(exemple("oatmeal-stout"))?.nom, "Oatmeal Stout");
  assert.deepEqual(styleBeerJson(stout), {
    name: "Oatmeal Stout", category: "Dark British Beer", category_number: 16, style_letter: "B", style_guide: "BJCP 2021", type: "beer",
    original_gravity: { minimum: { unit: "sg", value: 1.045 }, maximum: { unit: "sg", value: 1.065 } },
    final_gravity: { minimum: { unit: "sg", value: 1.01 }, maximum: { unit: "sg", value: 1.018 } },
    international_bitterness_units: { minimum: { unit: "IBUs", value: 25 }, maximum: { unit: "IBUs", value: 40 } },
    color: { minimum: { unit: "SRM", value: 22 }, maximum: { unit: "SRM", value: 40 } },
    alcohol_by_volume: { minimum: { unit: "%", value: 4.2 }, maximum: { unit: "%", value: 5.9 } },
  });
});

test("les balles de riz se reconnaissent à leur nom, en français et en anglais (ticket n° 104)", () => {
  for (const nom of ["Balles de riz", "balle de riz", "Rice Hulls", "Rice hull", "RICE HULLS (Briess)", "Rice husks"]) assert.ok(profilFermentescible({ name: nom, type: "other" }).ballesDeRiz, nom);
  for (const nom of ["Riz en flocons", "Flaked Rice", "Barley Hulls", "Malt de blé"]) assert.ok(!profilFermentescible({ name: nom, type: "grain" }).ballesDeRiz, nom);
  // des balles de riz n'ont pas besoin d'elles-mêmes
  assert.ok(!profilFermentescible({ name: "Rice Hulls", type: "grain" }).sansEnveloppe);
});
