// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RecetteBeerJson } from "./beerjson.ts";
import { analyserRecette, type Contexte } from "./analyse.ts";
import { alertesDe, nouvellesAlertes, REGLES, resumeAlertes, type Alerte } from "./alertes.ts";
import { FERMENTESCIBLES, HOUBLONS, LEVURES } from "./catalogue.ts";
import * as e from "./edition.ts";
import { exemple, stoutTropFonce, CONTEXTE_ESSAI } from "./essais.ts";

const cat = <T extends { name: string }>(l: T[], nom: string) => l.find((x) => x.name === nom)!;
const malt = (nom: string, kg: number) => e.ajouterFermentescible(cat(FERMENTESCIBLES, nom), kg);
/** Une pale ale de 20 L sans défaut, à laquelle chaque essai ajoute le sien. */
const base = (...m: e.Modification[]): RecetteBeerJson => [
  e.changerStyle("18B"), malt("Malt Pale Ale", 4.2), malt("Crystal 30L", 0.25),
  e.ajouterHoublon(cat(HOUBLONS, "Cascade"), 35), (r: RecetteBeerJson) => e.changerMomentHoublon(0, { etape: "ebullition", minutesAvantFin: 60 })(r),
  e.ajouterHoublon(cat(HOUBLONS, "Cascade"), 30), e.choisirLevure(cat(LEVURES, "SafAle S-04")),
  ...m,
].reduce((r, f) => f(r), e.recetteVide());
const alertes = (r: RecetteBeerJson, c: Contexte = {}) => alertesDe(r, analyserRecette(r, { ...CONTEXTE_ESSAI, ...c }));
const de = (a: Alerte[], regle: string) => a.filter((x) => x.regle === regle);

test("il y a 17 règles, chacune avec son nom et son explication", () => {
  assert.equal(REGLES.length, 17);
  assert.equal(new Set(REGLES.map((r) => r.id)).size, 17);
  for (const r of REGLES) assert.ok(r.nom && r.explication.length > 40, r.id);
});

test("une recette sans défaut n'a aucun point d'attention", () => {
  assert.deepEqual(alertes(base()).map((a) => `${a.regle} : ${a.titre}`), []);
  assert.deepEqual(alertes(exemple("cascade-pale-ale")), []);
});

test("un malt au-dessus de son taux conseillé est à vérifier, et à corriger au-delà d'une fois et demie", () => {
  const a = de(alertes(base(malt("Malt chocolat de blé", 0.6))), "malt-max");
  assert.equal(a.length, 1);
  assert.equal(a[0]!.niveau, "mauvais");
  assert.match(a[0]!.titre, /^Malt chocolat de blé : 11,9 % du grain$/);
  assert.match(a[0]!.conseil!, /^Ramener à \d+ g pour revenir à 7 %\.$/);
  assert.equal(de(alertes(base(malt("Malt chocolat de blé", 0.4))), "malt-max")[0]!.niveau, "attente");
});

test("torréfiés au-delà de 10 %, crystal au-delà de 15 %, sucre au-delà de 20 %", () => {
  assert.equal(de(alertes(base(malt("Malt chocolat", 0.4), malt("Orge torréfiée", 0.25))), "torrefies").length, 1);
  assert.equal(de(alertes(base(malt("Crystal 60L", 0.6))), "crystal").length, 1);
  assert.equal(de(alertes(base(malt("Sucre blanc", 1.3))), "sucre").length, 1);
});

test("avoine, blé et seigle au-delà de 30 % du grain empâté annoncent une filtration lente", () => {
  const a = de(alertes(base(malt("Malt de blé", 2.4))), "sans-enveloppe");
  assert.equal(a.length, 1);
  assert.match(a[0]!.conseil!, /balles de riz/);
});

test("hors des chiffres du style : un simple signalement « Hors style »", () => {
  const a = de(alertes(stoutTropFonce()), "style");
  assert.deepEqual(a.map((x) => [x.niveau, x.etiquette, x.titre]), [["info", "Hors style", "Couleur 82 EBC : au-dessus du style"]]);
  // l'Oatmeal Stout d'exemple, elle, est dans son style : 68 EBC, pour 79 au plus
  assert.deepEqual(de(alertes(exemple("oatmeal-stout")), "style"), []);
});

test("la cuve d'empâtage et la chaudière qui débordent sont à corriger", () => {
  const a = alertes(base(malt("Malt Pale Ale", 5)));
  assert.equal(de(a, "cuve-empatage")[0]?.niveau, "mauvais");
  const chaudiere = alertes(base(e.changerVolume(29.5)));
  assert.equal(de(chaudiere, "chaudiere")[0]?.niveau, "mauvais");
});

test("empâtage trop épais, pas d'eau de rinçage, saccharification hors de 62 à 72 °C", () => {
  const avecPalier = (ratio: number, temperature: number) => (r: RecetteBeerJson) => {
    const x = structuredClone(r);
    x.mash!.mash_steps[0]!.water_grain_ratio = { unit: "l/kg", value: ratio };
    x.mash!.mash_steps[0]!.step_temperature = { unit: "C", value: temperature };
    return x;
  };
  assert.equal(de(alertes(base(avecPalier(2, 66))), "epaisseur").length, 1);
  assert.equal(de(alertes(base(avecPalier(7, 66))), "rincage").length, 1);
  assert.deepEqual(de(alertes(base(avecPalier(3, 75))), "saccharification").map((x) => x.titre), ["Saccharification à 75 °C"]);
});

test("une ébullition courte avec plus de la moitié de Pilsner annonce du DMS", () => {
  const pils = [e.retirerFermentescible(0), malt("Malt Pilsner", 4.2)];
  assert.equal(de(alertes(base(...pils, e.changerEbullition(45))), "dms").length, 1);
  assert.equal(de(alertes(base(...pils)), "dms").length, 0);
});

test("houblonnage à cru au-delà de 15 g/L", () => {
  const cru = (r: RecetteBeerJson) => e.changerMomentHoublon(2, { etape: "fermentation", jours: 4 })(r);
  assert.deepEqual(de(alertes(base(e.ajouterHoublon(cat(HOUBLONS, "Citra"), 400), cru)), "houblonnage").map((x) => x.titre), ["Houblonnage à cru : 20,0 g/L"]);
});

test("une levure qui ne supporte pas l'alcool prévu, et une fermentation hors de sa plage", () => {
  const forte = base(malt("Malt Pale Ale", 4));
  assert.equal(de(alertes(forte), "levure-alcool").length, 1);
  const chaude = base(e.changerEtapeFermentation(0, { temperature: 25 }));
  assert.deepEqual(de(alertes(chaude), "fermentation").map((x) => x.detail), ["SafAle S-04 : 15 à 20 °C."]);
});

test("un pH d'empâtage hors de 5,2 à 5,6 : sans acide, l'eau calcaire le fait monter", () => {
  assert.equal(de(alertes(base()), "ph").length, 0);
  const a = de(alertes(base(), { produits: {} }), "ph");
  assert.equal(a.length, 1);
  assert.match(a[0]!.detail, /Au-dessus de 5,6/);
});

test("une recette vide est incomplète : ni fermentescible ni levure (à corriger), ni style (signalement)", () => {
  const a = alertes(e.recetteVide());
  assert.deepEqual(a.map((x) => [x.niveau, x.titre]), [["mauvais", "Aucun fermentescible"], ["mauvais", "Aucune levure"], ["info", "Pas de style"]]);
  assert.deepEqual(resumeAlertes(a), [{ niveau: "mauvais", texte: "2 à corriger" }, { niveau: "info", texte: "1 signalement" }]);
});

test("ajouter un ingrédient dit les points d'attention qu'il fait apparaître, pas ceux qui étaient déjà là et dont le chiffre bouge", () => {
  // Ce stout est déjà trop foncé pour son style : ajouter du crystal fonce encore, mais la couleur n'est pas nouvelle.
  const r = stoutTropFonce();
  const apres = alertes(malt("Crystal 60L", 1)(r));
  const nouvelles = nouvellesAlertes(alertes(r), apres);
  assert.ok(nouvelles.some((x) => x.regle === "crystal"));
  assert.ok(apres.some((x) => x.sujet === "Couleur") && !nouvelles.some((x) => x.sujet === "Couleur"));
});
