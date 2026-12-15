// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { calculerRecette } from "./calculs.ts";
import {
  arrondiSel, arrondirLesSels, CALCIUM_MINIMUM, CONCENTRATIONS_PAR_DEFAUT, calciumMinimumPermis, calculerEau, concentrationDuNom, concentrationPermise, forceDeLAcide, ionsApres, nomDeLAcide, objectifEau, PRODUITS_PAR_DEFAUT, proposerSels, rangeeDe, traitementAutomatique, type Ions,
} from "./eau.ts";
import { exemple, MATERIELS_ESSAI, PILOTE } from "./essais.ts";
import { lireMateriel } from "./materiel.ts";
import { mettreALEchelle } from "./partage.ts";
import { SELS, type Ion, type Sel, type Sels } from "./eau.ts";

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

test("un style que le livre ne nomme pas se range au milieu de ses plages, quelle que soit la recette (ticket n° 51)", () => {
  // La NEIPA (21C) : plages du BJCP, 1,060 à 1,085 (72,5 points au milieu), 3 à 7 SRM (5) : ale forte et pâle.
  const { r, c } = chiffres("mosaic-smash-neipa");
  const juste = rangeeDe(r, c);
  assert.deepEqual([juste.id, juste.selon], ["ale-forte-pale", "style"]);
  // la même, claire et légère, puis poussée hors du style : même rangée
  assert.equal(rangeeDe(r, { di: 9, ibu: 10, srm: 2 }).id, juste.id);
  assert.equal(rangeeDe(r, { di: 22, ibu: 110, srm: 35 }).id, juste.id);
  // enregistrée sans ses plages (éditeur d'avant le ticket n° 51) : l'appli les retrouve par le style, sans le fichier
  const sans = { ...r, style: { name: "Hazy IPA", category: "IPA", category_number: 21, style_letter: "C", style_guide: "BJCP 2021", type: "beer" as const } };
  assert.deepEqual([rangeeDe(sans, { di: 22, ibu: 110, srm: 35 }).id, rangeeDe(sans, c).selon], [juste.id, "style"]);
  // par le seul nom du style, quand le fichier ne donne pas son code
  const parNom = { ...r, style: { name: "hazy ipa", category: "IPA", style_guide: "BJCP 2021", type: "beer" as const } };
  assert.deepEqual([rangeeDe(parNom, { di: 9, ibu: 10, srm: 35 }).id, rangeeDe(parNom, c).selon], [juste.id, "style"]);
  // un style nommé par le livre reste rangé comme lui
  const wc = chiffres("west-coast-ipa");
  assert.equal(rangeeDe(wc.r, wc.c).selon, "livre");
});

test("une recette dont le style n'a pas de plages se range d'après ses propres chiffres, et le dit", () => {
  const { r } = chiffres("west-coast-ipa");
  const maison = { ...r, style: { name: "Bière de la maison", category: "Maison", style_guide: "", type: "beer" as const } };
  const pale = rangeeDe(maison, { di: 13, ibu: 50, srm: 5 });
  assert.deepEqual([pale.id, pale.selon], ["ale-moyenne-pale-amere", "recette"]);
  assert.equal(rangeeDe(maison, { di: 13, ibu: 50, srm: 30 }).id, "ale-moyenne-foncee");
  // des plages lues dans le fichier, en EBC : 10 à 20 EBC, soit 7,6 SRM au milieu, pâle
  const ebc = { ...maison, style: { ...maison.style, original_gravity: { minimum: { unit: "plato" as const, value: 12 }, maximum: { unit: "plato" as const, value: 14 } },
    international_bitterness_units: { minimum: { unit: "IBUs" as const, value: 20 }, maximum: { unit: "IBUs" as const, value: 30 } },
    color: { minimum: { unit: "EBC" as const, value: 10 }, maximum: { unit: "EBC" as const, value: 20 } } } };
  const lue = rangeeDe(ebc, { di: 20, ibu: 90, srm: 30 });
  assert.deepEqual([lue.id, lue.selon], ["ale-moyenne-pale-douce", "style"]);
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

// ── Le calcium minimum (Réglages › Produits pour l'eau) ───────────────────────────────────────────────────────────
const sels = (nom: string, depart: Ions, minimum?: number, produits = PRODUITS_PAR_DEFAUT, rapport: number | null = null) => {
  const { r, x, c } = chiffres(nom);
  const v = x.volumes!;
  const o = objectifEau(r, rangeeDe(r, c), rapport);
  const t = minimum === undefined
    ? traitementAutomatique(r, v.eauEmpatage, v.eauRincage, depart, o, produits, 5.4)
    : traitementAutomatique(r, v.eauEmpatage, v.eauRincage, depart, o, produits, 5.4, "lactique", CONCENTRATIONS_PAR_DEFAUT, minimum);
  return { t, o, empatage: ionsApres(depart, t.empatage, v.eauEmpatage), rincage: ionsApres(depart, t.rincage, v.eauRincage) };
};

test("calcium minimum à 50 : les sels proposés pour les recettes d'exemple sont ceux d'avant le réglage", () => {
  // Relevés sur main le 4 décembre 2026, avant le réglage : eau d'essai (dure) puis eau douce. Refaits au ticket n° 105,
  // la perte de 1 L du pilote passant du rinçage à l'empâtage : la même concentration, sur 1 L de plus à l'empâtage et
  // 1 L de moins au rinçage ; puis l'arrondi d'un sel qui laissait un ion sous sa plage monte d'un cran (Punk IPA,
  // Cascade, Double IPA, Mosaic, Oatmeal Stout). Le calcium minimum à 50 donne toujours les sels sans minimum.
  const avant: Record<string, [object, object, object, object]> = {
    "brewdog-punk-ipa-2007": [{ gypse: 1.9, chlorure: 0.9 }, { gypse: 1.7, chlorure: 0.8 }, { gypse: 2.9, chlorure: 1.7 }, { gypse: 2.5, chlorure: 1.5 }],
    "cascade-pale-ale": [{ gypse: 1.8, chlorure: 0.8 }, { gypse: 1.8, chlorure: 0.8 }, { gypse: 2.7, chlorure: 1.6 }, { gypse: 2.6, chlorure: 1.6 }],
    "double-ipa-mandarina": [{ gypse: 2.6, chlorure: 1.3 }, { gypse: 1.4, chlorure: 0.7 }, { gypse: 4, chlorure: 2.4 }, { gypse: 2.1, chlorure: 1.3 }],
    "mosaic-smash-neipa": [{ gypse: 0.3, chlorure: 0.3, epsom: 0.2, sel: 2 }, { gypse: 0.2, chlorure: 0.2, epsom: 0.2, sel: 1.7 }, { gypse: 1.5, chlorure: 3.5, sel: 0.1 }, { gypse: 1.2, chlorure: 2.9, sel: 0.1 }],
    "oatmeal-stout": [{ epsom: 0.6, sel: 0.7 }, { epsom: 0.5, sel: 0.7 }, { gypse: 1.3, chlorure: 1.7 }, { gypse: 1.2, chlorure: 1.6 }],
  };
  for (const [nom, [dureE, dureR, douceE, douceR]] of Object.entries(avant)) {
    for (const minimum of [undefined, 50]) {
      const dure = sels(nom, DURE, minimum).t, douce = sels(nom, DOUCE, minimum).t;
      assert.deepEqual([dure.empatage, dure.rincage, douce.empatage, douce.rincage], [dureE, dureR, douceE, douceR], `${nom}, minimum ${minimum ?? "absent"}`);
    }
  }
  assert.deepEqual(CALCIUM_MINIMUM, { defaut: 50, plage: [50, 150] });
});

test("calcium minimum à 100, sur une eau douce : le calcium proposé atteint 100 mg/L à l'arrondi près, à l'empâtage comme au rinçage, au goût choisi", () => {
  for (const nom of ["cascade-pale-ale", "oatmeal-stout", "mosaic-smash-neipa"]) {
    const a50 = sels(nom, DOUCE, 50), a100 = sels(nom, DOUCE, 100);
    assert.ok(a50.empatage.ca < 95, `${nom} : à 50, le calcium reste sous 100 (${a50.empatage.ca})`);
    for (const [ou, i] of [["empâtage", a100.empatage], ["rinçage", a100.rincage]] as const) {
      assert.ok(Math.abs(i.ca - 100) <= 2.5, `${nom}, ${ou} : calcium ${i.ca}`);
      assert.ok(Math.abs(i.so4 / i.cl / a100.o.rapport - 1) < 0.1, `${nom}, ${ou} : rapport ${i.so4 / i.cl} pour ${a100.o.rapport} voulu`);
    }
  }
  // Le curseur reste le seul maître du goût : à un rapport de 3, le calcium monte et le rapport tient.
  const amer = sels("cascade-pale-ale", DOUCE, 150, PRODUITS_PAR_DEFAUT, 3).empatage;
  assert.ok(Math.abs(amer.ca - 150) <= 2.5 && Math.abs(amer.so4 / amer.cl - 3) < 0.3, JSON.stringify(amer));
});

test("calcium minimum : une eau déjà au-dessus ne reçoit pas de sels en plus à cause de lui", () => {
  // L'eau dure d'essai a 92 mg/L de calcium, et 130 et plus une fois les sels du goût ajoutés.
  for (const nom of ["cascade-pale-ale", "double-ipa-mandarina"]) {
    const a50 = sels(nom, DURE, 50);
    assert.ok(a50.empatage.ca > 120);
    assert.deepEqual(sels(nom, DURE, 120).t, a50.t, nom);
  }
  // Une eau à 160 mg/L de calcium, au-dessus du plus haut minimum : rien ne change, même à 150.
  const riche: Ions = { ...DURE, ca: 160 };
  assert.deepEqual(sels("oatmeal-stout", riche, 150).t, sels("oatmeal-stout", riche, 50).t);
});

test("calcium minimum : seuls les produits cochés servent ; sans sel de calcium, rien ne s'ajoute pour lui", () => {
  const sans = { epsom: true, sel: true, lactique: true };
  assert.deepEqual(sels("cascade-pale-ale", DOUCE, 100, sans).t, sels("cascade-pale-ale", DOUCE, 50, sans).t);
  const gypseSeul = sels("cascade-pale-ale", DOUCE, 100, { gypse: true, sel: true, lactique: true });
  assert.deepEqual(Object.keys(gypseSeul.t.empatage).sort(), ["gypse", "sel"]);
  assert.ok(Math.abs(gypseSeul.empatage.ca - 100) <= 2.5, JSON.stringify(gypseSeul.empatage));
});

test("calcium minimum : hors de 50 à 150, ou illisible, il revient dans les bornes", () => {
  assert.deepEqual([20, 50, 87.5, 150, 400, "x", null, NaN].map(calciumMinimumPermis), [50, 50, 87.5, 150, 150, 50, 50, 50]);
});

test("un style que le livre range dans deux rangées le dit : la couleur de la recette départage (ticket n° 52)", () => {
  const { r } = chiffres("oatmeal-stout");
  // L'American Stout (20B) est rangé en ale moyenne foncée et en ale forte foncée ; la Saison (25B), en pâle et en ambrée.
  const stout = { ...r, style: { ...r.style!, category_number: 20, style_letter: "B" } };
  const s = rangeeDe(stout, { di: 15, ibu: 40, srm: 35 });
  assert.deepEqual([s.selon, s.deuxRangees], ["livre", true]);
  const saison = { ...r, style: { ...r.style!, category_number: 25, style_letter: "B" } };
  assert.equal(rangeeDe(saison, { di: 15, ibu: 30, srm: 4 }).id, "ale-moyenne-pale-amere");
  assert.equal(rangeeDe(saison, { di: 15, ibu: 30, srm: 12 }).id, "ale-moyenne-ambree");
  assert.equal(rangeeDe(saison, { di: 15, ibu: 30, srm: 4 }).deuxRangees, true);
  // Une seule rangée (l'Oatmeal Stout, 16B), un style que le livre ne nomme pas, une recette sans style : non.
  assert.equal(rangeeDe(r, { di: 15, ibu: 30, srm: 35 }).deuxRangees, false);
  const neipa = chiffres("mosaic-smash-neipa");
  assert.deepEqual([rangeeDe(neipa.r, neipa.c).selon, rangeeDe(neipa.r, neipa.c).deuxRangees], ["style", false]);
  const { style: _, ...sansStyle } = r;
  assert.equal(rangeeDe(sansStyle, { di: 15, ibu: 30, srm: 35 }).deuxRangees, false);
});

// ── L'arrondi des sels (ticket n° 105, réponses de l'administrateur du 15 décembre 2026) ───────────────────────────
// Quand l'arrondi le plus proche fait passer un ion sous le bas de sa plage, un seul sel monte d'un cran de l'arrondi
// (0,1 g sous 100 L d'eau, 1 g à partir de 100 L) : un sel que la proposition contient déjà, qui apporte cet ion et ne
// fait sortir aucun autre ion du haut de sa plage (au sens strict) ; s'il y en a plusieurs, celui qui change le moins les
// autres ions ; s'il n'y en a aucun, l'arrondi au plus proche reste.

const EXEMPLES_EAU = ["brewdog-punk-ipa-2007", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"];
const IONS_VISES: Ion[] = ["ca", "mg", "na", "so4", "cl"];
/** Les sels calculés d'une recette d'exemple, sur un matériel d'essai : leurs grammes exacts et proposés, et la plage. */
function selsDe(nom: string, depart: Ions, materiel = PILOTE, volume?: number) {
  const r = volume ? mettreALEchelle(exemple(nom), volume) : exemple(nom);
  const x = calculerRecette(r, lireMateriel(materiel));
  const v = x.volumes!;
  const o = objectifEau(r, rangeeDe(r, { di: x.densites.di, ibu: x.amertume.ibu, srm: x.couleur.srm }));
  const c = proposerSels(depart, o, PRODUITS_PAR_DEFAUT);
  const t = traitementAutomatique(r, v.eauEmpatage, v.eauRincage, depart, o, PRODUITS_PAR_DEFAUT, 5.4);
  const exacts = (l: number): Sels => Object.fromEntries(Object.entries(c).map(([k, cc]) => [k, (cc ?? 0) * l]));
  return { o, v, t, exacts };
}
const auPlusProche = (e: Sels, l: number): Sels => Object.fromEntries(Object.entries(e).map(([k, g]) => [k, arrondiSel(g!, l)]).filter(([, g]) => (g as number) > 0));
const cran = (l: number) => (l >= 100 ? 1 : 0.1);
const plusUnCran = (g: number, l: number) => Math.round((g + cran(l)) * 10) / 10;
/** Les cas d'essai : six exemples, eau douce et dure, pilote et salle d'essai, et un brassin de 200 L sur la salle. */
const CAS_EAU = EXEMPLES_EAU.flatMap((nom) => [DOUCE, DURE].flatMap((depart) => [
  ...MATERIELS_ESSAI.map((m) => ({ nom, depart, m, volume: undefined as number | undefined })), { nom, depart, m: MATERIELS_ESSAI[1]!, volume: 200 },
]));
const AUCUN: Ions = { ca: 0, mg: 0, na: 0, so4: 0, cl: 0, hco3: 0 };
const plagesLarges = (plus: Partial<Record<Ion, readonly [number, number]>>): Record<Ion, readonly [number, number]> =>
  ({ ca: [0, 1000], mg: [0, 1000], na: [0, 1000], so4: [0, 1000], cl: [0, 1000], hco3: [0, 1000], ...plus });

test("arrondi des sels, un sel qui convient : la Cascade sur eau douce prend 2,7 g de gypse à l'empâtage, et ses sulfates atteignent le bas de la plage", () => {
  const { o, v, t, exacts } = selsDe("cascade-pale-ale", DOUCE);
  assert.ok(Math.abs(exacts(v.eauEmpatage).gypse! - 2.62) < 0.01, `${exacts(v.eauEmpatage).gypse} g exacts`);
  assert.equal(auPlusProche(exacts(v.eauEmpatage), v.eauEmpatage).gypse, 2.6, "au plus proche : 2,6 g");
  assert.ok(ionsApres(DOUCE, auPlusProche(exacts(v.eauEmpatage), v.eauEmpatage), v.eauEmpatage).so4 < o.plages.so4[0], "qui laissent les sulfates sous la plage");
  assert.deepEqual(t.empatage, { ...auPlusProche(exacts(v.eauEmpatage), v.eauEmpatage), gypse: 2.7 }, "seul le gypse monte");
  assert.ok(ionsApres(DOUCE, t.empatage, v.eauEmpatage).so4 >= o.plages.so4[0]);
  // Le même cas, réduit : 10 L, des sulfates visés à 47 mg/L ; le gypse monte de 0,8 à 0,9 g.
  const exact = { gypse: (47 * 10) / SELS.gypse.ions.so4 };
  assert.deepEqual(arrondirLesSels(exact, 10, AUCUN, plagesLarges({ so4: [47, 400] })), { gypse: 0.9 });
  // Un sel coché que la proposition laisse à 0 g ne monte pas : la correction rattrape un arrondi, elle n'ajoute rien.
  assert.deepEqual(arrondirLesSels({ ...exact, epsom: 0 }, 10, AUCUN, plagesLarges({ so4: [47, 400] })), { gypse: 0.9 });
});

test("arrondi des sels, un brassin de plus de 100 L : le sel monte d'un cran de l'arrondi, 1 g, jamais plus", () => {
  // 100 L, sulfates visés à 47 mg/L : 8,42 g exacts, 8 g au plus proche (44,6 mg/L), 9 g proposés.
  const exact = { gypse: (47 * 100) / SELS.gypse.ions.so4 };
  assert.deepEqual(arrondirLesSels(exact, 100, AUCUN, plagesLarges({ so4: [47, 400] })), { gypse: 9 });
  assert.deepEqual(arrondirLesSels({ gypse: (47 * 150) / SELS.gypse.ions.so4 }, 150, AUCUN, plagesLarges({ so4: [47, 400] })), { gypse: 13 }, "150 L, 12,6 g exacts : 13 g au plus proche, déjà dans la plage");
  // Les recettes d'exemple à 200 L sur la salle d'essai : de l'eau au-delà de 100 L, et des sels qui montent de 1 g.
  let montes = 0;
  for (const { nom, depart, m, volume } of CAS_EAU.filter((c) => c.volume)) {
    const { v, t, exacts } = selsDe(nom, depart, m, volume);
    for (const [ou, l] of [["empatage", v.eauEmpatage], ["rincage", v.eauRincage]] as const) {
      assert.ok(l >= 100, `${nom}, ${ou} : ${l} L`);
      const proche = auPlusProche(exacts(l), l);
      for (const sel of Object.keys(t[ou]) as Sel[]) if (t[ou][sel] !== proche[sel]) { montes++; assert.equal(t[ou][sel], (proche[sel] ?? 0) + 1, `${nom}, ${ou}, ${sel}`); }
    }
  }
  assert.ok(montes > 0, "le cas se présente à 200 L");
});

test("arrondi des sels, deux sels dont un seul convient : la Mosaic sur eau dure, au rinçage, monte le sel d'Epsom et non le gypse", () => {
  for (const m of MATERIELS_ESSAI) {
    const { o, v, t, exacts } = selsDe("mosaic-smash-neipa", DURE, m);
    const l = v.eauRincage, proche = auPlusProche(exacts(l), l);
    assert.ok(l < 100, `${m.name} : ${l} L, au dixième`);
    assert.ok(ionsApres(DURE, proche, l).so4 < o.plages.so4[0], `${m.name} : au plus proche, les sulfates passent sous la plage`);
    assert.deepEqual(t.rincage, { ...proche, epsom: Math.round((proche.epsom! + 0.1) * 10) / 10 }, `${m.name} : seul le sel d'Epsom monte`);
    // Le gypse aurait fait passer le calcium au-dessus de 100 mg/L.
    assert.ok(ionsApres(DURE, { ...proche, gypse: proche.gypse! + 0.1 }, l).ca > o.plages.ca[1]);
    assert.ok(ionsApres(DURE, t.rincage, l).ca <= o.plages.ca[1], `${m.name} : le calcium reste dans sa plage`);
  }
  // Réduit : deux sels de sulfates, le gypse ferait sortir le calcium (80 + 0,9 g → 101 mg/L), le sel d'Epsom non.
  const exact = { gypse: (30 * 10) / SELS.gypse.ions.so4, epsom: (17 * 10) / SELS.epsom.ions.so4 };
  const plages = plagesLarges({ so4: [47, 400], ca: [0, 100] });
  const proche = { gypse: arrondiSel(exact.gypse, 10), epsom: arrondiSel(exact.epsom, 10) };
  assert.ok(ionsApres({ ...AUCUN, ca: 80 }, proche, 10).so4 < 47);
  assert.deepEqual(arrondirLesSels(exact, 10, { ...AUCUN, ca: 80 }, plages), { ...proche, epsom: Math.round((proche.epsom + 0.1) * 10) / 10 });
  // Les deux conviennent : celui qui change le moins les autres ions (le sel d'Epsom, 9,9 mg/L de magnésium, contre 23,3 de calcium).
  assert.deepEqual(arrondirLesSels(exact, 10, AUCUN, plages), { ...proche, epsom: Math.round((proche.epsom + 0.1) * 10) / 10 });
});

test("arrondi des sels, aucun sel qui convient : l'arrondi reste celui d'aujourd'hui, l'ion reste juste sous sa plage", () => {
  // 10 L, des sulfates visés à 47 mg/L par le seul gypse, sur une eau à 80 mg/L de calcium : 0,8 g laisse 80 + 18,6 mg/L
  // de calcium, 0,9 g en ferait 101 (plage de 0 à 100).
  const exact = { gypse: (47 * 10) / SELS.gypse.ions.so4 };
  const depart = { ...AUCUN, ca: 80 };
  const plages = plagesLarges({ so4: [47, 400], ca: [0, 100] });
  assert.ok(ionsApres(depart, exact, 10).ca <= 100, "les grammes exacts tiennent le calcium dans sa plage");
  assert.deepEqual(arrondirLesSels(exact, 10, depart, plages), { gypse: 0.8 });
  assert.ok(ionsApres(depart, { gypse: 0.8 }, 10).so4 < 47);
  // Le même cas à 100 L, au gramme : 8 g laissent 98,6 mg/L de calcium, 9 g en feraient 101.
  const exact100 = { gypse: (47 * 100) / SELS.gypse.ions.so4 };
  assert.deepEqual(arrondirLesSels(exact100, 100, depart, plages), { gypse: 8 });
});

test("arrondi des sels : seul un sel déjà proposé monte, d'un cran, et seulement pour un ion que le plus proche laissait sous sa plage ; sinon le même", () => {
  let montes = 0;
  for (const { nom, depart, m, volume } of CAS_EAU) {
    const { o, v, t, exacts } = selsDe(nom, depart, m, volume);
    for (const [ou, l] of [["empatage", v.eauEmpatage], ["rincage", v.eauRincage]] as const) {
      const e = exacts(l), proche = auPlusProche(e, l), propose = t[ou];
      const sous = IONS_VISES.filter((k) => ionsApres(depart, e, l)[k] >= o.plages[k][0] - 0.01 && ionsApres(depart, proche, l)[k] < o.plages[k][0]);
      const changes = (Object.keys(e) as Sel[]).filter((sel) => (propose[sel] ?? 0) !== (proche[sel] ?? 0));
      assert.ok(changes.length <= sous.length, `${nom}, ${ou} : un sel au plus par ion sous sa plage`);
      for (const sel of changes) {
        montes++;
        assert.ok((proche[sel] ?? 0) > 0, `${nom}, ${ou}, ${sel} : un sel que la proposition contenait déjà`);
        assert.equal(propose[sel], plusUnCran(proche[sel]!, l), `${nom}, ${ou}, ${sel} : un cran au-dessus`);
        assert.ok(sous.some((k) => k in SELS[sel].ions), `${nom}, ${sel} : pour un ion sous sa plage`);
      }
      if (sous.length === 0) assert.deepEqual(propose, proche, `${nom} : aucun ion ne passe sous sa plage, l'arrondi reste le même`);
    }
  }
  assert.ok(montes > 0, "le cas se présente parmi les recettes d'essai");
});

test("arrondi des sels : la correction ne fait sortir aucun ion du haut de sa plage, pour les recettes d'essai", () => {
  for (const { nom, depart, m, volume } of CAS_EAU) {
    const { o, v, t, exacts } = selsDe(nom, depart, m, volume);
    for (const [ou, l] of [["empatage", v.eauEmpatage], ["rincage", v.eauRincage]] as const) {
      const avant = ionsApres(depart, auPlusProche(exacts(l), l), l), apres = ionsApres(depart, t[ou], l);
      for (const k of IONS_VISES) if (apres[k] > avant[k]) assert.ok(apres[k] <= o.plages[k][1] || avant[k] > o.plages[k][1], `${nom}, ${ou}, ${k} : ${apres[k]} au-dessus de ${o.plages[k][1]}`);
    }
  }
});
