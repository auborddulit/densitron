// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import { analyserRecette } from "./analyse.ts";
import { FERMENTESCIBLES } from "./catalogue.ts";
import { ajouterFermentescible, recetteVide } from "./edition.ts";
import { formaterLitres, formaterNombre, preparerFiche } from "./fiche.ts";
import { verifierAvantEnregistrement } from "./fichiers.ts";
import { exemple, fichier, CONTEXTE_ESSAI } from "./essais.ts";
import { contexteEau, finaliserEau, libelleRapport, modifierTraitement, passerALaMain, positionDuRapport, rapportDeLaPosition, reglagesParDefaut, revenirAuCalcul } from "./reglages-eau.ts";
import { changerPhVise, lirePhVise, lireTraitement } from "./traitement.ts";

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

// ── Ticket n° 47 : chaque palier par infusion avec son eau, et le pH visé toujours écrit ─────────────────────────────

/** Le contexte d'une recette ouverte dans l'éditeur, au calcul automatique : celui de l'enregistrement. */
const AUTO = { auto: true, rapport: null };

/** 4 kg de malt, un palier de protéines à 50 °C puis une saccharification à 65 °C montée par infusion. */
function deuxInfusions() {
  const r = ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Malt Pale Ale")!, 4)(recetteVide("Deux infusions"));
  r.mash!.mash_steps = [
    { name: "Protéines", type: "infusion", step_temperature: { unit: "C", value: 50 }, step_time: { unit: "min", value: 15 }, water_grain_ratio: { unit: "l/kg", value: 3 } },
    { name: "Saccharification", type: "infusion", step_temperature: { unit: "C", value: 65 }, step_time: { unit: "min", value: 60 } },
  ];
  return r;
}

test("enregistrée avec un matériel, le premier palier porte le volume et la température d'eau affichés à l'écran", () => {
  const r = exemple("oatmeal-stout");
  const ecran = preparerFiche(r, contexteEau(AUTO, CONTEXTE_ESSAI)).empatage.paliers[0]!.detail;
  const p = finaliserEau(r, AUTO, CONTEXTE_ESSAI).mash!.mash_steps[0]!;
  assert.equal(p.amount?.unit, "l");
  assert.equal(p.infuse_temperature?.unit, "C");
  assert.equal(ecran, `Empâter avec ${formaterLitres(p.amount!.value)} à ${formaterNombre(p.infuse_temperature!.value, 1)} °C`);
  const v = analyserRecette(r, contexteEau(AUTO, CONTEXTE_ESSAI)).calcul.volumes!;
  assert.equal(p.amount!.value, Math.round(v.eauEmpatage * 10) / 10);
  assert.equal(p.infuse_temperature!.value, Math.round(v.temperatureEau! * 10) / 10);
  // le palier suivant, une chauffe, ne reçoit pas d'eau
  const mashOut = finaliserEau(r, AUTO, CONTEXTE_ESSAI).mash!.mash_steps[1]!;
  assert.equal(mashOut.amount, undefined);
  assert.equal(mashOut.infuse_temperature, undefined);
});

test("un palier monté par infusion porte l'eau bouillante ajoutée, telle que l'écran la montre", () => {
  const r = deuxInfusions();
  const fiche = preparerFiche(r, contexteEau(AUTO, CONTEXTE_ESSAI)).empatage.paliers;
  const [premier, second] = finaliserEau(r, AUTO, CONTEXTE_ESSAI).mash!.mash_steps;
  assert.equal(fiche[0]!.detail, `Empâter avec ${formaterLitres(premier!.amount!.value)} à ${formaterNombre(premier!.infuse_temperature!.value, 1)} °C`);
  assert.equal(fiche[1]!.detail, `Ajouter ${formaterLitres(second!.amount!.value)} d’eau à ${formaterNombre(second!.infuse_temperature!.value, 0)} °C`);
  assert.equal(second!.amount!.value, 5.8, "W = (65 − 50) × (0,41 × 4 + 12) / (100 − 65) = 5,85 L");
  assert.equal(second!.infuse_temperature!.value, 100);
});

test("un palier par infusion qui ne reçoit plus d'eau perd le volume écrit à un enregistrement précédent", () => {
  const avant = finaliserEau(deuxInfusions(), AUTO, CONTEXTE_ESSAI);
  assert.ok(avant.mash!.mash_steps[1]!.amount);
  // la saccharification descend sous le premier palier : rien à ajouter
  avant.mash!.mash_steps[1]!.step_temperature = { unit: "C", value: 48 };
  assert.equal(preparerFiche(avant, contexteEau(AUTO, CONTEXTE_ESSAI)).empatage.paliers[1]!.detail, "");
  assert.equal(finaliserEau(avant, AUTO, CONTEXTE_ESSAI).mash!.mash_steps[1]!.amount, undefined);
});

test("le pH visé laissé à 5,4 s'écrit quand même au premier palier", () => {
  const r = exemple("oatmeal-stout");
  assert.equal(lirePhVise(r), null, "l'exemple n'écrit pas de pH");
  const finale = finaliserEau(r, AUTO, CONTEXTE_ESSAI);
  assert.deepEqual(finale.mash!.mash_steps[0]!.start_ph, { unit: "pH", value: 5.4 });
  // un pH changé dans l'éditeur garde sa valeur
  assert.equal(lirePhVise(finaliserEau(changerPhVise(5.25)(r), AUTO, CONTEXTE_ESSAI)), 5.25);
});

test("le fichier enregistré reste valide au schéma officiel, et au validateur compilé d'avance", () => {
  for (const r of [exemple("oatmeal-stout"), exemple("west-coast-ipa"), exemple("double-ipa-mandarina"), exemple("brewdog-punk-ipa-2007"), deuxInfusions()]) {
    const finale = finaliserEau(r, AUTO, CONTEXTE_ESSAI);
    const v = validateBeerJson(fichier(finale));
    assert.ok(v.valid, v.valid ? "" : describeErrors(fichier(finale), v.errors));
    assert.deepEqual(verifierAvantEnregistrement(finale), { valide: true }, r.name);
  }
});

test("relire le fichier enregistré redonne les mêmes chiffres à l'écran", () => {
  for (const r of [exemple("oatmeal-stout"), exemple("cascade-pale-ale"), exemple("double-ipa-mandarina"), exemple("brewdog-punk-ipa-2007"), deuxInfusions()]) {
    const finale = finaliserEau(r, AUTO, CONTEXTE_ESSAI);
    const relue = structuredClone(JSON.parse(JSON.stringify(fichier(finale))).beerjson.recipes[0]);
    // l'empâtage et le pH : ce qu'affichait l'éditeur avant l'enregistrement
    assert.deepEqual(preparerFiche(relue, CONTEXTE_ESSAI).empatage, preparerFiche(r, contexteEau(AUTO, CONTEXTE_ESSAI)).empatage, r.name);
    assert.equal(analyserRecette(relue, CONTEXTE_ESSAI).eau!.phVise, analyserRecette(r, contexteEau(AUTO, CONTEXTE_ESSAI)).eau!.phVise);
    // et l'enregistrer de nouveau n'y change rien
    assert.deepEqual(finaliserEau(relue, reglagesParDefaut(relue), CONTEXTE_ESSAI), finale, r.name);
  }
});

test("sans matériel, les volumes ne se calculent pas : les paliers ne reçoivent rien", () => {
  const r = exemple("oatmeal-stout");
  const sans = { eauParDefaut: CONTEXTE_ESSAI.eauParDefaut };
  assert.equal(analyserRecette(r, sans).calcul.volumes, null);
  const finale = finaliserEau(r, AUTO, sans);
  assert.deepEqual(finale.mash!.mash_steps.map((p) => [p.amount, p.infuse_temperature]), r.mash!.mash_steps.map((p) => [p.amount, p.infuse_temperature]));
});

test("un premier palier en chauffe ou en décoction porte aussi l'eau d'empâtage et sa température (ticket n° 47, option 1)", () => {
  const r = exemple("brewdog-punk-ipa-2007");
  assert.equal(r.mash!.mash_steps[0]!.type, "temperature");
  for (const type of ["temperature", "decoction"] as const) {
    r.mash!.mash_steps[0]!.type = type;
    const ecran = preparerFiche(r, contexteEau(AUTO, CONTEXTE_ESSAI)).empatage.paliers[0]!.detail;
    const finale = finaliserEau(r, AUTO, CONTEXTE_ESSAI);
    const p = finale.mash!.mash_steps[0]!;
    assert.equal(ecran, `Empâter avec ${formaterLitres(p.amount!.value)} à ${formaterNombre(p.infuse_temperature!.value, 1)} °C`, type);
    assert.deepEqual(verifierAvantEnregistrement(finale), { valide: true });
  }
});

test("un premier palier passé d'infusion à chauffe est réécrit à l'enregistrement suivant, sans valeur périmée", () => {
  const avant = finaliserEau(exemple("oatmeal-stout"), AUTO, CONTEXTE_ESSAI);
  avant.mash!.mash_steps[0]!.type = "temperature";
  avant.mash!.mash_steps[0]!.step_temperature = { unit: "C", value: 64 };
  const v = analyserRecette(avant, contexteEau(AUTO, CONTEXTE_ESSAI)).calcul.volumes!;
  const p = finaliserEau(avant, AUTO, CONTEXTE_ESSAI).mash!.mash_steps[0]!;
  assert.equal(p.infuse_temperature!.value, Math.round(v.temperatureEau! * 10) / 10);
  assert.notEqual(p.infuse_temperature!.value, avant.mash!.mash_steps[0]!.infuse_temperature!.value);
});
