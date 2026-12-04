// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import type { RecetteBeerJson } from "./beerjson.ts";
import { momentAjout } from "./ajouts.ts";
import { DIVERS, FERMENTESCIBLES, HOUBLONS, LEVURES } from "./catalogue.ts";
import { calculerRecette } from "./calculs.ts";
import * as e from "./edition.ts";
import { exemple, fichier, CONTEXTE_ESSAI } from "./essais.ts";
import { verifierAvantEnregistrement } from "./fichiers.ts";
import { passerALaMain } from "./reglages-eau.ts";

const valide = (r: RecetteBeerJson, quoi: string) => {
  const v = validateBeerJson(fichier(r));
  assert.ok(v.valid, `${quoi} : ${v.valid ? "" : describeErrors(fichier(r), v.errors)}`);
};
const appliquer = (r: RecetteBeerJson, ...m: e.Modification[]) => m.reduce((x, f) => f(x), r);
const cat = <T extends { name: string }>(l: T[], nom: string) => l.find((x) => x.name === nom)!;

test("une recette vide est valide au schéma BeerJSON, et sa copie porte un autre nom", () => {
  const v = e.recetteVide();
  valide(v, "recette vide");
  const c = e.copierRecette(exemple("oatmeal-stout"));
  assert.equal(c.name, "Oatmeal Stout (copie)");
  valide(c, "copie");
});

test("chaque modification laisse l'original intact et rend une recette valide au schéma", () => {
  const depart = exemple("oatmeal-stout");
  const avant = JSON.stringify(depart);
  const etapes: [string, e.Modification][] = [
    ["nom", e.changerNom("Stout du dimanche")],
    ["style", e.changerStyle("16B")],
    ["volume", e.changerVolume(25)],
    ["rendement", e.changerRendement(74)],
    ["ébullition", e.changerEbullition(75)],
    ["ajout de malt", e.ajouterFermentescible(cat(FERMENTESCIBLES, "Malt de Munich"), 0.5)],
    ["ajout de sucre", e.ajouterFermentescible(cat(FERMENTESCIBLES, "Sucre candi brun"), 0.3)],
    ["sucre en fermentation, au jour 3", e.changerMomentFermentescible(6, { etape: "fermentation", declencheur: { type: "jour", jour: 3 } })],
    ["malt infusé", e.changerMomentFermentescible(2, { etape: "infusion", minutes: 30 })],
    ["quantité de malt", e.changerQuantiteFermentescible(0, 4.1)],
    ["ajout de houblon", e.ajouterHoublon(cat(HOUBLONS, "Fuggle"), 30)],
    ["hopstand", e.changerMomentHoublon(2, { etape: "hopstand", minutes: 20, temperature: 80 })],
    ["premier moût", e.changerMomentHoublon(1, { etape: "premier-mout" })],
    ["à cru à 4,6 °P", e.ajouterHoublon(cat(HOUBLONS, "Citra"), 50)],
    ["moment à cru", e.changerMomentHoublon(3, { etape: "fermentation", jours: 4, declencheur: { type: "densite", plato: 4.6 } })],
    ["alpha", e.changerAlphaHoublon(0, 5.4)],
    ["divers", e.ajouterDivers(cat(DIVERS, "Gousses de vanille"), 10)],
    ["quantité de divers", e.changerQuantiteDivers(1, 12)],
    ["levure", e.choisirLevure(cat(LEVURES, "SafAle US-05"))],
    ["étape de fermentation", e.ajouterEtapeFermentation()],
    ["température", e.changerEtapeFermentation(0, { temperature: 18.5, jours: 8 })],
    ["carbonatation", e.changerCarbonatation(2.1)],
    ["notes", e.changerNotes("Essai sur le pilote.")],
    ["retrait d'un houblon", e.retirerHoublon(0)],
    ["retrait d'un fermentescible", e.retirerFermentescible(1)],
  ];
  let r = depart;
  for (const [quoi, m] of etapes) {
    const suivante = m(r);
    assert.notEqual(suivante, r);
    valide(suivante, quoi);
    r = suivante;
  }
  assert.equal(JSON.stringify(depart), avant, "l'original n'a pas changé");
  assert.ok(!JSON.stringify(r).includes("add_to_whirlpool"));
  assert.equal(r.name, "Stout du dimanche");
  assert.deepEqual(r.batch_size, { unit: "l", value: 25 });
  assert.equal(r.boil?.boil_time?.value, 75);
  assert.deepEqual(r.boil?.boil_steps?.map((s) => s.name), ["Montée en température", "Ébullition", "Hopstand à 80 °C"]);
  assert.equal(r.carbonation, 2.1);
});

test("les moments écrits se relisent tels qu'on les a choisis", () => {
  const r = appliquer(exemple("west-coast-ipa"),
    e.ajouterHoublon(cat(HOUBLONS, "Citra"), 40),
    e.changerMomentHoublon(0, { etape: "premier-mout" }),
    e.changerMomentHoublon(1, { etape: "hopstand", minutes: 15, temperature: 75 }),
    e.changerMomentHoublon(2, { etape: "hopstand", minutes: 20, temperature: 85 }));
  const h = r.ingredients.hop_additions!;
  assert.deepEqual(momentAjout(r, h[0]!.timing, { houblon: true }), { etape: "premier-mout" });
  assert.deepEqual(momentAjout(r, h[1]!.timing, { houblon: true }), { etape: "hopstand", minutes: 15, temperature: 75 });
  assert.deepEqual(momentAjout(r, h[2]!.timing, { houblon: true }), { etape: "hopstand", minutes: 20, temperature: 85 });
  // le dernier ajouté entre à l'ébullition, 10 minutes avant la fin
  assert.deepEqual(momentAjout(r, h.at(-1)!.timing, { houblon: true }), { etape: "ebullition", minutesAvantFin: 10 });
  // un hopstand par température, du plus chaud au plus froid
  assert.deepEqual(r.boil!.boil_steps!.map((s) => s.name), ["Montée en température", "Ébullition", "Hopstand à 85 °C", "Hopstand à 75 °C"]);
});

test("ajouter un malt fait monter la DI ; ajouter du sucre en fermentation ne change pas la densité de la chaudière", () => {
  const r = exemple("cascade-pale-ale");
  const avant = calculerRecette(r, null).densites;
  const malt = calculerRecette(e.ajouterFermentescible(cat(FERMENTESCIBLES, "Malt Pale Ale"), 1)(r), null).densites;
  assert.ok(malt.di > avant.di + 0.5);
  const sucre = appliquer(r, e.ajouterFermentescible(cat(FERMENTESCIBLES, "Sucre blanc"), 0.5),
    (x) => e.changerMomentFermentescible(x.ingredients.fermentable_additions.length - 1, { etape: "fermentation", declencheur: { type: "jour", jour: 3 } })(x));
  const apres = calculerRecette(sucre, null).densites;
  assert.ok(Math.abs(apres.di - avant.di) < 1e-9);
  assert.ok(apres.alcool > avant.alcool);
});

test("la levure se dose au sachet selon le volume, et remplace la précédente", () => {
  const us05 = cat(LEVURES, "SafAle US-05");
  assert.equal(e.sachets(us05, 20), 2); // 15 g pour 20 L : deux sachets de 11,5 g
  assert.equal(e.sachets(us05, 1000), 66);
  const r = e.choisirLevure(us05)(exemple("double-ipa-mandarina"));
  assert.equal(r.ingredients.culture_additions!.length, 1);
  assert.equal(r.ingredients.culture_additions![0]!.product_id, "US-05");
});

test("une recette modifiée puis remise comme avant ne compte pas comme modifiée", () => {
  const r = exemple("oatmeal-stout");
  assert.ok(e.memeRecette(r, structuredClone(r)));
  assert.ok(!e.memeRecette(r, e.changerNom("Autre")(r)));
  assert.ok(e.memeRecette(r, e.changerNom(r.name)(r)));
});

test("les paliers se modifient, s'ajoutent avant le mash-out et se retirent ; le dernier reste", () => {
  let r = exemple("oatmeal-stout");
  const noms = () => r.mash!.mash_steps.map((p) => p.name);
  assert.deepEqual(noms(), ["Saccharification", "Mash-out"]);
  r = appliquer(r, e.ajouterPalier(), e.changerPalier(1, { nom: "Dextrines", type: "infusion", temperature: 72, duree: 15 }), e.changerTemperatureGrain(16), e.changerRapportEauGrain(2.8));
  assert.deepEqual(noms(), ["Saccharification", "Dextrines", "Mash-out"]);
  assert.deepEqual(r.mash!.mash_steps[1]!.step_temperature, { unit: "C", value: 72 });
  assert.equal(r.mash!.grain_temperature.value, 16);
  assert.deepEqual(r.mash!.mash_steps[0]!.water_grain_ratio, { unit: "l/kg", value: 2.8 });
  valide(r, "paliers");
  r = appliquer(r, e.retirerPalier(0));
  assert.deepEqual(noms(), ["Dextrines", "Mash-out"]);
  assert.deepEqual(r.mash!.mash_steps[0]!.water_grain_ratio, { unit: "l/kg", value: 2.8 }, "le rapport passe au nouveau premier palier");
  r = appliquer(r, e.retirerPalier(0), e.retirerPalier(0));
  assert.deepEqual(noms(), ["Mash-out"]);
});

test("ajouter ou retirer un palier garde les sels de rinçage sur l'étape de rinçage", () => {
  const r = passerALaMain({ auto: true, rapport: null }, CONTEXTE_ESSAI)(exemple("oatmeal-stout"));
  const rincage = (x: RecetteBeerJson) => x.ingredients.miscellaneous_additions!.filter((d) => d.timing?.step !== undefined).map((d) => x.mash!.mash_steps[d.timing!.step! - 1]!.type);
  assert.ok(rincage(r).length > 0 && rincage(r).every((t) => t === "sparge"));
  const x = appliquer(r, e.ajouterPalier(), e.retirerPalier(0));
  assert.ok(rincage(x).length === rincage(r).length && rincage(x).every((t) => t === "sparge"));
  valide(x, "après ajout et retrait");
});

test("chaque levure du catalogue, une fois choisie, donne un fichier qui passe le schéma (SafAle WB-06 comprise)", () => {
  const r = exemple("cascade-pale-ale");
  for (const l of LEVURES) {
    const v = verifierAvantEnregistrement(e.choisirLevure(l)(r));
    assert.ok(v.valide, `${l.name} : ${v.valide ? "" : v.message}`);
  }
});
