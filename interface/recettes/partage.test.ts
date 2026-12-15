// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { toGrams, toKilograms, toLiters } from "#adapters";
import { analyserRecette } from "./analyse.ts";
import { etapesEbullition, timingDe, type MomentAjout } from "./ajouts.ts";
import type { AjoutFermentescible, AjoutHoublon, RecetteBeerJson } from "./beerjson.ts";
import { exemple, PILOTE, CONTEXTE_ESSAI, EAU_ESSAI } from "./essais.ts";
import { verifierSchema } from "./schema.ts";
import { beerjsonDePartage, markdownDePartage, mettreALEchelle, NOM_PROFIL_VISE, nomSansFabricant, sansProfilVise } from "./partage.ts";
import { REGLAGES_PAR_DEFAUT, contexteDesReglages } from "./reglages.ts";

const contexte = { ...contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI }, [PILOTE]) };
const EXEMPLES = ["brewdog-punk-ipa-2007", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"];
const options = { licence: "cc0" as const, notes: false };
const fiche = (r: RecetteBeerJson, c = contexte) => markdownDePartage(r, c, options);

/** Les lignes du premier tableau qui suit le texte `apres` (un titre, une phrase), sans la tête ni la ligne de tirets. */
function tableau(md: string, apres: string | RegExp): { tete: string[]; lignes: string[][] } {
  const debut = typeof apres === "string" ? md.indexOf(apres) : md.search(apres);
  assert.ok(debut >= 0, `« ${String(apres)} » est dans la fiche`);
  const l = md.slice(debut).split("\n");
  const k = l.findIndex((x) => x.startsWith("|"));
  const bloc: string[] = [];
  for (let i = k; i < l.length && l[i]!.startsWith("|"); i++) bloc.push(l[i]!);
  const cellules = (x: string) => x.slice(1, -1).split(" | ").map((c) => c.trim());
  return { tete: cellules(bloc[0]!), lignes: bloc.slice(2).map(cellules) };
}
const nombre = (t: string) => Number(t.replace(/ /g, " ").replace(/[^\d,.-]/g, "").replace(",", "."));
const colonne = (t: { tete: string[]; lignes: string[][] }, nom: string) => {
  const i = t.tete.indexOf(nom);
  assert.ok(i >= 0, `colonne « ${nom} » dans ${t.tete.join(", ")}`);
  return t.lignes.map((l) => l[i]!);
};

/** Une recette dont les ajouts prennent les moments donnés, écrits comme Densitron les écrit (`timingDe`). */
function avecMoments(r: RecetteBeerJson, houblons: MomentAjout[], grains: MomentAjout[] = []): RecetteBeerJson {
  const x = structuredClone(r);
  const etapes = etapesEbullition(60, [...houblons, ...grains]);
  x.boil = { boil_time: { unit: "min", value: 60 }, boil_steps: etapes };
  const modele = x.ingredients.hop_additions![0]!;
  x.ingredients.hop_additions = houblons.map((m): AjoutHoublon => ({ ...modele, timing: timingDe(m, etapes) }));
  grains.forEach((m, i) => { x.ingredients.fermentable_additions[i]!.timing = timingDe(m, etapes); });
  return x;
}

// ── Ce qui reste du partage d'avant ─────────────────────────────────────────────────────────────────────────────────
test("partage : le Markdown se lit, avec la licence choisie, sans matériel, sans commune, sans notes sauf demande", () => {
  const r = { ...exemple("oatmeal-stout"), notes: "Note privée : acheter l’avoine chez Camille." };
  const md = markdownDePartage(r, contexte, { licence: "cc-by", notes: false });
  assert.match(md, /^# Oatmeal Stout/);
  assert.match(md, /CC BY 4\.0\]\(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/deed\.fr\)/);
  assert.doesNotMatch(md, /Note privée/);
  assert.doesNotMatch(md, /Pilote|Val-Claire|00000/);
  assert.match(markdownDePartage(r, contexte, { licence: "aucune", notes: true }), /## Notes\n\nNote privée/);
});

// ── La bière, pas la brasserie (ticket n° 106) ──────────────────────────────────────────────────────────────────────
test("fiche de partage : pour les six recettes d'exemple, ni volume de brassin, ni rendement, ni masse ; seulement des doses par litre", () => {
  for (const nom of EXEMPLES) {
    const md = fiche(exemple(nom));
    assert.doesNotMatch(md, /rendement|en fermenteur|Pour \d/i, nom);
    // Un nombre, une espace, puis kg, g, L ou mL sans « /L » derrière : une quantité de la brasserie (« 40L » est un nom).
    assert.doesNotMatch(md, /\d[\u00a0 ](kg|g|mL|L)(?![/\w])/, nom);
    assert.doesNotMatch(md, /sachet/i, nom);
    assert.match(md, /g\/L/, nom);
  }
});

test("fiche de partage : chaque malt a un nom, un EBC et une part, les parts font 100 %, sans rôle ni consigne", () => {
  for (const nom of EXEMPLES) {
    const r = exemple(nom);
    const md = fiche(r);
    const t = tableau(md, "## Malts");
    assert.deepEqual(t.tete.slice(1, 3), ["EBC", "Part"], nom);
    assert.equal(t.lignes.length, r.ingredients.fermentable_additions.length, nom);
    for (const l of t.lignes) {
      assert.ok(l[0] && l[0] !== "—", `${nom} : un nom`);
      assert.match(l[1]!, /^\d{1,3}(\u202f\d{3})*$/, `${nom} : l'EBC de ${l[0]}`);
      assert.match(l[2]!, /^\d+(,\d)? %$/, `${nom} : la part de ${l[0]}`);
    }
    const somme = colonne(t, "Part").reduce((s, p) => s + nombre(p), 0);
    assert.ok(Math.abs(somme - 100) < 1e-9, `${nom} : les parts font ${somme} %`);
    assert.doesNotMatch(md, /rôle|ajust|adapte|suffi|amérisant|aromatique/i, nom);
  }
  // Les balles de riz sont un ingrédient du grain, avec leur part (ticket n° 104).
  const balles = tableau(fiche(exemple("double-ipa-mandarina")), "## Malts").lignes.find((l) => l[0] === "Balle de riz");
  assert.ok(balles, "les balles de riz figurent parmi les malts");
  assert.equal(balles[2], "2 %");
});

test("fiche de partage : un nom avec le fabricant devant s'écrit sans lui, et en entier dans « Chez l'auteur »", () => {
  assert.equal(nomSansFabricant("Thomas Fawcett - Munich Malt"), "Munich Malt");
  assert.equal(nomSansFabricant("Château Pilsen 2RS"), "Château Pilsen 2RS");
  assert.equal(nomSansFabricant("Caramel / Crystal 40L"), "Caramel / Crystal 40L");
  const r = exemple("cascade-pale-ale");
  r.ingredients.fermentable_additions[2]!.name = "Thomas Fawcett - Munich Malt";
  r.ingredients.fermentable_additions[0]!.name = "Château Pilsen 2RS";
  const md = fiche(r);
  const noms = tableau(md, "## Malts").lignes.map((l) => l[0]);
  assert.deepEqual(noms, ["Château Pilsen 2RS", "Caramel / Crystal 40L", "Munich Malt"]);
  assert.match(md, /\nChez l’auteur : Château Pilsen 2RS, Caramel \/ Crystal 40L, Thomas Fawcett - Munich Malt\.\n/);
});

test("fiche de partage : chaque houblon a sa dose par litre, l'alpha de l'auteur et ses IBU, dont la somme est l'amertume", () => {
  for (const nom of EXEMPLES) {
    const r = exemple(nom);
    const md = fiche(r);
    const a = analyserRecette(r, contexte).calcul.amertume;
    const total = Math.round(a.ibu);
    assert.match(md, new RegExp(`## Houblons · ${total} IBU \\(Tinseth\\), doses par litre de bière`), nom);
    const t = tableau(md, "## Houblons");
    assert.deepEqual(t.tete, ["Houblon", "Quand", "Dose", "Alpha", "IBU"], nom);
    assert.equal(t.lignes.length, r.ingredients.hop_additions!.length, nom);
    for (const l of t.lignes) {
      assert.match(l[2]!, /^\d+(,\d+)? g\/L$/, `${nom} : la dose de ${l[0]}`);
      assert.match(l[3]!, /^\d+(,\d)? %$/, `${nom} : l'alpha de ${l[0]}`);
      assert.match(l[4]!, /^(\d+|—)$/, `${nom} : les IBU de ${l[0]}`);
    }
    const somme = colonne(t, "IBU").filter((x) => x !== "—").reduce((s, x) => s + Number(x), 0);
    assert.equal(somme, total, `${nom} : ${somme} IBU pour ${total}`);
  }
  // La dose : les grammes de l'auteur rapportés au volume de la recette ; la forme suit la variété.
  const r = exemple("cascade-pale-ale");
  const h = r.ingredients.hop_additions![0]!;
  const t = tableau(fiche(r), "## Houblons");
  assert.equal(t.lignes[0]![0], "Cascade, pellets");
  assert.equal(t.lignes[0]![2], `${String(Math.round((toGrams(h.amount as never) / toLiters(r.batch_size)) * 100) / 100).replace(".", ",")} g/L`);
  assert.equal(t.lignes[0]![3], `${String(h.alpha_acid!.value).replace(".", ",")} %`);
});

test("fiche de partage : l'amertume est celle de la brasserie, corrigée pour son point d'ébullition, qui ne s'écrit pas", () => {
  const r = exemple("west-coast-ipa");
  const haut = contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI, pointEbullition: 93 }, [PILOTE]);
  const ibu100 = Math.round(analyserRecette(r, contexte).calcul.amertume.ibu);
  const ibu93 = Math.round(analyserRecette(r, haut).calcul.amertume.ibu);
  assert.ok(ibu93 < ibu100, `${ibu93} IBU à 93 °C, ${ibu100} à 100 °C`);
  const md = fiche(r, haut);
  assert.match(md, new RegExp(`## Houblons · ${ibu93} IBU`));
  assert.match(md, new RegExp(`\\| ${ibu93} IBU \\(Tinseth\\) \\|`));
  assert.doesNotMatch(md, /93\u00a0°C|point d’ébullition|ébullition à/);
});

test("fiche de partage : chaque moment de ajouts.ts s'écrit tel quel, dans l'ordre du brassage", () => {
  const r = avecMoments(exemple("cascade-pale-ale"), [
    { etape: "empatage" },
    { etape: "premier-mout" },
    { etape: "ebullition", minutesAvantFin: 60 },
    { etape: "ebullition", minutesAvantFin: 0 },
    { etape: "hopstand", minutes: 20, temperature: 80 },
    { etape: "fermentation", declencheur: { type: "jour", jour: 3 }, jours: 4 },
    { etape: "fermentation", declencheur: { type: "densite", plato: 4 }, jours: 3 },
    { etape: "fermentation", declencheur: { type: "ph", ph: 4.4 } },
    { etape: "fermentation", jours: 5 },
    { etape: "conditionnement" },
  ], [{ etape: "empatage" }, { etape: "infusion", minutes: 30 }]);
  const md = fiche(r);
  assert.deepEqual(colonne(tableau(md, "## Houblons"), "Quand"), [
    "à l’empâtage",
    "premier moût",
    "60 min avant la fin",
    "à la fin de l’ébullition",
    "hopstand à 80 °C, 20 min",
    "en fermentation, 5 jours de contact",
    "en fermentation, au jour 3, 4 jours de contact",
    "en fermentation, à 4,0 °P, 3 jours de contact",
    "en fermentation, à pH 4,4",
    "au conditionnement",
  ]);
  // Le grain infusé : à part, avec sa durée.
  const infuses = tableau(md, "Grains infusés");
  assert.deepEqual(infuses.tete, ["Grain", "EBC", "Part", "Durée"]);
  assert.deepEqual(infuses.lignes.map((l) => [l[0], l[3]]), [["Caramel / Crystal 40L", "30 min"]]);
  // Un sucre et un fruit ajoutés en fermentation, un divers à l'ébullition : leur moment aussi.
  const x = structuredClone(exemple("oatmeal-stout"));
  const sucre: AjoutFermentescible = { name: "Sucre candi", type: "sugar", yield: { fine_grind: { unit: "%", value: 100 } }, color: { unit: "EBC", value: 2 }, amount: { unit: "kg", value: 0.5 }, timing: { use: "add_to_fermentation", time: { unit: "day", value: 3 } } };
  const fruit: AjoutFermentescible = { name: "Purée de framboise", type: "fruit", yield: { fine_grind: { unit: "%", value: 10 } }, color: { unit: "EBC", value: 10 }, amount: { unit: "kg", value: 2 }, timing: { use: "add_to_fermentation", time: { unit: "day", value: 5 }, duration: { unit: "day", value: 7 } } };
  x.ingredients.fermentable_additions.push(sucre, fruit);
  const mx = fiche(x);
  const malts = tableau(mx, "## Malts");
  assert.ok(malts.tete.includes("Quand"));
  assert.equal(malts.lignes.find((l) => l[0] === "Sucre candi")![malts.tete.indexOf("Quand")], "en fermentation, au jour 3");
  assert.ok(!malts.lignes.some((l) => l[0] === "Purée de framboise"), "un fruit n'a pas de part");
  assert.ok(Math.abs(colonne(malts, "Part").reduce((s, p) => s + nombre(p), 0) - 100) < 1e-9);
  assert.deepEqual(tableau(mx, "Fruits et jus").lignes, [["Purée de framboise", "en fermentation, au jour 5, 7 jours de contact", "100 g/L"]]);
  assert.deepEqual(tableau(mx, "## Divers").lignes, [["Irish Moss", "15 min avant la fin", "0,25 g/L"]]);
  assert.match(mx, /## Divers · doses par litre de bière/);
});

test("fiche de partage : une recette à l'extrait se dit comme telle, avec la part de chaque extrait et ses grains infusés à part", () => {
  const r = avecMoments(exemple("cascade-pale-ale"), [{ etape: "ebullition", minutesAvantFin: 60 }], [{ etape: "empatage" }, { etape: "infusion", minutes: 30 }, { etape: "infusion", minutes: 20 }]);
  const [crystal, munich] = [r.ingredients.fermentable_additions[1]!, r.ingredients.fermentable_additions[2]!];
  const extrait: AjoutFermentescible = { name: "Extrait sec clair", type: "dry extract", yield: { fine_grind: { unit: "%", value: 95 } }, color: { unit: "EBC", value: 8 }, amount: { unit: "kg", value: 2.5 }, timing: { use: "add_to_boil", time: { unit: "min", value: 60 }, step: 2 } };
  const liquide: AjoutFermentescible = { ...extrait, name: "Extrait liquide ambré", type: "extract", color: { unit: "EBC", value: 20 }, amount: { unit: "kg", value: 1 }, timing: { use: "add_to_boil", time: { unit: "min", value: 15 }, step: 2 } };
  r.ingredients.fermentable_additions = [extrait, liquide, crystal, munich];
  r.type = "extract";
  const md = fiche(r);
  assert.match(md, /## Malts · [^\n]*\n\nRecette à l’extrait\.\n/);
  const t = tableau(md, "Recette à l’extrait");
  assert.deepEqual(t.lignes.map((l) => l[0]), ["Extrait sec clair", "Extrait liquide ambré"]);
  assert.deepEqual(colonne(t, "Quand"), ["60 min avant la fin", "15 min avant la fin"]);
  const infuses = tableau(md, "Grains infusés");
  assert.deepEqual(infuses.lignes.map((l) => [l[0], l[3]]), [["Caramel / Crystal 40L", "30 min"], ["Munich Malt", "20 min"]]);
  const parts = [...colonne(t, "Part"), ...colonne(infuses, "Part")].map(nombre);
  assert.ok(Math.abs(parts.reduce((s, p) => s + p, 0) - 100) < 1e-9, "les parts font 100 %, extraits et grains infusés ensemble");
  const kg = [2.5, 1, 0.4, 0.15], total = kg.reduce((s, k) => s + k, 0);
  parts.forEach((p, i) => assert.ok(Math.abs(p - (100 * kg[i]!) / total) <= 0.1, `part ${i} : ${p} %`));
  // Une recette tout grain ne le dit pas.
  assert.doesNotMatch(fiche(exemple("cascade-pale-ale")), /extrait/i);
});

test("fiche de partage : la levure donne sa souche, son producteur et sa référence, sur une ligne", () => {
  assert.match(fiche(exemple("cascade-pale-ale")), /## Levure\n\n- SafAle US-05 \(Fermentis, US-05\)\n/);
  assert.match(fiche(exemple("double-ipa-mandarina")), /## Levure\n\n- verdant IPA \(lallemand\)\n- US West Coast Yeast \(Mangrove Jack's, M44\)\n/);
  assert.match(fiche(exemple("brewdog-punk-ipa-2007")), /## Levure\n\n- Wyeast 1056 - American Ale\n/);
});

test("fiche de partage : ni sel, ni acide, ni sucre de refermentation ; le profil d'eau visé, le pH et le CO₂ y sont", () => {
  // Des sels écrits dans la recette, une refermentation et du gaz carbonique.
  const r = exemple("west-coast-ipa");
  r.carbonation = 2.6;
  r.ingredients.fermentable_additions.push({ name: "Dextrose", type: "sugar", yield: { fine_grind: { unit: "%", value: 100 } }, color: { unit: "EBC", value: 1 }, amount: { unit: "kg", value: 0.13 }, timing: { use: "add_to_package" } });
  const md = fiche(r);
  assert.doesNotMatch(md, /Gypsum|Calcium Chloride|gypse|chlorure de calcium|acide|lactique|phosphorique/i);
  assert.ok(!tableau(md, "## Malts").lignes.some((l) => l[0] === "Dextrose"), "le sucre de refermentation n'est pas un malt");
  assert.match(md, /\nRefermentation au conditionnement \(Dextrose\)\.\n/);
  assert.match(md, /\nCarbonatation : 2,6 volumes de CO₂\.\n/);
  const a = analyserRecette(r, contexte).eau!;
  const w = a.resultat.empatageTraitee;
  const eau = tableau(md, "## Eau");
  assert.deepEqual(eau.tete, ["Eau", "Ca", "Mg", "Na", "SO₄", "Cl", "HCO₃"]);
  assert.deepEqual(eau.lignes, [["Empâtage", ...[w.ca, w.mg, w.na, w.so4, w.cl, w.hco3].map((v) => String(Math.round(v)))]]);
  assert.match(md, /## Eau\n\nEn mg\/L, après traitement :\n\n\|/);
  assert.match(md, new RegExp(`\nRapport sulfates/chlorures : ${(w.so4 / w.cl).toFixed(1).replace(".", ",")}\\. pH d’empâtage visé : 5,4\\.\n`));
  // Les sels de la recette ne traitent que l'empâtage : pas de ligne pour le rinçage.
  assert.equal(a.auto, false);
  // Le traitement calculé traite aussi l'eau de rinçage : son profil s'ajoute, sur une seconde ligne.
  const calcule = markdownDePartage(exemple("cascade-pale-ale"), { ...contexte, eauAuto: true }, options);
  const b = analyserRecette(exemple("cascade-pale-ale"), { ...contexte, eauAuto: true }).eau!.resultat.rincageTraitee;
  const deux = tableau(calcule, "## Eau");
  assert.deepEqual(deux.lignes.map((l) => l[0]), ["Empâtage", "Rinçage"]);
  assert.deepEqual(deux.lignes[1], ["Rinçage", ...[b.ca, b.mg, b.na, b.so4, b.cl, b.hco3].map((v) => String(Math.round(v)))]);
  // Sans refermentation ni carbonatation, rien n'en est dit.
  assert.doesNotMatch(fiche(exemple("cascade-pale-ale")), /Refermentation|Carbonatation/);
});

test("fiche de partage : la durée d'ébullition, même nulle, les paliers et les étapes de fermentation, tels quels", () => {
  const r = exemple("west-coast-ipa");
  r.fermentation = { name: "Fermentation", fermentation_steps: [
    { name: "Principale", start_temperature: { unit: "C", value: 19 }, step_time: { unit: "day", value: 7 } },
    { name: "Garde", start_temperature: { unit: "C", value: 2 }, step_time: { unit: "day", value: 1 } },
  ] };
  const md = fiche(r);
  const paliers = tableau(md, "## Brassage");
  assert.deepEqual(paliers.tete, ["Palier", "Type", "Température", "Durée"]);
  assert.deepEqual(paliers.lignes, r.mash!.mash_steps.map((p) => [p.name, { infusion: "infusion", temperature: "chauffe", decoction: "décoction" }[p.type as string]!, `${p.step_temperature.value} °C`, `${p.step_time.value} min`]));
  assert.doesNotMatch(md, /Empâter avec|Ajouter|eau \/ grain/i);
  assert.match(md, /\nÉbullition : 60 min\.\n/);
  const sans = structuredClone(r);
  sans.boil = { boil_time: { unit: "min", value: 0 } };
  sans.ingredients.hop_additions = sans.ingredients.hop_additions!.map((h) => ({ ...h, timing: { use: "add_to_fermentation", time: { unit: "day", value: 2 } } }));
  assert.match(fiche(sans), /\nÉbullition : 0 min\.\n/);
  assert.deepEqual(tableau(md, "## Fermentation").lignes, [["Principale", "19 °C", "7 jours"], ["Garde", "2 °C", "1 jour"]]);
});

// ── Le BeerJSON partagé ─────────────────────────────────────────────────────────────────────────────────────────────
test("partage : le BeerJSON passe le schéma, sans eau (ni celle de la commune, ni le profil visé), et sans les notes", () => {
  for (const nom of EXEMPLES) {
    const r = { ...exemple(nom), notes: "privé" };
    const texte = beerjsonDePartage(r, contexte, { licence: "cc0", notes: false });
    const o = JSON.parse(texte) as { beerjson: { recipes: { notes?: string; ingredients: { water_additions?: { name: string }[] } }[] } };
    assert.deepEqual(verifierSchema(o), { valide: true }, nom);
    const p = o.beerjson.recipes[0]!;
    assert.equal(p.notes, undefined, nom);
    assert.equal(p.ingredients.water_additions, undefined, nom);
    assert.doesNotMatch(texte, new RegExp(`Val-Claire|00000|${NOM_PROFIL_VISE}`), nom);
  }
  // Une eau écrite dans la recette (la commune de l'auteur) ne part pas non plus.
  const r = exemple("oatmeal-stout");
  r.ingredients.water_additions = [{ name: EAU_ESSAI.nom, calcium: { unit: "mg/l", value: 92 }, magnesium: { unit: "mg/l", value: 8 }, sodium: { unit: "mg/l", value: 12 }, sulfate: { unit: "mg/l", value: 38 }, chloride: { unit: "mg/l", value: 24 }, bicarbonate: { unit: "mg/l", value: 268 } }];
  const p = JSON.parse(beerjsonDePartage(r, contexte, options)) as { beerjson: { recipes: RecetteBeerJson[] } };
  assert.equal(p.beerjson.recipes[0]!.ingredients.water_additions, undefined);
});

test("import : un fichier partagé avant le ticket n° 106 perd toujours son profil visé ; votre eau le remplace", () => {
  // Ce qu'écrivait le partage d'avant : le profil visé, après traitement, comme une eau de la recette.
  const mgl = (value: number) => ({ unit: "mg/l" as const, value });
  const recue: RecetteBeerJson = { ...exemple("oatmeal-stout"), ingredients: { ...exemple("oatmeal-stout").ingredients,
    water_additions: [{ name: NOM_PROFIL_VISE, calcium: mgl(80), magnesium: mgl(8), sodium: mgl(12), sulfate: mgl(60), chloride: mgl(70), bicarbonate: mgl(150) }] } };
  assert.deepEqual(verifierSchema({ beerjson: { version: 2.06, recipes: [recue] } }), { valide: true });
  const { recette, retire } = sansProfilVise(recue);
  assert.equal(retire, true);
  assert.equal(recette.ingredients.water_additions, undefined);
  assert.ok(recue.ingredients.water_additions, "l'original n'est pas touché");
  assert.deepEqual(verifierSchema({ beerjson: { version: 2.06, recipes: [recette] } }), { valide: true });
  assert.equal(analyserRecette(recette, CONTEXTE_ESSAI).eau!.depart.nom, EAU_ESSAI.nom, "la recette prend votre eau");
  // Une autre eau écrite dans la recette (une analyse à elle) reste.
  const autre = { ...recue, ingredients: { ...recue.ingredients, water_additions: [{ ...recue.ingredients.water_additions![0]!, name: "Eau de source" }] } };
  assert.deepEqual(sansProfilVise(autre), { recette: autre, retire: false });
  // Le partage d'aujourd'hui, réimporté, n'a rien à retirer.
  const partage = JSON.parse(beerjsonDePartage(exemple("oatmeal-stout"), contexte, options)) as { beerjson: { recipes: RecetteBeerJson[] } };
  assert.equal(sansProfilVise(partage.beerjson.recipes[0]!).retire, false);
});

// ── La mise à l'échelle ─────────────────────────────────────────────────────────────────────────────────────────────
test("mettre à l'échelle : une copie au volume voulu, mêmes chiffres, quantités proportionnelles", () => {
  const r = exemple("cascade-pale-ale");
  const V0 = toLiters(r.batch_size);
  const c = mettreALEchelle(r, V0 * 2);
  assert.equal(c.name, `${r.name} · ${String(V0 * 2).replace(".", ",")}\u00a0L`);
  assert.equal(toLiters(c.batch_size), V0 * 2);
  const kg = (x: typeof r) => x.ingredients.fermentable_additions.reduce((s, f) => s + toKilograms(f.amount as never), 0);
  assert.ok(Math.abs(kg(c) / kg(r) - 2) < 0.01);
  const g = (x: typeof r) => (x.ingredients.hop_additions ?? []).reduce((s, h) => s + toGrams(h.amount as never), 0);
  assert.ok(Math.abs(g(c) / g(r) - 2) < 0.01);
  const a = analyserRecette(r, CONTEXTE_ESSAI), b = analyserRecette(c, CONTEXTE_ESSAI);
  assert.ok(Math.abs(a.calcul.densites.di - b.calcul.densites.di) < 0.1, "même DI");
  assert.ok(Math.abs(a.calcul.amertume.ibu - b.calcul.amertume.ibu) < 1, "mêmes IBU");
  assert.deepEqual(verifierSchema({ beerjson: { version: 2.06, recipes: [c] } }), { valide: true });
});
