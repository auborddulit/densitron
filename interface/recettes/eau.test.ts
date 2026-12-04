// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { calculerRecette } from "./calculs.ts";
import {
  calculerEau, concentrationDuNom, concentrationPermise, forceDeLAcide, ionsApres, nomDeLAcide, objectifEau, PRODUITS_PAR_DEFAUT, proposerSels, rangeeDe, traitementAutomatique, type Ions,
} from "./eau.ts";
import { exemple, PILOTE } from "./essais.ts";
import { lireMateriel } from "./materiel.ts";

const DOUCE: Ions = { ca: 12, mg: 1, na: 3, so4: 6, cl: 1, hco3: 38 };
const DURE: Ions = { ca: 92, mg: 8, na: 12, so4: 38, cl: 24, hco3: 268 };
const chiffres = (nom: string) => { const r = exemple(nom); const x = calculerRecette(r, lireMateriel(PILOTE)); return { r, x, c: { di: x.densites.di, ibu: x.amertume.ibu, srm: x.couleur.srm } }; };

test("un gramme de gypse par litre apporte 233 mg de calcium et 558 mg de sulfates", () => {
  const i = ionsApres({ ca: 0, mg: 0, na: 0, so4: 0, cl: 0, hco3: 0 }, { gypse: 10 }, 10);
  assert.equal(Math.round(i.ca), 233); assert.equal(Math.round(i.so4), 558);
});

test("chaque style est rangé comme dans « Water » (Palmer et Kaminski) ; les autres, par leur densité, leur couleur et leur amertume", () => {
  const rangee = (nom: string) => { const { r, c } = chiffres(nom); return rangeeDe(r, c).id; };
  assert.equal(rangee("west-coast-ipa"), "ale-moyenne-pale-amere");
  assert.equal(rangee("oatmeal-stout"), "ale-moyenne-foncee");
  assert.equal(rangee("double-ipa-mandarina"), "ale-moyenne-pale-amere");
  // la NEIPA (21C) n'est pas dans le livre : par la règle, ale forte et pâle
  assert.equal(rangee("mosaic-smash-neipa"), "ale-forte-pale");
  // sans style, une lager légère et pâle
  const { r, c } = chiffres("west-coast-ipa");
  delete r.style;
  assert.equal(rangeeDe(r, { di: 10, ibu: 18, srm: 3 }, true).id, "lager-legere-pale");
  assert.equal(rangeeDe(r, { di: 13, ibu: 50, srm: 5 }).id, "ale-moyenne-pale-amere");
  assert.equal(rangeeDe(r, { di: 13, ibu: 20, srm: 5 }).id, "ale-moyenne-pale-douce");
  // la West Coast IPA elle-même, sans son style : DI au-delà de 65 points et pâle (8 SRM), donc ale forte et pâle
  assert.ok(c.di > 15.9 && c.srm > 7.5 && c.srm < 9, JSON.stringify(c));
  assert.equal(rangeeDe(r, c).id, "ale-forte-pale");
  // à 9 SRM, la même serait ambrée
  assert.equal(rangeeDe(r, { ...c, srm: 9 }).id, "ale-forte-ambree");
});

test("au plus juste : le bas des plages du style, sulfates et chlorures à 50 mg/L au moins, au rapport voulu", () => {
  const { r, c } = chiffres("west-coast-ipa");
  const o = objectifEau(r, rangeeDe(r, c));
  assert.deepEqual([o.so4, o.cl], [100, 50]);
  const i = ionsApres(DOUCE, proposerSels(DOUCE, o, PRODUITS_PAR_DEFAUT), 1);
  assert.ok(Math.abs(i.so4 - 100) < 4 && Math.abs(i.cl - 50) < 4 && i.ca >= 50, JSON.stringify(i));
  const neipa = chiffres("mosaic-smash-neipa");
  const on = objectifEau(neipa.r, rangeeDe(neipa.r, neipa.c));
  assert.deepEqual([on.so4, on.cl], [50, 100]);
  const trois = objectifEau(r, rangeeDe(r, c), 3);
  const it = ionsApres(DOUCE, proposerSels(DOUCE, trois, PRODUITS_PAR_DEFAUT), 1);
  assert.ok(Math.abs(it.so4 / it.cl - 3) < 0.2, `rapport ${it.so4 / it.cl}`);
});

test("seuls les produits cochés sont proposés", () => {
  const { r, c } = chiffres("west-coast-ipa");
  const s = proposerSels(DOUCE, objectifEau(r, rangeeDe(r, c)), { gypse: true, sel: true });
  assert.equal(s.chlorure, undefined); assert.equal(s.epsom, undefined);
  assert.ok((s.gypse ?? 0) > 0 && (s.sel ?? 0) > 0, JSON.stringify(s));
});

test("pH d'empâtage : les malts d'un stout sont plus acides ; le traitement automatique amène le pH visé", () => {
  const stout = chiffres("oatmeal-stout"), pale = chiffres("west-coast-ipa");
  const sansRien = { empatage: {}, rincage: {}, acide: "lactique" as const, acideEmpatage: 0, acideRincage: 0 };
  const phDI = (x: typeof stout) => calculerEau(x.r, x.x.volumes!.eauEmpatage, x.x.volumes!.eauRincage, DURE, sansRien, 5.4).phDistille!;
  assert.ok(phDI(stout) < phDI(pale));
  for (const x of [stout, pale]) {
    const v = x.x.volumes!;
    const t = traitementAutomatique(x.r, v.eauEmpatage, v.eauRincage, DURE, objectifEau(x.r, rangeeDe(x.r, x.c)), PRODUITS_PAR_DEFAUT, 5.4);
    const w = calculerEau(x.r, v.eauEmpatage, v.eauRincage, DURE, t, 5.4);
    assert.ok(Math.abs(w.ph! - 5.4) < 0.03, `${x.r.name} : pH ${w.ph}`);
    assert.ok(w.empatageTraitee.ca <= 150 && w.empatageTraitee.so4 <= 500 && w.empatageTraitee.cl <= 200 && w.empatageTraitee.na <= 100, JSON.stringify(w.empatageTraitee));
  }
});

// ── La concentration des acides ───────────────────────────────────────────────────────────────────────────────────

test("la force d'un acide suit sa concentration : 88 % lactique fait 11,8 mEq/mL, 80 % en fait 10,5", () => {
  assert.ok(Math.abs(forceDeLAcide("lactique", 88) - 11.78) < 0.01, String(forceDeLAcide("lactique", 88)));
  assert.ok(Math.abs(forceDeLAcide("lactique", 80) - 10.54) < 0.01, String(forceDeLAcide("lactique", 80)));
  assert.ok(Math.abs(forceDeLAcide("phosphorique", 75) - 12.09) < 0.01, String(forceDeLAcide("phosphorique", 75)));
  // Plus concentré, plus fort, sans saut d'un point de la table des densités au suivant.
  for (const acide of ["lactique", "phosphorique"] as const) {
    for (let p = 10; p < 85; p += 0.5) assert.ok(forceDeLAcide(acide, p + 0.5) > forceDeLAcide(acide, p), `${acide} ${p}`);
  }
});

test("la force des acides recoupe le tableau de Mash Made Easy, une fois comptée la part dissociée à pH 5,40", () => {
  // Larry Sayre donne les forces « à pH 5,40 » : la force pleine, multipliée par la part de l'acide qui cède son
  // proton à ce pH (lactique, pKa 3,86), ou par un peu plus d'un proton (phosphorique, second pKa 7,20).
  const lactique = 1 / (1 + 10 ** (3.86 - 5.4));
  const second = 10 ** (5.4 - 7.2);
  const phosphorique = 1 + second / (1 + second);
  const tableau: ["lactique" | "phosphorique", number, number][] = [
    ["lactique", 88, 11.451], ["lactique", 80, 10.246],
    ["phosphorique", 10, 1.0903], ["phosphorique", 30, 3.667], ["phosphorique", 75, 12.262], ["phosphorique", 85, 14.856],
  ];
  for (const [acide, pourcent, attendu] of tableau) {
    const calcule = forceDeLAcide(acide, pourcent) * (acide === "lactique" ? lactique : phosphorique);
    assert.ok(Math.abs(calcule - attendu) / attendu < 0.005, `${acide} ${pourcent} % : ${calcule.toFixed(3)} pour ${attendu}`);
  }
});

test("la concentration d'un acide reste dans sa plage, et son nom la porte", () => {
  assert.equal(concentrationPermise("lactique", 88), 88);
  assert.equal(concentrationPermise("lactique", 400), 90);
  assert.equal(concentrationPermise("phosphorique", 0), 5);
  assert.equal(concentrationPermise("lactique", "x"), 80, "ce qui n'est pas un nombre prend la concentration par défaut");
  assert.equal(concentrationPermise("phosphorique", undefined), 75);
  assert.equal(nomDeLAcide("lactique", 80), "Acide lactique 80 %");
  assert.equal(nomDeLAcide("phosphorique", 75), "Acide phosphorique 75 %");
  assert.equal(nomDeLAcide("lactique", 87.5), "Acide lactique 87,5 %");
  assert.equal(concentrationDuNom("lactique", "Acide lactique 87,5 %"), 87.5);
  assert.equal(concentrationDuNom("lactique", "Lactic Acid 88%"), 88);
  assert.equal(concentrationDuNom("lactique", "Lactic Acid"), null);
  assert.equal(concentrationDuNom("phosphorique", "Phosphoric Acid 100%"), null, "hors de la plage : on ne s'y fie pas");
});

test("un acide moins concentré demande plus de millilitres, pour le même pH", () => {
  const { r, x, c } = chiffres("west-coast-ipa");
  const v = x.volumes!;
  const o = objectifEau(r, rangeeDe(r, c));
  const t80 = traitementAutomatique(r, v.eauEmpatage, v.eauRincage, DURE, o, PRODUITS_PAR_DEFAUT, 5.4, "lactique", { lactique: 80, phosphorique: 75 });
  const t88 = traitementAutomatique(r, v.eauEmpatage, v.eauRincage, DURE, o, PRODUITS_PAR_DEFAUT, 5.4, "lactique", { lactique: 88, phosphorique: 75 });
  assert.deepEqual([t80.concentration, t88.concentration], [80, 88]);
  assert.ok(t80.acideEmpatage > t88.acideEmpatage && t88.acideEmpatage > 0, `${t80.acideEmpatage} mL à 80 %, ${t88.acideEmpatage} mL à 88 %`);
  // Le rapport des doses est celui des forces, à l'arrondi du dixième de mL près.
  assert.ok(Math.abs(t80.acideEmpatage / t88.acideEmpatage - forceDeLAcide("lactique", 88) / forceDeLAcide("lactique", 80)) < 0.03);
  for (const t of [t80, t88]) assert.ok(Math.abs(calculerEau(r, v.eauEmpatage, v.eauRincage, DURE, t, 5.4).ph! - 5.4) < 0.03);
  // Les mêmes millilitres d'un acide plus faible descendent moins le pH.
  const phFaible = calculerEau(r, v.eauEmpatage, v.eauRincage, DURE, { ...t88, concentration: 50 }, 5.4).ph!;
  assert.ok(phFaible > calculerEau(r, v.eauEmpatage, v.eauRincage, DURE, t88, 5.4).ph!);
});
