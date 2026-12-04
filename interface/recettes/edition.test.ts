// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import type { RecetteBeerJson } from "./beerjson.ts";
import { momentAjout } from "./ajouts.ts";
import { DIVERS, FERMENTESCIBLES, HOUBLONS, LEVURES } from "./catalogue.ts";
import { analyserRecette } from "./analyse.ts";
import { calculerRecette } from "./calculs.ts";
import * as e from "./edition.ts";
import { exemple, fichier, CONTEXTE_ESSAI } from "./essais.ts";
import { verifierAvantEnregistrement } from "./fichiers.ts";
import { passerALaMain, reglagesParDefaut } from "./reglages-eau.ts";
import { lireTraitement, NOM_RINCAGE } from "./traitement.ts";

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

// ── Eau réglée à la main : les sels du rinçage restent au rinçage (ticket n° 45) ──────────────────────────────────
const stoutALaMain = () => {
  const brut = exemple("oatmeal-stout");
  return passerALaMain(reglagesParDefaut(brut), CONTEXTE_ESSAI)(brut);
};
/** Les noms des étapes de l'empâtage auxquelles renvoient les sels et l'acide, dans l'ordre du fichier. */
const renvois = (r: RecetteBeerJson) => (r.ingredients.miscellaneous_additions ?? []).flatMap((d) => (d.type === "water agent" ? [[d.name, d.timing?.step === undefined ? null : r.mash!.mash_steps[d.timing.step - 1]?.name ?? "étape absente"]] : []));
const gardeLeRincage = (avant: RecetteBeerJson, apres: RecetteBeerJson, quoi: string) => {
  assert.deepEqual(lireTraitement(apres), lireTraitement(avant), `${quoi} : les sels et l'acide restent où ils étaient`);
  assert.deepEqual(renvois(apres), renvois(avant), `${quoi} : chaque renvoi désigne la même étape`);
  valide(apres, quoi);
};

test("à la main, les sels et l'acide du rinçage renvoient à l'étape « Rinçage »", () => {
  const r = stoutALaMain();
  const t = lireTraitement(r)!;
  assert.ok(Object.values(t.rincage).some((g) => g! > 0), "des sels au rinçage");
  assert.ok(t.acideRincage > 0, "de l'acide au rinçage");
  assert.ok(renvois(r).some(([, etape]) => etape === NOM_RINCAGE));
  assert.ok(renvois(r).every(([, etape]) => etape === null || etape === NOM_RINCAGE));
});

test("à la main, changer le moment d'un houblon laisse les sels du rinçage au rinçage", () => {
  const r = stoutALaMain();
  gardeLeRincage(r, e.changerMomentHoublon(1, { etape: "ebullition", minutesAvantFin: 20 })(r), "second East Kent Goldings de 15 à 20 min");
  gardeLeRincage(r, e.changerMomentHoublon(1, { etape: "hopstand", minutes: 20, temperature: 80 })(r), "houblon en hopstand");
  gardeLeRincage(r, e.changerMomentHoublon(0, { etape: "premier-mout" })(r), "houblon de premier moût");
});

test("à la main, ajouter un ingrédient, changer le moment d'un malt ou la durée d'ébullition laisse les sels du rinçage au rinçage", () => {
  const r = stoutALaMain();
  gardeLeRincage(r, e.ajouterHoublon(cat(HOUBLONS, "Citra"), 30)(r), "ajouter un houblon");
  gardeLeRincage(r, e.ajouterFermentescible(cat(FERMENTESCIBLES, "Munich Malt"), 0.5)(r), "ajouter un malt");
  gardeLeRincage(r, e.changerMomentFermentescible(4, { etape: "infusion", minutes: 20 })(r), "changer le moment d'un malt");
  gardeLeRincage(r, e.changerEbullition(90)(r), "changer la durée d'ébullition");
  // un divers ajouté se place après les sels : ceux-ci ne bougent pas
  const x = e.ajouterDivers({ ...DIVERS.find((d) => d.type === "spice")!, moment: "ebullition" }, 5)(r);
  gardeLeRincage(r, x, "ajouter un divers");
  // et changer le moment d'un autre divers non plus
  const irish = r.ingredients.miscellaneous_additions!.findIndex((d) => d.name === "Irish Moss");
  gardeLeRincage(r, e.changerMomentDivers(irish, { etape: "ebullition", minutesAvantFin: 5 })(r), "changer le moment d'un divers");
});

test("à la main, retirer un malt, un houblon ou un divers laisse les sels du rinçage au rinçage", () => {
  const r = stoutALaMain();
  gardeLeRincage(r, e.retirerFermentescible(2)(r), "retirer un malt");
  gardeLeRincage(r, e.retirerHoublon(0)(r), "retirer un houblon");
  const irish = r.ingredients.miscellaneous_additions!.findIndex((d) => d.name === "Irish Moss");
  gardeLeRincage(r, e.retirerDivers(irish)(r), "retirer un divers");
});

test("un sel du rinçage qu'on met ailleurs qu'à l'empâtage quitte le rinçage, sans renvoi orphelin", () => {
  const r = stoutALaMain();
  const i = r.ingredients.miscellaneous_additions!.findIndex((d) => d.timing?.use === "add_to_mash" && d.timing.step !== undefined);
  const x = e.changerMomentDivers(i, { etape: "ebullition", minutesAvantFin: 10 })(r);
  const t = x.ingredients.miscellaneous_additions![i]!.timing!;
  assert.equal(t.use, "add_to_boil");
  assert.equal(x.boil!.boil_steps![t.step! - 1]!.name, "Ébullition");
  valide(x, "sel du rinçage passé à l'ébullition");
});

test("à la main, ajouter puis retirer un palier d'empâtage : les sels du rinçage désignent toujours l'étape « Rinçage »", () => {
  const r = stoutALaMain();
  const places = (x: RecetteBeerJson) => x.mash!.mash_steps.map((p) => p.name);
  assert.deepEqual(places(r), ["Saccharification", "Mash-out", NOM_RINCAGE]);
  const plus = e.ajouterPalier()(r);
  assert.deepEqual(places(plus), ["Saccharification", "Palier 3", "Mash-out", NOM_RINCAGE]);
  gardeLeRincage(r, plus, "un palier ajouté");
  gardeLeRincage(r, e.retirerPalier(1)(plus), "le palier ajouté, retiré");
  assert.deepEqual(e.retirerPalier(1)(plus), r, "ajouter puis retirer rend la recette de départ");
  gardeLeRincage(r, e.retirerPalier(0)(plus), "le premier palier retiré");
  gardeLeRincage(r, appliquer(plus, e.retirerPalier(2), e.retirerPalier(0)), "deux paliers retirés");
  // et une modification d'ingrédient entre les deux ne défait rien
  gardeLeRincage(r, appliquer(r, e.ajouterPalier(), e.changerMomentHoublon(1, { etape: "ebullition", minutesAvantFin: 20 }), e.retirerPalier(1), e.changerMomentHoublon(1, { etape: "ebullition", minutesAvantFin: 15 })), "palier ajouté, houblon déplacé, palier retiré");
});

// ── Un malt ou un houblon importé qui renvoie à une étape de l'empâtage (ticket n° 70) ─────────────────────────────
// Fichier fictif : l'Oatmeal Stout d'exemple, dont le premier houblon et le premier malt renvoient au palier « Mash-out »,
// comme pourrait le faire un fichier importé. Densitron n'écrit pas ce renvoi de lui-même.
const stoutAvecRenvois = () => {
  const r = exemple("oatmeal-stout");
  r.ingredients.hop_additions![0]!.timing = { use: "add_to_mash", step: 2 };
  r.ingredients.fermentable_additions[0]!.timing = { use: "add_to_mash", step: 2 };
  valide(r, "fichier importé avec des renvois d'étape");
  return r;
};
type Genre = "houblon" | "malt";
const ajoutDe = (r: RecetteBeerJson, genre: Genre) => (genre === "houblon" ? r.ingredients.hop_additions![0]! : r.ingredients.fermentable_additions[0]!);
/** Le nom du palier auquel renvoie l'ajout, ou null sans renvoi. */
const palierVise = (r: RecetteBeerJson, genre: Genre) => {
  const t = ajoutDe(r, genre).timing;
  return t?.step === undefined ? null : r.mash!.mash_steps[t.step - 1]?.name ?? "étape absente";
};

for (const genre of ["houblon", "malt"] as const) {
  test(`un ${genre} importé avec un renvoi d'étape le garde après un changement de quantité d'un autre ingrédient`, () => {
    const r = stoutAvecRenvois();
    assert.equal(palierVise(r, genre), "Mash-out");
    const modifs: [string, e.Modification][] = [
      ["quantité d'un autre malt", e.changerQuantiteFermentescible(1, 0.6)],
      ["quantité d'un autre houblon", e.changerQuantiteHoublon(1, 25)],
      ["moment d'un autre houblon", e.changerMomentHoublon(1, { etape: "ebullition", minutesAvantFin: 20 })],
      ["moment d'un autre malt", e.changerMomentFermentescible(2, { etape: "infusion", minutes: 20 })],
      ["durée d'ébullition", e.changerEbullition(90)],
      ["ajout d'un houblon", e.ajouterHoublon(cat(HOUBLONS, "Citra"), 30)],
      ["retrait d'un autre houblon", e.retirerHoublon(1)],
      ["retrait d'un autre malt", e.retirerFermentescible(1)],
    ];
    let x = r;
    for (const [quoi, m] of modifs) {
      x = m(x);
      assert.equal(palierVise(x, genre), "Mash-out", quoi);
      assert.equal(ajoutDe(x, genre).timing!.use, "add_to_mash", quoi);
      valide(x, quoi);
    }
  });

  test(`un ${genre} importé avec un renvoi d'étape le perd quand il passe à l'ébullition`, () => {
    const r = stoutAvecRenvois();
    const x = genre === "houblon"
      ? e.changerMomentHoublon(0, { etape: "ebullition", minutesAvantFin: 60 })(r)
      : e.changerMomentFermentescible(0, { etape: "ebullition", minutesAvantFin: 60 })(r);
    const t = ajoutDe(x, genre).timing!;
    assert.equal(t.use, "add_to_boil");
    assert.equal(x.boil!.boil_steps![t.step! - 1]!.name, "Ébullition", "son renvoi est celui de l'étape d'ébullition");
    valide(x, `${genre} passé à l'ébullition`);
    // et le remettre à l'empâtage ne fait pas revenir l'ancien renvoi
    const y = genre === "houblon" ? e.changerMomentHoublon(0, { etape: "empatage" })(x) : e.changerMomentFermentescible(0, { etape: "empatage" })(x);
    assert.deepEqual(ajoutDe(y, genre).timing, { use: "add_to_mash" });
    valide(y, `${genre} remis à l'empâtage`);
  });

  test(`un ${genre} importé avec un renvoi d'étape le perd quand le palier visé est supprimé, et le suit quand un autre palier bouge`, () => {
    const r = stoutAvecRenvois();
    const plus = e.ajouterPalier()(r);
    assert.deepEqual(plus.mash!.mash_steps.map((p) => p.name), ["Saccharification", "Palier 3", "Mash-out"]);
    assert.equal(palierVise(plus, genre), "Mash-out", "un palier ajouté avant : le renvoi suit");
    valide(plus, "palier ajouté");
    const moins = e.retirerPalier(0)(r);
    assert.equal(palierVise(moins, genre), "Mash-out", "un autre palier retiré : le renvoi suit");
    valide(moins, "autre palier retiré");
    const sans = e.retirerPalier(1)(r);
    assert.equal(palierVise(sans, genre), null, "le palier visé retiré : plus de renvoi");
    assert.deepEqual(ajoutDe(sans, genre).timing, { use: "add_to_mash" });
    valide(sans, "palier visé retiré");
    // une modification d'ingrédient ensuite ne fait pas revenir le renvoi
    assert.equal(palierVise(e.changerQuantiteHoublon(1, 25)(e.changerMomentHoublon(1, { etape: "ebullition", minutesAvantFin: 20 })(sans)), genre), null);
  });
}

test("Densitron n'écrit pas de renvoi d'étape pour un malt ou un houblon qu'on met à l'empâtage", () => {
  const r = exemple("oatmeal-stout");
  const x = appliquer(r, e.changerMomentHoublon(0, { etape: "empatage" }), e.ajouterFermentescible(cat(FERMENTESCIBLES, "Munich Malt"), 0.5));
  assert.deepEqual(x.ingredients.hop_additions![0]!.timing, { use: "add_to_mash" });
  assert.deepEqual(x.ingredients.fermentable_additions.at(-1)!.timing, { use: "add_to_mash" });
  valide(x, "houblon et malt à l'empâtage");
});

test("chaque levure du catalogue, une fois choisie, donne un fichier qui passe le schéma (SafAle WB-06 comprise)", () => {
  const r = exemple("cascade-pale-ale");
  for (const l of LEVURES) {
    const v = verifierAvantEnregistrement(e.choisirLevure(l)(r));
    assert.ok(v.valide, `${l.name} : ${v.valide ? "" : v.message}`);
  }
});

// ── Ticket n° 39 : le genre d'un fermentescible ───────────────────────────────────────────────────────────────────
const calculs = (r: RecetteBeerJson) => analyserRecette(r, CONTEXTE_ESSAI).calcul;
const momentsF = (r: RecetteBeerJson) => r.ingredients.fermentable_additions.map((f) => momentAjout(r, f.timing, { grain: f.type === "grain" }));

test("passer un ingrédient de « grain » à « sucre » le retire de l'eau d'empâtage et du rendement, et lui donne le moment d'un sucre", () => {
  const stout = exemple("oatmeal-stout");
  const i = stout.ingredients.fermentable_additions.length;
  // un sucre lu comme un grain (import d'un genre inconnu, ou saisie d'avant ce ticket) : empâté
  const grain = e.ajouterFermentescible(e.fermentescibleSaisi("Sucre candi", "grain", 2, 100), 0.5)(stout);
  assert.deepEqual(momentsF(grain)[i], { etape: "empatage" });
  const avant = calculs(stout), enGrain = calculs(grain);
  assert.equal(Math.round((enGrain.volumes!.grainKg - avant.volumes!.grainKg) * 1000), 500, "en grain, il compte dans la maische");
  const sucre = e.changerGenreFermentescible(i, "sugar")(grain);
  valide(sucre, "grain devenu sucre");
  assert.notEqual(sucre, grain);
  const f = sucre.ingredients.fermentable_additions[i]!;
  assert.equal(f.type, "sugar");
  assert.deepEqual(momentsF(sucre)[i], { etape: "ebullition", minutesAvantFin: 15 });
  assert.equal(f.timing?.use, "add_to_boil");
  const enSucre = calculs(sucre);
  // l'eau d'empâtage et la maische redeviennent celles de la recette sans lui
  assert.equal(enSucre.volumes!.grainKg, avant.volumes!.grainKg);
  assert.equal(enSucre.volumes!.eauEmpatage, avant.volumes!.eauEmpatage);
  assert.ok(enGrain.volumes!.eauEmpatage > avant.volumes!.eauEmpatage);
  // il ne passe plus par le rendement de la cuve : tout son extrait compte, la DI monte
  assert.ok(enSucre.densites.di > enGrain.densites.di, `${enSucre.densites.di} > ${enGrain.densites.di}`);
  // et la densité à viser après filtration ne le compte plus
  assert.equal(enSucre.densites.avantEbullition, avant.densites.avantEbullition);
  // revenir à « grain » le remet à l'empâtage
  assert.deepEqual(momentsF(e.changerGenreFermentescible(i, "grain")(sucre))[i], { etape: "empatage" });
  // le même genre ne change rien, pas même le moment qu'on avait choisi
  const tard = e.changerMomentFermentescible(i, { etape: "ebullition", minutesAvantFin: 5 })(sucre);
  assert.deepEqual(momentsF(e.changerGenreFermentescible(i, "sugar")(tard))[i], { etape: "ebullition", minutesAvantFin: 5 });
});

test("changer de genre donne le moment habituel de chaque genre, dans un fichier valide ; un grain qui ne l'est plus perd son groupe de grain", () => {
  const stout = exemple("oatmeal-stout");
  const attendus: [e.GenreFermentescible, unknown][] = [
    ["other", { etape: "empatage" }],
    ["sugar", { etape: "ebullition", minutesAvantFin: 15 }],
    ["extract", { etape: "ebullition", minutesAvantFin: 60 }],
    ["dry extract", { etape: "ebullition", minutesAvantFin: 60 }],
    ["honey", { etape: "ebullition", minutesAvantFin: 0 }],
    ["fruit", { etape: "fermentation", declencheur: { type: "jour", jour: 3 } }],
    ["juice", { etape: "fermentation", declencheur: { type: "jour", jour: 3 } }],
    ["grain", { etape: "empatage" }],
  ];
  let r = e.ajouterFermentescible(cat(FERMENTESCIBLES, "Crystal 60L"), 0.2)(stout);
  const i = r.ingredients.fermentable_additions.length - 1;
  assert.equal((r.ingredients.fermentable_additions[i] as { grain_group?: string }).grain_group, "caramel");
  for (const [genre, moment] of attendus) {
    r = e.changerGenreFermentescible(i, genre)(r);
    valide(r, genre);
    assert.equal(r.ingredients.fermentable_additions[i]!.type, genre);
    assert.deepEqual(momentsF(r)[i], moment, genre);
    if (genre !== "grain") assert.equal("grain_group" in r.ingredients.fermentable_additions[i]!, false, genre);
  }
  // les autres ingrédients n'ont pas bougé
  assert.deepEqual(r.ingredients.fermentable_additions.slice(0, i), stout.ingredients.fermentable_additions.map((f) => ({ ...f, timing: { use: "add_to_mash" } })));
});

test("un sucre saisi à la main avec le genre « sucre » va à l'ébullition, 15 minutes avant la fin ; sans rien choisir, c'est un grain", () => {
  const stout = exemple("oatmeal-stout");
  const i = stout.ingredients.fermentable_additions.length;
  const r = e.ajouterFermentescible(e.fermentescibleSaisi("Sucre du placard", "sugar", 0, 100), 0.3)(stout);
  valide(r, "sucre saisi à la main");
  assert.equal(r.ingredients.fermentable_additions[i]!.type, "sugar");
  assert.deepEqual(momentsF(r)[i], { etape: "ebullition", minutesAvantFin: 15 });
  assert.equal(calculs(r).volumes!.grainKg, calculs(stout).volumes!.grainKg);
  assert.equal(e.GENRE_PAR_DEFAUT, "grain");
  assert.deepEqual(e.fermentescibleSaisi("Malt du voisin", e.GENRE_PAR_DEFAUT, 10, 78), { name: "Malt du voisin", type: "grain", color: { unit: "EBC", value: 10 }, yield: { fine_grind: { unit: "%", value: 78 } } });
});

test("choisir « sucre » à la saisie propose 0 EBC et 100 % ; une valeur déjà modifiée à la main n'est pas remplacée", () => {
  const depart = e.saisieDeDepart();
  assert.equal(depart.genre, "grain");
  assert.deepEqual([depart.ebc, depart.rendement], [10, 78]);
  const sucre = e.saisieAvecGenre(depart, "sugar");
  assert.deepEqual([sucre.genre, sucre.ebc, sucre.rendement], ["sugar", 0, 100]);
  // chaque genre a ses valeurs de départ (tableau du ticket n° 82)
  const attendu: Record<e.GenreFermentescible, [number, number]> = {
    grain: [10, 78], other: [2, 70], sugar: [0, 100], extract: [10, 78], "dry extract": [15, 95], honey: [4, 76], fruit: [10, 10], juice: [10, 10],
  };
  for (const [genre, valeurs] of Object.entries(attendu) as [e.GenreFermentescible, [number, number]][]) {
    const s = e.saisieAvecGenre(sucre, genre);
    assert.deepEqual([s.ebc, s.rendement], valeurs, genre);
  }
  // une couleur modifiée à la main reste ; le rendement, pas touché, suit le genre
  const couleur = e.saisieAvecGenre(e.saisieAvecCouleur(depart, 25), "sugar");
  assert.deepEqual([couleur.ebc, couleur.rendement], [25, 100]);
  // un rendement modifié à la main reste, même s'il vaut la valeur d'un autre genre ; la couleur suit le genre
  const rendement = e.saisieAvecGenre(e.saisieAvecGenre(e.saisieAvecRendement(depart, 95), "dry extract"), "honey");
  assert.deepEqual([rendement.ebc, rendement.rendement], [4, 95]);
  // tout reste modifiable, et le fermentescible saisi porte ce qui est affiché
  const fini = e.saisieAvecCouleur(e.saisieAvecRendement(sucre, 98), 3);
  assert.deepEqual(e.fermentescibleSaisi("Sucre roux", fini.genre, fini.ebc, fini.rendement), { name: "Sucre roux", type: "sugar", color: { unit: "EBC", value: 3 }, yield: { fine_grind: { unit: "%", value: 98 } } });
  // rien n'est modifié en place
  assert.deepEqual([depart.genre, depart.ebc, depart.rendement], ["grain", 10, 78]);
});

test("un sucre ajouté depuis le catalogue arrive 15 minutes avant la fin de l'ébullition ; une recette existante garde son moment", () => {
  for (const nom of ["Sucre blanc", "Sucre candi brun", "Dextrose"]) {
    const r = e.ajouterFermentescible(cat(FERMENTESCIBLES, nom), 0.3)(exemple("oatmeal-stout"));
    assert.deepEqual(momentsF(r).at(-1), { etape: "ebullition", minutesAvantFin: 15 }, nom);
  }
  // une recette enregistrée avec son sucre à 10 minutes : modifier autre chose, ou ajouter un autre sucre, ne le déplace pas
  const ipa = exemple("west-coast-ipa");
  const k = ipa.ingredients.fermentable_additions.findIndex((f) => f.type === "sugar");
  ipa.ingredients.fermentable_additions[k]!.timing = { use: "add_to_boil", time: { unit: "min", value: 10 } };
  const apres = appliquer(ipa, e.changerNom("IPA du dimanche"), e.changerVolume(22), e.ajouterHoublon(cat(HOUBLONS, "Citra"), 20), e.ajouterFermentescible(cat(FERMENTESCIBLES, "Sucre blanc"), 0.2));
  assert.deepEqual(momentsF(apres)[k], { etape: "ebullition", minutesAvantFin: 10 });
  assert.deepEqual(momentsF(apres).at(-1), { etape: "ebullition", minutesAvantFin: 15 });
});

test("le style choisi s'écrit avec ses plages du BJCP, et le fichier reste valide au schéma (ticket n° 51)", () => {
  const r = e.changerStyle("21C")(e.recetteVide());
  assert.deepEqual(r.style, {
    name: "Hazy IPA", category: "IPA", category_number: 21, style_letter: "C", style_guide: "BJCP 2021", type: "beer",
    original_gravity: { minimum: { unit: "sg", value: 1.06 }, maximum: { unit: "sg", value: 1.085 } },
    final_gravity: { minimum: { unit: "sg", value: 1.01 }, maximum: { unit: "sg", value: 1.015 } },
    international_bitterness_units: { minimum: { unit: "IBUs", value: 25 }, maximum: { unit: "IBUs", value: 60 } },
    color: { minimum: { unit: "SRM", value: 3 }, maximum: { unit: "SRM", value: 7 } },
    alcohol_by_volume: { minimum: { unit: "%", value: 6 }, maximum: { unit: "%", value: 9 } },
  });
  valide(r, "style avec ses plages");
  const v = verifierAvantEnregistrement(r);
  assert.ok(v.valide, v.valide ? "" : v.message);
});

test("changer un malt ne change plus le profil d'eau d'un style que le livre ne nomme pas (ticket n° 51)", () => {
  // la NEIPA d'exemple, son style réécrit par l'éditeur ; 600 g de Carafa la font passer de pâle à foncée
  const r = e.changerStyle("21C")(exemple("mosaic-smash-neipa"));
  const avant = analyserRecette(r, CONTEXTE_ESSAI);
  const foncee = e.ajouterFermentescible(cat(FERMENTESCIBLES, "Carafa Special II (sans peau)"), 0.6)(r);
  const apres = analyserRecette(foncee, CONTEXTE_ESSAI);
  assert.ok(avant.calcul.couleur.srm < 9 && apres.calcul.couleur.srm > 18, `${avant.calcul.couleur.srm} puis ${apres.calcul.couleur.srm} SRM`);
  assert.equal(apres.eau!.rangee.id, avant.eau!.rangee.id);
  assert.equal(avant.eau!.rangee.id, "ale-forte-pale");
});
