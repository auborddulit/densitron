// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La fabrication du catalogue (ticket n° 7) : le fabricant retrouvé dans le nom, les pays écrits d'une seule façon,
// en français, et les malts génériques laissés sans fabricant. Les essais du script portent sur des extraits fictifs
// du dossier data/ de Brewtarget ; les derniers relisent le catalogue rangé dans le dépôt.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FABRICANTS, fabricantDuNom, fabriquerCatalogue, paysEnFrancais } from "./generer-catalogue.ts";

type LigneF = [string, string, string | null, number, number, number, 0 | 1, string, string];
type LigneH = [string, number, string];

/** Un faux dossier de Brewtarget, avec ses quatre fichiers et des ingrédients inventés. */
function fauxBrewtarget(): string {
  const racine = mkdtempSync(join(tmpdir(), "faux-brewtarget-"));
  const data = join(racine, "data");
  mkdirSync(data);
  const grain = (name: string, producer: string, origin: string) => ({
    name, fermentable_type: "grain", grain_group: "base", color: { unit: "EBC", value: 6 }, yield_fine_grind: { unit: "%", value: 80 },
    producer, origin,
  });
  writeFileSync(join(data, "DefaultContent005-Fermentables-Recipes.beer"), JSON.stringify({
    DotBeer: {
      fermentables: [
        grain("Weyermann - Malt Imaginaire", "", "Germany"),
        grain("Malt Fictif Générique", "", "US"),
        grain("Malt Inventé - 20L", "", "USA"),
        grain("Malterie Ici - Malt Pâle Fictif", "Malterie Ici", "New Zealand, Canterbury"),
        { name: "Briess DME - Extrait Fictif", fermentable_type: "dry extract", color: { unit: "SRM", value: 3 }, producer: "", origin: "United States of America (USA)" },
        { name: "Muntons LME - Sirop Fictif", fermentable_type: "extract", color: { unit: "SRM", value: 3 }, producer: "", origin: "England" },
        { name: "Fruit Fictif", fermentable_type: "fruit", color: { unit: "SRM", value: 2 }, producer: "", origin: "Pays d'Ailleurs" },
      ],
    },
  }));
  writeFileSync(join(data, "DefaultContent003-Ingredients-Hops-Yeasts.json"), `// un commentaire, comme chez Brewtarget\n${JSON.stringify({
    beerjson: {
      hop_varieties: [
        { name: "Houblon Fictif A", alpha_acid: { unit: "%", value: 5 }, origin: "United States of America (USA)" },
        { name: "Houblon Fictif B", alpha_acid: { unit: "%", value: 5 }, origin: "US" },
        { name: "Houblon Fictif C", alpha_acid: { unit: "%", value: 5 }, origin: "United Kingdom (UK)" },
        { name: "Houblon Fictif D", alpha_acid: { unit: "%", value: 5 }, origin: "England" },
        { name: "Houblon Fictif E", alpha_acid: { unit: "%", value: 5 }, origin: "Czech Replublic (CZH)" },
        { name: "Houblon Fictif F", alpha_acid: { unit: "%", value: 5 }, origin: "Czech Republic" },
        { name: "Houblon Fictif G", alpha_acid: { unit: "%", value: 5 }, origin: "Austria/Slovenia" },
        { name: "Houblon Fictif H", alpha_acid: { unit: "%", value: 5 }, origin: "" },
      ],
      cultures: [{ name: "Levure Fictive", producer: "Labo Fictif", product_id: "LF-1", type: "ale", form: "dry" }],
    },
  })}`);
  writeFileSync(join(data, "DefaultContent004-MoreYeasts.json"), JSON.stringify({ beerjson: {} }));
  writeFileSync(join(data, "DefaultContent001-OriginalDefaultData.xml"), `<?xml version="1.0"?>
<FERMENTABLES><FERMENTABLE><NAME>Simpsons - Grain Fictif</NAME><TYPE>Grain</TYPE><COLOR>3</COLOR><YIELD>80</YIELD><ORIGIN>UK</ORIGIN></FERMENTABLE>
<FERMENTABLE><NAME>Grain Fictif Ancien</NAME><TYPE>Grain</TYPE><COLOR>3</COLOR><YIELD>80</YIELD><ORIGIN>United Kingdom</ORIGIN></FERMENTABLE></FERMENTABLES>
<HOPS><HOP><NAME>Houblon Fictif Ancien</NAME><ALPHA>4</ALPHA><ORIGIN>Germany (GER)</ORIGIN></HOP></HOPS>`);
  return racine;
}

function catalogueFictif() {
  const racine = fauxBrewtarget();
  try {
    return fabriquerCatalogue(racine);
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
}
const fermentescible = (c: ReturnType<typeof catalogueFictif>, nom: string) => (c.sortie.fermentescibles as LigneF[]).find((f) => f[0] === nom);
const houblon = (c: ReturnType<typeof catalogueFictif>, nom: string) => (c.sortie.houblons as LigneH[]).find((h) => h[0] === nom);

test("catalogue : le fabricant écrit au début du nom va dans la case du fabricant, et le nom ne change pas", () => {
  const c = catalogueFictif();
  assert.equal(fermentescible(c, "Weyermann - Malt Imaginaire")?.[7], "Weyermann");
  assert.equal(fermentescible(c, "Briess DME - Extrait Fictif")?.[7], "Briess");
  assert.equal(fermentescible(c, "Muntons LME - Sirop Fictif")?.[7], "Muntons");
  assert.equal(fermentescible(c, "Simpsons - Grain Fictif")?.[7], "Simpsons", "aussi dans la base d'origine (BeerXML)");
});

test("catalogue : un grain générique garde sa case du fabricant vide, un début de nom inconnu ne remplit rien", () => {
  const c = catalogueFictif();
  assert.equal(fermentescible(c, "Malt Fictif Générique")?.[7], "");
  assert.equal(fermentescible(c, "Malt Inventé - 20L")?.[7], "", "« Malt Inventé » n'est pas un fabricant connu");
  assert.equal(fermentescible(c, "Grain Fictif Ancien")?.[7], "");
  assert.equal(fermentescible(c, "Malterie Ici - Malt Pâle Fictif")?.[7], "Malterie Ici", "un fabricant déjà écrit reste le sien");
  assert.equal(fermentescible(c, "Fruit Fictif")?.[7], "");
  // Aucune marque « générique » n'est écrite : la ligne garde ses neuf cases.
  for (const f of c.sortie.fermentescibles as LigneF[]) assert.equal(f.length, 9, f[0]);
});

test("catalogue : chaque pays s'écrit d'une seule façon, en français, pour les malts et les houblons", () => {
  const c = catalogueFictif();
  for (const nom of ["Houblon Fictif A", "Houblon Fictif B"]) assert.equal(houblon(c, nom)?.[2], "États-Unis", nom);
  for (const nom of ["Houblon Fictif C", "Houblon Fictif D"]) assert.equal(houblon(c, nom)?.[2], "Royaume-Uni", nom);
  for (const nom of ["Houblon Fictif E", "Houblon Fictif F"]) assert.equal(houblon(c, nom)?.[2], "Tchéquie", nom);
  assert.equal(houblon(c, "Houblon Fictif Ancien")?.[2], "Allemagne");
  assert.equal(houblon(c, "Houblon Fictif H")?.[2], "");
  assert.equal(fermentescible(c, "Weyermann - Malt Imaginaire")?.[8], "Allemagne");
  for (const nom of ["Malt Fictif Générique", "Malt Inventé - 20L", "Briess DME - Extrait Fictif"]) assert.equal(fermentescible(c, nom)?.[8], "États-Unis", nom);
  for (const nom of ["Muntons LME - Sirop Fictif", "Simpsons - Grain Fictif", "Grain Fictif Ancien"]) assert.equal(fermentescible(c, nom)?.[8], "Royaume-Uni", nom);
  assert.equal(fermentescible(c, "Malterie Ici - Malt Pâle Fictif")?.[8], "Nouvelle-Zélande");
});

test("catalogue : un pays inconnu reste tel quel, et le script le signale", () => {
  const c = catalogueFictif();
  assert.equal(houblon(c, "Houblon Fictif G")?.[2], "Austria/Slovenia");
  assert.equal(fermentescible(c, "Fruit Fictif")?.[8], "Pays d'Ailleurs");
  assert.deepEqual([...c.paysInconnus.keys()].sort(), ["Austria/Slovenia", "Pays d'Ailleurs"]);
});

test("catalogue : aucun ingrédient des extraits ne se perd", () => {
  const c = catalogueFictif();
  assert.equal(c.sortie.fermentescibles.length, 9);
  assert.equal(c.sortie.houblons.length, 9);
  assert.equal(c.sortie.levures.length, 1);
});

test("catalogue : les règles du fabricant et des pays, une à une", () => {
  assert.equal(fabricantDuNom("Coopers LME - Amber"), "Coopers");
  assert.equal(fabricantDuNom("Rahr - 2 Row Malt"), "Rahr");
  assert.equal(fabricantDuNom("Munich Malt - 10L"), "");
  assert.equal(fabricantDuNom("Dry Extract (DME) - Light"), "");
  assert.equal(fabricantDuNom("Weyermannish - Malt"), "", "le nom entier du fabricant, pas un début de mot");
  assert.equal(paysEnFrancais("États-Unis"), "États-Unis", "un pays déjà en français ne bouge pas");
  assert.equal(paysEnFrancais("China (CN)"), "Chine");
  assert.equal(paysEnFrancais("Ukraine (UA)"), "Ukraine");
  assert.equal(paysEnFrancais("Austria/Slovenia"), null);
});

// ── Le catalogue rangé dans le dépôt ─────────────────────────────────────────────────────────────────────────────
const rangé = JSON.parse(readFileSync(new URL("../interface/recettes/catalogue-brewtarget.json", import.meta.url), "utf8")) as {
  fermentescibles: LigneF[]; houblons: LigneH[];
};

test("catalogue rangé : les pays y sont en français, sauf ceux que le script signale", () => {
  const origines = new Set([...rangé.fermentescibles.map((f) => f[8]), ...rangé.houblons.map((h) => h[2])].filter(Boolean));
  const inconnus = [...origines].filter((o) => paysEnFrancais(o) !== o);
  assert.deepEqual(inconnus, ["Austria/Slovenia"]);
});

test("catalogue rangé : un ingrédient dont le nom commence par un fabricant connu a son fabricant", () => {
  for (const f of rangé.fermentescibles) {
    const fab = fabricantDuNom(f[0]);
    if (fab) assert.ok(f[7], `${f[0]} a un fabricant`);
  }
  assert.ok(FABRICANTS.length > 0);
});
