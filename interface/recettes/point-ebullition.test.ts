// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le point d'ébullition de la brasserie (ticket n° 98) : en altitude, le moût bout sous 100 °C, et l'amertume suit.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { alertesDe } from "./alertes.ts";
import { pointEbullitionALAltitude } from "./altitude.ts";
import { analyserRecette, type Contexte } from "./analyse.ts";
import { calculerAmertume, REGLAGES_AMERTUME } from "./amertume.ts";
import type { Moment, RecetteBeerJson } from "./beerjson.ts";
import { calculerDensites } from "./densites.ts";
import { preparerEditeur } from "./editeur.ts";
import { CONTEXTE_ESSAI, EAU_ESSAI, exemple, PILOTE } from "./essais.ts";
import { EXEMPLES, recettesDuReleve, releve } from "./essais/releve-a-100.ts";
import { preparerFiche } from "./fiche.ts";
import { beerjsonDePartage, markdownDePartage } from "./partage.ts";
import { contexteDesReglages, fusionnerReglages, changerReglage, lireReglagesDuTexte, REGLAGES_PAR_DEFAUT, texteDesReglages } from "./reglages.ts";
import { finaliserEau, reglagesParDefaut } from "./reglages-eau.ts";
import { calculerVolumes } from "./volumes.ts";
import { lireMateriel } from "./materiel.ts";

const c = (value: number) => ({ unit: "C" as const, value });
const min = (value: number) => ({ unit: "min" as const, value });

test("à 100 °C, toutes les valeurs calculées des recettes d'exemple restent celles d'avant le ticket", () => {
  const avant = JSON.parse(readFileSync(new URL("./essais/valeurs-a-100.json", import.meta.url), "utf8")) as Record<string, unknown>;
  assert.deepEqual(releve({ pointEbullition: 100 }), avant);
  assert.deepEqual(releve(), avant, "sans réglage, 100 °C");
});

/** L'Oatmeal Stout, son premier houblon au moment donné, avec les étapes d'avant ébullition et de hopstand. */
function variante(timing: Moment, hopstand = 80): { r: RecetteBeerJson; di: number } {
  const r = exemple("oatmeal-stout");
  r.boil = { boil_time: min(60), boil_steps: [
    { name: "Montée en température", start_temperature: c(70), end_temperature: c(100), step_time: min(30) },
    { name: "Ébullition", start_temperature: c(100), step_time: min(60) },
    { name: `Hopstand à ${hopstand} °C`, start_temperature: c(hopstand), step_time: min(20) },
  ] };
  r.ingredients.hop_additions = [{ ...r.ingredients.hop_additions![0]!, timing }];
  return { r, di: calculerDensites(r).sg.di };
}
const ibu = (timing: Moment, pointEbullition: number, methode: "Tinseth" | "Rager" = "Tinseth") => {
  const { r, di } = variante(timing);
  return calculerAmertume(r, di, { ...REGLAGES_AMERTUME, methode, pointEbullition }).ibu;
};
const a60: Moment = { use: "add_to_boil", step: 2, time: min(60) };
const a15: Moment = { use: "add_to_boil", step: 2, time: min(15) };

test("sous 100 °C, l'ébullition amérise moins, un ajout de 15 min plus qu'un ajout de 60 min ; premier moût et empâtage aussi", () => {
  for (const methode of ["Tinseth", "Rager"] as const) {
    const baisse = (m: Moment) => 1 - ibu(m, 96.7, methode) / ibu(m, 100, methode);
    const b60 = baisse(a60), b15 = baisse(a15);
    assert.ok(b60 > 0.1 && b60 < 0.25, `${methode}, 60 min : ${b60}`);
    assert.ok(b15 > b60, `${methode}, 15 min : ${b15} contre ${b60} à 60 min`);
    assert.ok(Math.abs(baisse({ use: "add_to_boil", step: 1 }) - b60) < 1e-9, "premier moût : comme une ébullition complète");
    assert.ok(Math.abs(baisse({ use: "add_to_mash" }) - b60) < 1e-9, "empâtage : comme une ébullition complète");
  }
  assert.ok(ibu(a60, 85) < ibu(a60, 96.7), "plus haut, encore moins");
});

test("un hopstand à 80 °C donne les mêmes IBU quel que soit le point d'ébullition", () => {
  const stand: Moment = { use: "add_to_boil", step: 3, duration: min(20) };
  for (const pe of [85, 96.7, 99.9]) assert.equal(ibu(stand, pe), ibu(stand, 100));
});

test("l'aide donne 100 °C au niveau de la mer et 96,7 °C à 1 000 m", () => {
  assert.equal(pointEbullitionALAltitude(0), 100);
  assert.equal(pointEbullitionALAltitude(1000), 96.7);
  assert.ok(pointEbullitionALAltitude(2000) < 96.7);
  assert.equal(pointEbullitionALAltitude(9000), 85, "borné au réglage le plus bas");
  assert.equal(pointEbullitionALAltitude(-400), 100, "borné à 100 °C");
});

test("à 96,7 °C, une infusion sans température se calcule avec de l'eau à 96,7 °C, et une eau écrite plus chaude est plafonnée", () => {
  const r = recettesDuReleve().find(([n]) => n === "variante : paliers par infusion")![1];
  r.mash!.mash_steps[2] = { ...r.mash!.mash_steps[2]!, infuse_temperature: c(99) };
  const m = lireMateriel(PILOTE);
  const v100 = calculerVolumes(r, m), v = calculerVolumes(r, m, 96.7);
  assert.deepEqual(v100.infusions.map((x) => x.temperature), [100, 99]);
  assert.deepEqual(v.infusions.map((x) => x.temperature), [96.7, 96.7]);
  assert.ok(v.infusions[0]!.litres > v100.infusions[0]!.litres, "l'eau moins chaude : il en faut plus");
  const a = analyserRecette(r, contexteA(96.7));
  assert.deepEqual(a.calcul.volumes!.infusions.map((x) => x.temperature), [96.7, 96.7], "le point d'ébullition passe par le contexte");
});

/** Le contexte de réglages remplis, au point d'ébullition donné. */
const contexteA = (pointEbullition: number): Contexte => ({ ...CONTEXTE_ESSAI, ...contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI, pointEbullition }, [PILOTE]) });

test("le réglage se lit de façon tolérante, s'écrit, se fusionne et passe par le contexte des calculs", () => {
  assert.equal(REGLAGES_PAR_DEFAUT.pointEbullition, 100);
  assert.equal(lireReglagesDuTexte("{}").pointEbullition, 100, "un fichier ancien : 100 °C");
  assert.equal(lireReglagesDuTexte(JSON.stringify({ pointEbullition: "x" })).pointEbullition, 100);
  assert.equal(lireReglagesDuTexte(JSON.stringify({ pointEbullition: 50 })).pointEbullition, 85, "borné à sa plage");
  assert.equal(lireReglagesDuTexte(JSON.stringify({ pointEbullition: 120 })).pointEbullition, 100);
  assert.equal(lireReglagesDuTexte(JSON.stringify({ pointEbullition: 96.7 })).pointEbullition, 96.7);
  const { reglages, cle } = changerReglage(REGLAGES_PAR_DEFAUT, "pointEbullition", 96.7);
  assert.deepEqual(lireReglagesDuTexte(texteDesReglages(reglages)), reglages);
  assert.doesNotMatch(texteDesReglages(reglages), /altitude/i, "l'altitude n'est pas gardée");
  assert.equal(fusionnerReglages(changerReglage(REGLAGES_PAR_DEFAUT, "couleur", "SRM").reglages, reglages, [cle]).pointEbullition, 96.7, "se synchronise clé par clé");
  assert.equal(contexteDesReglages(reglages, []).reglages?.pointEbullition, 96.7);
  assert.ok(analyserRecette(exemple("cascade-pale-ale"), contexteA(96.7)).calcul.amertume.ibu < analyserRecette(exemple("cascade-pale-ale"), contexteA(100)).calcul.amertume.ibu);
});

test("la mention suit la ligne du résumé de la fiche sous 100 °C, et disparaît à 100 °C ; les tuiles n'en disent rien", () => {
  const fiche = (pe: number) => preparerFiche(exemple("oatmeal-stout"), contexteA(pe));
  assert.match(fiche(96.7).meta, / · ébullition à 96,7\u00a0°C$/);
  assert.match(fiche(90).meta, / · ébullition à 90\u00a0°C$/);
  assert.doesNotMatch(fiche(100).meta, /ébullition/);
  assert.equal(fiche(96.7).meta.split(" · ")[0], fiche(100).meta.split(" · ")[0], "le style reste en tête (comparaison des versions)");
  assert.deepEqual(fiche(96.7).tuiles.map((t) => Object.keys(t)), fiche(100).tuiles.map((t) => Object.keys(t)));
  assert.doesNotMatch(JSON.stringify(preparerEditeur(exemple("oatmeal-stout"), contexteA(96.7)).tuiles), /ébullition/, "rien dans la barre de l'éditeur");
});

test("un hopstand au-dessus du point d'ébullition se signale ; l'éditeur borne sa température", () => {
  const { r } = variante({ use: "add_to_boil", step: 3, duration: min(20) }, 98);
  const regle = (pe: number) => alertesDe(r, analyserRecette(r, contexteA(pe))).filter((a) => a.regle === "hopstand-ebullition");
  assert.deepEqual(regle(100), []);
  const [a] = regle(96.7);
  assert.equal(a?.niveau, "attente", "à vérifier (décidé le 15 décembre 2026)");
  assert.match(a!.titre, /98 °C/);
  assert.match(a!.detail, /96,7 °C/);
  assert.deepEqual(alertesDe(r, analyserRecette(r, contexteA(96.7)), { "hopstand-ebullition": { actif: false } }).filter((x) => x.regle === "hopstand-ebullition"), [], "se désactive comme les autres");
  assert.equal(regle(98).length, 0, "à la température d'ébullition : pas au-dessus");
  assert.equal(preparerEditeur(r, contexteA(100)).hopstandMax, 99);
  assert.equal(preparerEditeur(r, contexteA(96.7)).hopstandMax, 96);
  assert.equal(preparerEditeur(r, contexteA(85)).hopstandMax, 85);
});

test("ni les fichiers recette, ni le partage ne disent le point d'ébullition", () => {
  for (const n of EXEMPLES) {
    const r = exemple(n);
    const fichier = (pe: number) => JSON.stringify(finaliserEau(r, reglagesParDefaut(r), contexteA(pe)));
    assert.equal(fichier(96.7), fichier(100), `${n} : le fichier enregistré ne change pas`);
    assert.doesNotMatch(fichier(96.7), /altitude|ebullition|ébullition à|96[.,]7/i);
    const partage = (pe: number) => beerjsonDePartage(r, contexteA(pe), { licence: "cc-by", notes: false });
    assert.equal(partage(96.7), partage(100), `${n} : le BeerJSON partagé ne change pas`);
    const md = markdownDePartage(r, contexteA(96.7), { licence: "cc-by", notes: false });
    assert.doesNotMatch(md, /altitude|96[.,]7|ébullition à/i, `${n} : le Markdown ne dit pas le point d'ébullition`);
  }
  const md = (pe: number) => markdownDePartage(exemple("west-coast-ipa"), contexteA(pe), { licence: "cc-by", notes: false });
  const ibuDe = (t: string) => Number(/\| (\d+)\s+IBU/.exec(t)![1]);
  assert.ok(ibuDe(md(96.7)) < ibuDe(md(100)), "l'amertume partagée est l'amertume corrigée");
});

test("un palier par infusion écrit la vraie température de l'eau versée, et aucun champ ne garde le réglage (réponse du 8 décembre 2026)", () => {
  const r = recettesDuReleve().find(([n]) => n === "variante : paliers par infusion")![1];
  const ecrit = (pe: number) => finaliserEau(r, reglagesParDefaut(r), contexteA(pe));
  const temperatures = (x: RecetteBeerJson) => x.mash!.mash_steps.slice(1).map((p) => p.infuse_temperature?.value);
  assert.deepEqual(temperatures(ecrit(100)), [100, 90]);
  assert.deepEqual(temperatures(ecrit(96.7)), [96.7, 90], "l'eau réellement versée, avec son volume calculé pour elle");
  assert.doesNotMatch(JSON.stringify(ecrit(96.7)), /altitude|pointEbullition|boiling_point/i);
});

/** Deux paliers par infusion, à 52 puis 66 °C (ticket n° 109). */
function deuxInfusions(eauDuSecond?: number): RecetteBeerJson {
  const r = exemple("oatmeal-stout");
  r.mash!.mash_steps = [
    { name: "Protéines", type: "infusion", step_temperature: c(52), step_time: min(15), water_grain_ratio: { unit: "l/kg", value: 3 } },
    { name: "Saccharification", type: "infusion", step_temperature: c(66), step_time: min(60), ...(eauDuSecond === undefined ? {} : { infuse_temperature: c(eauDuSecond) }) },
  ];
  return r;
}

test("une recette enregistrée à 100 °C, puis réenregistrée à 96,7 °C, écrit 96,7 °C sur son palier par infusion, avec le volume de cette eau (ticket n° 109)", () => {
  const enregistrer = (r: RecetteBeerJson, pe: number) => finaliserEau(r, reglagesParDefaut(r), contexteA(pe));
  const a100 = enregistrer(deuxInfusions(), 100);
  assert.deepEqual(a100.mash!.mash_steps[1]!.infuse_temperature, c(100));
  const puis = enregistrer(a100, 96.7);
  const second = puis.mash!.mash_steps[1]!;
  assert.deepEqual(second.infuse_temperature, c(96.7), "la température écrite suit le point d'ébullition");
  const v = calculerVolumes(puis, lireMateriel(PILOTE), 96.7);
  assert.deepEqual(v.infusions.map((x) => x.temperature), [96.7]);
  assert.deepEqual(second.amount, { unit: "l", value: Math.round(v.infusions[0]!.litres * 10) / 10 }, "le volume est celui de l'eau écrite");
  assert.ok(second.amount!.value > a100.mash!.mash_steps[1]!.amount!.value, "l'eau moins chaude : il en faut plus");
  assert.deepEqual(enregistrer(puis, 96.7), puis, "réenregistrée au même point d'ébullition, elle ne bouge plus");
});

test("une température d'infusion écrite sous le point d'ébullition reste celle du brasseur ; à 100 °C, rien ne change (ticket n° 109)", () => {
  const enregistrer = (r: RecetteBeerJson, pe: number) => finaliserEau(r, reglagesParDefaut(r), contexteA(pe));
  for (const pe of [100, 96.7]) {
    assert.deepEqual(enregistrer(deuxInfusions(80), pe).mash!.mash_steps[1]!.infuse_temperature, c(80), `80 °C écrits, ébullition à ${pe} °C`);
  }
  const a100 = enregistrer(deuxInfusions(), 100);
  assert.deepEqual(enregistrer(a100, 100), a100, "réenregistrée à 100 °C : le même fichier");
  assert.deepEqual(enregistrer(deuxInfusions(100), 100), a100, "100 °C écrits par le brasseur, ébullition à 100 °C");
});

test("à 100 °C, une eau écrite plus chaude (105 °C, une recette importée) s'écrit à 100 °C ; revenue à 100 °C, une recette enregistrée à 96,7 °C les garde (décidé le 15 décembre 2026, ticket n° 109)", () => {
  const enregistrer = (r: RecetteBeerJson, pe: number) => finaliserEau(r, reglagesParDefaut(r), contexteA(pe));
  const importee = enregistrer(deuxInfusions(105), 100).mash!.mash_steps[1]!;
  assert.deepEqual(importee.infuse_temperature, c(100), "le critère « à 100 °C, rien ne change » vaut pour une recette écrite par Densitron");
  const a967 = enregistrer(deuxInfusions(), 96.7);
  const revenue = enregistrer(a967, 100).mash!.mash_steps[1]!;
  assert.deepEqual(revenue.infuse_temperature, c(96.7), "rien ne distingue une température calculée d'une température choisie");
  assert.deepEqual(revenue.amount, a967.mash!.mash_steps[1]!.amount, "le volume écrit reste celui de la température écrite");
});
