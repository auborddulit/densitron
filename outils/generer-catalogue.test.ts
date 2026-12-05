// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La fabrication du catalogue (ticket n° 7) : le fabricant retrouvé dans le nom, les pays écrits d'une seule façon,
// en français, et les malts génériques laissés sans fabricant. Puis les malts de BeerProto (ticket n° 8) : le
// nettoyage, la fusion des doublons, le rendement converti ou estimé. Les essais du script portent sur des extraits
// fictifs du dossier data/ de Brewtarget et de malts.csv ; les derniers relisent le catalogue rangé dans le dépôt.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FABRICANTS, fabricantDuNom, fabriquerCatalogue, lireCsv, nomDuMalt, paysEnFrancais, rendementDeLExtrait, valeurDuMilieu } from "./generer-catalogue.ts";
import { FERMENTESCIBLES, NOMBRE_COURANTS } from "../interface/recettes/catalogue.ts";

type LigneF = [string, string, string | null, number, number, number, 0 | 1, string, string, 1?];
type LigneH = [string, number, string];

/** Un faux dossier de Brewtarget, avec ses quatre fichiers et des ingrédients inventés. */
function fauxBrewtarget(autres: Record<string, unknown>[] = []): string {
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
        ...autres,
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

// ── Les malts de BeerProto (ticket n° 8) ─────────────────────────────────────────────────────────────────────────
const ENTETE = `ID,Name,Producer,Group,Type,Standard (ASBC/EBC/ION),Moisture (%),"Extract, F.G. dry (%)",Extract (L/KG),Fine-coarse difference (EBC),Potential (SG),Color (EBC),Diastatic power (ºWK),Protein Total (%),Soluble protein (%),Total Nitrogen (%),Soluble Nitrogen (mg/100g),Max in Batch (%),FAN (mg/g),Alpha Amylase (Dry min),Beta Glucans (mg/l),Saccharification time (min),Viscosity (mPa.s),DMS-P,Kolbach Index,Friability (%),Wort pH,Country,Notes,`;
/** Une ligne de malts.csv : nom, malterie, groupe, extrait sur sec, extrait en L°/kg, couleur EBC, taux maximal, pays, notes. */
const malt = (nom: string, malterie: string, groupe: string, extrait: string, lkg: string, ebc: string, max: string, pays: string, notes = "") => {
  const c = Array<string>(30).fill("");
  [c[0], c[1], c[2], c[3], c[4], c[5], c[7], c[8], c[11], c[17], c[27], c[28]] = ["id", nom, malterie, groupe, "grain", "EBC", extrait, lkg, ebc, max, pays, notes];
  return c.map((x) => (/[",\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join(",");
};
const MALTS_FICTIFS = [
  ENTETE,
  malt("Pilsen Malt", "Malterie Fictive", "base", "80.5", "", "7", "100", "Brazil", "Des notes, avec une virgule et des \"guillemets\"\nsur deux lignes."),
  malt("Pilsen Malt", "Autre Malterie", "base", "81", "", "4", "", "Denmark"),
  malt("BEST Munich ", "BestMalz", "base", "80", "", "15", "100", "Germany"),
  malt("BEST Chit Malt i", "BestMalz", "specialty", "78", "", "3", "15", "Germany"),
  malt("BEST Biscuit Mal", "BestMalz", "specialty", "", "", "60", "20", "Germany"),
  malt("CHÂTEAU FICTIF 2RS", "Castle Malting", "base", "81", "", "3", "100", "Belgium"),
  malt("GoldSwaen©Fictif", "The Swaen", "caramel", "", "", "120", "", "Netherlands"),
  malt("BlackSwaen©Fictif", "The Swaen", "roasted", "70", "", "1200", "5", "Netherlands"),
  malt("Weyermann® Malt  Imaginaire ®", "Weyermann", "base", "79", "", "6", "100", "Germany"),
  malt("Grain Fictif", "Simpsons Malt", "", "79", "", "5", "100", "UK"),
  malt("Rahr Pale Fictif", "Rahr Malting Co", "", "", "", "6", "100", "US"),
  malt("Western Fictif", "Great Western", "", "80", "", "4", "100", "US"),
  malt("Caramel Fictif 80", "Malterie Fictive", "caramel", "76", "", "80", "20", "Ireland"),
  malt("Caramel Sans Rendement", "Malterie Fictive", "caramel", "", "", "150", "15", "Chile"),
  malt("Chocolate Fictif", "Malterie Fictive", "", "", "", "900", "", ""),
  malt("Ale Converti", "Malterie Fictive", "base", "", "307.2", "6", "100", "UK"),
  malt("Ale Trop Riche", "Malterie Fictive", "base", "", "360", "6", "100", "UK"),
  malt("Malt Sans Couleur", "Malterie Fictive", "base", "80", "", "", "100", "UK"),
  malt("Lager Fictif", "Malterie Fictive", "base", "80", "", "4.1", "100", "UK"),
  malt("Lager Fictif", "Malterie Fictive", "base", "81", "", "13.5", "100", "UK"),
  malt("Dutch Fictif", "The Swaen", "base", "80", "", "5", "100", "Netherlands"),
].join("\n");

/** Le faux Brewtarget, avec deux malts de The Swaen en plus, et le faux malts.csv à côté. */
function catalogueAvecMalts() {
  const racine = fauxBrewtarget([
    { name: "Black Swaen Fictif malt", fermentable_type: "grain", color: { unit: "EBC", value: 1100 }, yield_fine_grind: { unit: "%", value: 71 }, producer: "The Swaen", origin: "Netherlands" },
    { name: "Swaen Hollandais Fictif", fermentable_type: "grain", color: { unit: "EBC", value: 5 }, yield_fine_grind: { unit: "%", value: 80 }, producer: "The Swaen", origin: "Netherlands" },
  ]);
  try {
    writeFileSync(join(racine, "malts.csv"), MALTS_FICTIFS);
    const table: [string, string, string][] = [["The Swaen", "Dutch Fictif", "Swaen Hollandais Fictif"]];
    return { seul: fabriquerCatalogue(racine), avec: fabriquerCatalogue(racine, join(racine, "malts.csv"), table) };
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
}
const ligne = (c: ReturnType<typeof catalogueFictif>, nom: string) => (c.sortie.fermentescibles as LigneF[]).find((f) => f[0] === nom);

test("beerproto : le fichier se lit, guillemets, virgules et retours à la ligne compris", () => {
  const lignes = lireCsv(MALTS_FICTIFS);
  assert.equal(lignes.length, 21);
  assert.equal(lignes[0]!["Name"], "Pilsen Malt");
  assert.equal(lignes[0]!["Notes"], "Des notes, avec une virgule et des \"guillemets\"\nsur deux lignes.");
  assert.equal(lignes[0]!["Country"], "Brazil");
  assert.equal(lignes[0]!["Extract, F.G. dry (%)"], "80.5");
});

test("beerproto : aucun ingrédient déjà présent ne disparaît ni ne change, la seconde source n'ajoute que ce qui manque", () => {
  const { seul, avec } = catalogueAvecMalts();
  const avant = seul.sortie.fermentescibles as LigneF[], apres = avec.sortie.fermentescibles as LigneF[];
  for (const f of avant) assert.deepEqual(apres.find((g) => g[0] === f[0]), f, f[0]);
  assert.deepEqual(avec.sortie.houblons, seul.sortie.houblons);
  assert.deepEqual(avec.sortie.levures, seul.sortie.levures);
  // Un malt présent des deux côtés garde sa ligne : même fabricant et même nom une fois nettoyé.
  assert.equal(apres.filter((f) => /imaginaire/i.test(f[0])).length, 1, "Weyermann® Malt Imaginaire ® = Weyermann - Malt Imaginaire");
  assert.equal(apres.filter((f) => /grain fictif$/i.test(f[0])).length, 1, "Grain Fictif (Simpsons Malt) = Simpsons - Grain Fictif");
  assert.equal(apres.filter((f) => /black ?swaen.?fictif/i.test(f[0])).length, 1, "BlackSwaen©Fictif = Black Swaen Fictif malt");
  assert.equal(ligne(avec, "Black Swaen Fictif malt")?.[4], 71, "la ligne de Brewtarget reste");
  // La courte table des cas restants : « Dutch Fictif » de The Swaen est « Swaen Hollandais Fictif ».
  assert.ok(!apres.some((f) => /dutch fictif/i.test(f[0])));
  assert.ok(apres.some((f) => f[0] === "Swaen Hollandais Fictif"));
  assert.deepEqual(avec.beerproto.dejaPresents.map((x) => x.nom).sort(), ["BlackSwaen©Fictif", "Dutch Fictif", "Grain Fictif", "Weyermann® Malt Imaginaire®"]);
});

test("beerproto : le fabricant s'écrit devant le nom, sauf quand le nom commence par lui ou par sa marque", () => {
  const { avec } = catalogueAvecMalts();
  assert.ok(ligne(avec, "Malterie Fictive - Pilsen Malt"));
  assert.ok(ligne(avec, "Autre Malterie - Pilsen Malt"), "un même nom chez deux malteries donne deux lignes");
  for (const nom of ["BEST Munich", "CHÂTEAU FICTIF 2RS", "GoldSwaen©Fictif", "Rahr Pale Fictif"]) assert.ok(ligne(avec, nom), nom);
  assert.equal(nomDuMalt("Munich Malt", "Thomas Fawcett"), "Thomas Fawcett - Munich Malt");
  assert.equal(nomDuMalt("Weyermann® Munich", "Weyermann"), "Weyermann® Munich");
  assert.equal(nomDuMalt("Viking Pale Ale", "Viking Malt"), "Viking Pale Ale");
  assert.equal(nomDuMalt("Planet - Pale Ale Malt", "Muntons"), "Muntons - Planet - Pale Ale Malt");
  assert.equal(fabricantDuNom(nomDuMalt("Planet - Pale Ale Malt", "Muntons")), "Muntons");
});

test("beerproto : les noms se nettoient, espaces en trop et noms tronqués", () => {
  const { avec } = catalogueAvecMalts();
  assert.ok(ligne(avec, "BEST Munich"));
  assert.ok(ligne(avec, "BEST Chit Malt"));
  assert.ok(ligne(avec, "BEST Biscuit Malt"));
  assert.equal(nomDuMalt("  Wheat   Malt  ", "Muntons"), "Muntons - Wheat Malt");
  assert.equal(nomDuMalt("Weyermann® CARABELGE ®", "Weyermann"), "Weyermann® CARABELGE®");
  for (const f of avec.sortie.fermentescibles as LigneF[]) assert.equal(f[0], f[0].replace(/\s+/g, " ").trim(), f[0]);
});

test("beerproto : un seul nom par fabricant, et les pays en français", () => {
  const { avec } = catalogueAvecMalts();
  assert.equal(ligne(avec, "Western Fictif")?.[7] ?? ligne(avec, "Great Western Malting - Western Fictif")?.[7], "Great Western Malting");
  assert.equal(ligne(avec, "Rahr Pale Fictif")?.[7], "Rahr");
  assert.equal(ligne(avec, "BEST Munich")?.[7], "BestMalz");
  assert.equal(ligne(avec, "Malterie Fictive - Pilsen Malt")?.[8], "Brésil");
  assert.equal(ligne(avec, "Autre Malterie - Pilsen Malt")?.[8], "Danemark");
  assert.equal(ligne(avec, "Malterie Fictive - Caramel Fictif 80")?.[8], "Irlande");
  assert.equal(ligne(avec, "Malterie Fictive - Caramel Sans Rendement")?.[8], "Chili");
  assert.equal(ligne(avec, "Malterie Fictive - Chocolate Fictif")?.[8], "", "un pays absent reste vide");
  assert.deepEqual([...avec.paysInconnus.keys()].sort(), ["Austria/Slovenia", "Pays d'Ailleurs"]);
});

test("beerproto : couleur, taux maximal et groupe ; un malt sans couleur n'entre pas", () => {
  const { avec } = catalogueAvecMalts();
  const pils = ligne(avec, "Malterie Fictive - Pilsen Malt")!;
  assert.deepEqual(pils, ["Malterie Fictive - Pilsen Malt", "grain", "base", 7, 80.5, 100, 1, "Malterie Fictive", "Brésil"]);
  assert.equal(ligne(avec, "Autre Malterie - Pilsen Malt")?.[5], 100, "sans taux maximal : 100 %");
  assert.equal(ligne(avec, "BEST Chit Malt")?.[5], 15);
  assert.equal(ligne(avec, "Malterie Fictive - Chocolate Fictif")?.[2], null, "un groupe absent de la source n'est pas écrit");
  assert.equal(ligne(avec, "Malterie Fictive - Malt Sans Couleur"), undefined);
  assert.deepEqual(avec.beerproto.sansCouleur.map((x) => x.nom), ["Malt Sans Couleur"]);
  // Un malt caramel ou torréfié peut s'infuser, comme le devine l'import ; les autres s'empâtent.
  assert.equal(ligne(avec, "Malterie Fictive - Caramel Fictif 80")?.[6], 0);
  assert.equal(ligne(avec, "BlackSwaen©Fictif"), undefined);
  assert.equal(ligne(avec, "Malterie Fictive - Chocolate Fictif")?.[6], 0);
  assert.equal(ligne(avec, "CHÂTEAU FICTIF 2RS")?.[6], 1);
});

test("beerproto : un nom en double chez une malterie ne garde que sa première ligne", () => {
  const { avec } = catalogueAvecMalts();
  const lager = (avec.sortie.fermentescibles as LigneF[]).filter((f) => f[0] === "Malterie Fictive - Lager Fictif");
  assert.equal(lager.length, 1);
  assert.equal(lager[0]![3], 4.1);
  assert.deepEqual(avec.beerproto.doublons.map((x) => `${x.nom} (${x.malterie})`), ["Lager Fictif (Malterie Fictive)"]);
});

test("beerproto : l'extrait en L°/kg se convertit par rapport au saccharose ; au-dessus de 85 %, il est tenu pour une erreur", () => {
  assert.equal(rendementDeLExtrait(384), 100);
  assert.equal(rendementDeLExtrait(307.2), 80);
  assert.equal(rendementDeLExtrait(308), 80.2);
  const { avec } = catalogueAvecMalts();
  const converti = ligne(avec, "Malterie Fictive - Ale Converti")!;
  assert.equal(converti[4], 80);
  assert.equal(converti.length, 9, "un rendement converti n'est pas une estimation");
  const trop = ligne(avec, "Malterie Fictive - Ale Trop Riche")!;
  assert.equal(trop[9], 1, "au-dessus de 85 % : rendement estimé");
  assert.deepEqual(avec.beerproto.tropRiches.map((x) => x.nom), ["Ale Trop Riche"]);
});

test("beerproto : sans rendement, la valeur du milieu de la famille, devinée comme à l'import, et la mention « estimé »", () => {
  assert.equal(valeurDuMilieu([3, 1, 2]), 2);
  assert.equal(valeurDuMilieu([70, 74, 72, 70]), 71);
  const { avec } = catalogueAvecMalts();
  const grains = (avec.sortie.fermentescibles as LigneF[]).filter((f) => f[1] === "grain" && f[9] !== 1);
  // Les ingrédients courants comptent, classés de la même façon.
  const courants = FERMENTESCIBLES.slice(0, NOMBRE_COURANTS.fermentescible).filter((f) => f.type === "grain");
  const caramel = [...grains.filter((f) => f[2] === "caramel").map((f) => f[4]), ...courants.filter((f) => f.grain_group === "caramel").map((f) => f.yield.fine_grind.value)];
  assert.deepEqual(caramel.sort(), [72, 74, 75, 75, 76]);
  const sans = ligne(avec, "Malterie Fictive - Caramel Sans Rendement")!;
  assert.equal(sans[4], 75);
  assert.equal(sans[9], 1);
  assert.equal(ligne(avec, "GoldSwaen©Fictif")?.[4], 75);
  // Sans groupe dans la source, la famille se devine par le nom et la couleur : « Chocolate », torréfié.
  const choco = ligne(avec, "Malterie Fictive - Chocolate Fictif")!;
  assert.equal(choco[9], 1);
  assert.equal(choco[4], 71, "torréfiés : Black Swaen Fictif 71, courants 70, 70, 70, 72, 73, 74");
  assert.equal(ligne(avec, "BEST Biscuit Malt")?.[9], 1);
  // Un rendement donné par la source n'est pas une estimation.
  assert.equal(ligne(avec, "Malterie Fictive - Pilsen Malt")!.length, 9);
  assert.deepEqual(avec.beerproto.estimes.map((x) => x.nom).sort(), ["Ale Trop Riche", "BEST Biscuit Malt", "Caramel Sans Rendement", "Chocolate Fictif", "GoldSwaen©Fictif", "Rahr Pale Fictif"]);
});

test("beerproto : la source du catalogue nomme BeerProto et sa licence", () => {
  const { seul, avec } = catalogueAvecMalts();
  assert.match(seul.sortie.source, /^Brewtarget \(GPL v3\)/);
  assert.doesNotMatch(seul.sortie.source, /BeerProto/);
  assert.match(avec.sortie.source, /^Brewtarget \(GPL v3\).*BeerProto \(MIT\), https:\/\/github\.com\/beerproto\/dataset, fermentables\/malts\.csv/);
  assert.equal(avec.beerproto.ajoutes, avec.sortie.fermentescibles.length - seul.sortie.fermentescibles.length);
});

test("catalogue rangé : les malts de BeerProto y sont, et un rendement estimé se marque d'une dixième case", () => {
  assert.match((JSON.parse(readFileSync(new URL("../interface/recettes/catalogue-brewtarget.json", import.meta.url), "utf8")) as { source: string }).source, /BeerProto \(MIT\)/);
  const malteries = new Set(rangé.fermentescibles.map((f) => f[7]));
  for (const m of ["Castle Malting", "Mouterij Dingemans", "BestMalz", "Weyermann", "Malteurop", "Great Western Malting"]) assert.ok(malteries.has(m), m);
  for (const m of ["Simpsons Malt", "Rahr Malting Co", "Great Western"]) assert.ok(!malteries.has(m), m);
  for (const f of rangé.fermentescibles) {
    assert.ok(f.length === 9 || (f.length === 10 && f[9] === 1), f[0]);
    assert.ok(f[4] <= 100, f[0]);
  }
  const noms = rangé.fermentescibles.map((f) => f[0].toLowerCase());
  assert.equal(new Set(noms).size, noms.length, "chaque nom une seule fois");
});
