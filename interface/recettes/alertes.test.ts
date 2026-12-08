// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import type { RecetteBeerJson } from "./beerjson.ts";
import { analyserRecette, type Contexte } from "./analyse.ts";
import { alertesDe, nouvellesAlertes, pointsDAttention, REGLES, resumeAlertes, type Alerte } from "./alertes.ts";
import { preparerEditeur } from "./editeur.ts";
import { badgesCarte, signeDuBadge } from "./liste.ts";
import { FERMENTESCIBLES, HOUBLONS, LEVURES } from "./catalogue.ts";
import * as e from "./edition.ts";
import { recetteVide } from "./edition.ts";
import type { ReglagesAlertes } from "./reglages.ts";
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
  // Les titres portent des espaces insécables, ramenées ici à de simples espaces.
  assert.deepEqual(a.map((x) => [x.niveau, x.titre.replace(/\s/g, " ")]), [["mauvais", "Aucun fermentescible"], ["mauvais", "Aucune levure"], ["info", "Pas de style"]]);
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

// ── La fiche (ticket n° 46) ──────────────────────────────────────────────────────────────────────────────────────
/** Une pale ale avec deux points à vérifier : trop de crystal, un houblonnage à cru trop fort. */
const deuxPoints = () => base(
  malt("Crystal 30L", 0.6), e.ajouterHoublon(cat(HOUBLONS, "Citra"), 400),
  (r: RecetteBeerJson) => e.changerMomentHoublon(2, { etape: "fermentation", jours: 4 })(r),
);

test("la fiche montre les deux points d'attention d'une recette, avec le texte de l'éditeur", () => {
  const a = pointsDAttention(deuxPoints(), CONTEXTE_ESSAI);
  // Les titres portent des espaces insécables, ramenées ici à de simples espaces.
  assert.deepEqual(a.map((x) => [x.niveau, x.titre.replace(/\s/g, " ")]), [["attente", "Malts crystal : 16,8 % du grain"], ["attente", "Houblonnage à cru : 20,0 g/L"]]);
  assert.deepEqual(a, preparerEditeur(deuxPoints(), CONTEXTE_ESSAI).alertes);
});

test("une recette en production a ses points d'attention sur la fiche, les mêmes que dans l'éditeur", () => {
  // La West Coast IPA d'exemple est rangée en production (depot.ts) ; le statut ne change rien au calcul.
  const ipa = exemple("west-coast-ipa");
  assert.deepEqual(pointsDAttention(ipa, CONTEXTE_ESSAI), preparerEditeur(ipa, CONTEXTE_ESSAI).alertes);
});

test("un seuil changé dans les réglages change la fiche, et une règle désactivée s'y tait", () => {
  const regles = (alertes: ReglagesAlertes) => pointsDAttention(deuxPoints(), { ...CONTEXTE_ESSAI, alertes }).map((x) => x.regle);
  assert.deepEqual(regles({}), ["crystal", "houblonnage"]);
  assert.deepEqual(regles({ crystal: { seuils: { max: 40 } } }), ["houblonnage"]);
  assert.deepEqual(regles({ houblonnage: { seuils: { max: 25 } } }), ["crystal"]);
  assert.deepEqual(regles({ crystal: { actif: false } }), ["houblonnage"]);
});

test("le compte de la liste (« ⚠ 2 ») et la fiche disent le même nombre", () => {
  const cas: [RecetteBeerJson, Contexte][] = [
    [deuxPoints(), CONTEXTE_ESSAI],
    [deuxPoints(), { ...CONTEXTE_ESSAI, alertes: { crystal: { seuils: { max: 40 } } } }],
    [exemple("west-coast-ipa"), CONTEXTE_ESSAI],
    [recetteVide(), CONTEXTE_ESSAI],
  ];
  for (const [r, c] of cas) {
    const fiche = pointsDAttention(r, c);
    const badge = badgesCarte({ fichier: "essai.beerjson", statut: "production", recette: r }, c).find((b) => /à (corriger|vérifier)$/.test(b.texte));
    const niveau = fiche.some((x) => x.niveau === "mauvais") ? "mauvais" : "attente";
    assert.equal(badge ? Number(signeDuBadge(badge).nombre) : 0, fiche.filter((x) => x.niveau === niveau).length);
  }
  assert.equal(signeDuBadge(badgesCarte({ fichier: "essai.beerjson", statut: "test", recette: deuxPoints() }, CONTEXTE_ESSAI)[1]!).nombre, "2");
});

// ── Ticket n° 38 : la densité d'avant ébullition ne compte plus que la maische ─────────────────────────────────────
test("un sucre au début de l'ébullition ne change aucun point d'attention de l'empâtage ni de la chaudière, qui lisent des volumes", () => {
  const sucre: e.Modification = (r) => e.changerMomentFermentescible(r.ingredients.fermentable_additions.length, { etape: "ebullition", minutesAvantFin: 60 })(e.ajouterFermentescible(cat(FERMENTESCIBLES, "Sucre blanc"), 0.3)(r));
  const volumes = (a: Alerte[]) => a.filter((x) => /Avant ébullition|cuve|chaudière|rinçage|L\/kg/i.test(`${x.titre} ${x.detail}`));
  // Une chaudière qui déborde, puis une recette sans défaut : les mêmes points, mot pour mot, avec et sans le sucre.
  const sans = alertes(base(e.changerVolume(29.5))), avec = alertes(base(e.changerVolume(29.5), sucre));
  assert.equal(de(sans, "chaudiere")[0]?.titre, "Avant ébullition : 35,0\u00a0L pour une chaudière de 30,0\u00a0L");
  assert.ok(volumes(sans).length >= 1);
  assert.deepEqual(volumes(avec), volumes(sans));
  assert.deepEqual(volumes(alertes(base(sucre))), volumes(alertes(base())));
  // La DI, elle, compte ce sucre : c'est elle que lit la règle du style.
  const a = analyserRecette(base(), CONTEXTE_ESSAI), b = analyserRecette(base(sucre), CONTEXTE_ESSAI);
  assert.ok(b.calcul.densites.di > a.calcul.densites.di + 0.3);
  assert.ok(Math.abs(b.calcul.densites.avantEbullition! - a.calcul.densites.avantEbullition!) < 1e-9);
});

// ── Les balles de riz de l'alerte « Grain sans enveloppe » (ticket n° 104) ───────────────────────────────────────────
/** Un brassin de `kg` de grain, dont autant de blé, d'avoine et de seigle qu'indiqué ; le reste en Pale Ale. */
const brassin = (total: number, sansEnveloppe: [string, number][], ...m: e.Modification[]): RecetteBeerJson => base(
  e.retirerFermentescible(1), e.retirerFermentescible(0), e.changerVolume(600),
  malt("Malt Pale Ale", total - sansEnveloppe.reduce((s, [, kg]) => s + kg, 0)),
  ...sansEnveloppe.map(([nom, kg]) => malt(nom, kg)), ...m,
);
const sansEnveloppe = (r: RecetteBeerJson) => de(alertes(r), "sans-enveloppe");
/** Les textes, aux espaces insécables près. */
const net = (s: string | undefined) => s?.replace(/\s/g, " ");
const balles = (kg: number) => malt("Balles de riz", kg);
const ble115 = (...m: e.Modification[]) => brassin(115, [["Malt de blé", 46]], ...m);

test("115 kg de grain dont 46 kg de blé, sans balles de riz : le conseil propose 4,6 kg, 4 % du grain", () => {
  const a = sansEnveloppe(ble115());
  assert.equal(a.length, 1);
  assert.equal(net(a[0]!.titre), "Avoine, blé, seigle : 40 % du grain");
  assert.equal(net(a[0]!.conseil), "Ajouter 4,6 kg de balles de riz (4 % du grain) ou filtrer plus lentement.");
  assert.deepEqual(a[0]!.ajout, { nom: "Balles de riz", kg: 4.6 });
});

test("100 kg de grain dont 70 kg d'avoine, de blé et de seigle : la proposition s'arrête à 5 % du grain", () => {
  const a = sansEnveloppe(brassin(100, [["Malt de blé", 40], ["Flocons d’avoine", 20], ["Malt de seigle", 10]]));
  assert.equal(net(a[0]!.titre), "Avoine, blé, seigle : 70 % du grain");
  // 10 % des 70 kg feraient 7 kg : plus que les 5 kg de 5 % du grain
  assert.equal(net(a[0]!.conseil), "Ajouter 5,0 kg de balles de riz (5 % du grain) ou filtrer plus lentement.");
  assert.equal(a[0]!.ajout?.kg, 5);
});

test("les balles de riz déjà empâtées comptent : 2 kg, il en propose 2,6 kg de plus ; 5 kg, il ne propose plus d'en ajouter", () => {
  const deux = sansEnveloppe(ble115(balles(2)))[0]!;
  assert.equal(net(deux.conseil), "Ajouter 2,6 kg de balles de riz de plus (2 % du grain) ou filtrer plus lentement.");
  assert.equal(deux.ajout?.kg, 2.6);
  const cinq = sansEnveloppe(ble115(balles(5)));
  assert.equal(cinq.length, 1, "la filtration reste lente");
  assert.equal(cinq[0]!.ajout, undefined);
  assert.doesNotMatch(cinq[0]!.conseil!, /Ajouter/);
  assert.match(cinq[0]!.conseil!, /filtration lente/);
});

test("seules comptent les balles de riz empâtées, à l'empâtage", () => {
  const ailleurs = (r: RecetteBeerJson) => e.changerMomentFermentescible(r.ingredients.fermentable_additions.length - 1, { etape: "ebullition", minutesAvantFin: 60 })(r);
  assert.equal(sansEnveloppe(ble115(balles(5), ailleurs))[0]!.ajout?.kg, 4.6);
});

test("les balles de riz ne comptent pas dans la part des grains sans enveloppe, ni dans le grain du plafond", () => {
  const avec = sansEnveloppe(ble115(balles(5)))[0]!;
  assert.equal(net(avec.titre), "Avoine, blé, seigle : 40 % du grain");
  // à 31 % de blé, la part reste au-dessus du seuil de 30 %, quelle que soit la masse de balles
  assert.equal(sansEnveloppe(brassin(100, [["Malt de blé", 31]], balles(4))).length, 1);
  // le plafond se compte sur les 100 kg de grain, pas sur 104 kg
  assert.equal(sansEnveloppe(brassin(100, [["Malt de blé", 40], ["Flocons d’avoine", 20], ["Malt de seigle", 10]], balles(1)))[0]!.ajout?.kg, 4);
});

test("« Rice Hulls », dans une recette importée, est reconnu comme des balles de riz", () => {
  const rice = (r: RecetteBeerJson) => e.ajouterFermentescible({ name: "Rice Hulls", type: "grain", grain_group: "adjunct", color: { unit: "EBC", value: 0 }, yield: { fine_grind: { unit: "%", value: 0 } } }, 2)(r);
  const a = sansEnveloppe(ble115(rice))[0]!;
  assert.equal(a.ajout?.kg, 2.6);
  assert.equal(net(a.titre), "Avoine, blé, seigle : 40 % du grain");
});

test("sous le seuil de l'alerte, rien ne change : ni alerte, ni proposition", () => {
  assert.deepEqual(sansEnveloppe(brassin(100, [["Malt de blé", 30]])), []);
  assert.deepEqual(sansEnveloppe(base(malt("Malt de blé", 1))), []);
});
