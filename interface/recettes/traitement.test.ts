// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import type { RecetteBeerJson } from "./beerjson.ts";
import { analyserRecette } from "./analyse.ts";
import { exemple, fichier, CONTEXTE_ESSAI } from "./essais.ts";
import { preparerFiche } from "./fiche.ts";
import { changerEauDepart, changerPhVise, EAUX_DE_DEPART, ecrireTraitement, indicesTraitement, lireEauDepart, lirePhVise, lireTraitement, retirerTraitement } from "./traitement.ts";

const valide = (r: RecetteBeerJson) => {
  const v = validateBeerJson(fichier(r));
  assert.ok(v.valid, v.valid ? "" : describeErrors(fichier(r), v.errors));
};
/** L'Oatmeal Stout avec son traitement automatique écrit dans le fichier. */
function stoutTraite() {
  const r = exemple("oatmeal-stout");
  const a = analyserRecette(r, CONTEXTE_ESSAI);
  const v = a.calcul.volumes!;
  return { r: ecrireTraitement(r, a.eau!.traitement, { empatage: v.eauEmpatage, rincage: v.eauRincage }, a.eau!.depart), a };
}

test("le traitement écrit dans le fichier est du BeerJSON valide : agents de l'eau, étape de rinçage, eau de départ", () => {
  const { r, a } = stoutTraite();
  valide(r);
  const agents = r.ingredients.miscellaneous_additions!.filter((d) => d.type === "water agent");
  assert.ok(agents.length >= 3, agents.map((d) => d.name).join(", "));
  const rincage = r.mash!.mash_steps.at(-1)!;
  assert.deepEqual([rincage.name, rincage.type], ["Rinçage", "sparge"]);
  assert.ok(agents.some((d) => d.timing?.step === r.mash!.mash_steps.length), "un ajout renvoie à l'étape de rinçage");
  assert.equal(r.ingredients.water_additions![0]!.name, a.eau!.depart.nom);
  // le Protafloc reste un divers ordinaire
  assert.ok(r.ingredients.miscellaneous_additions!.some((d) => d.name.startsWith("Protafloc") || d.type !== "water agent"));
});

test("le traitement se relit tel qu'il a été écrit, au gramme et au dixième de mL près", () => {
  const { r, a } = stoutTraite();
  const lu = lireTraitement(r)!;
  const t = a.eau!.traitement;
  for (const ou of ["empatage", "rincage"] as const) {
    for (const [k, g] of Object.entries(t[ou])) if ((g ?? 0) > 0) assert.ok(Math.abs((lu[ou][k as keyof typeof lu.empatage] ?? 0) - g!) < 0.051, `${ou} ${k}`);
  }
  assert.ok(Math.abs(lu.acideEmpatage - t.acideEmpatage) < 0.051);
  assert.ok(Math.abs(lu.acideRincage - t.acideRincage) < 0.051);
  // la fiche lit le traitement du fichier : mêmes lignes « À ajouter » qu'avant l'écriture
  assert.deepEqual(preparerFiche(r, CONTEXTE_ESSAI).eau!.aAjouter.map((x) => x.lignes.map((l) => l.nom)), preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI).eau!.aAjouter.map((x) => x.lignes.map((l) => l.nom)));
  // et le tableau Divers ne montre pas les sels
  assert.ok(!preparerFiche(r, CONTEXTE_ESSAI).recette.divers.some((l) => /Gypse|Acide|Sel|Chlorure/.test(l.nom)));
});

test("un traitement écrit par un autre logiciel se reconnaît à ses noms anglais ; un agent inconnu reste un divers", () => {
  const r = exemple("oatmeal-stout");
  r.ingredients.miscellaneous_additions = [
    { name: "Calcium Chloride", type: "water agent", amount: { unit: "g", value: 2 }, timing: { use: "add_to_mash" } },
    { name: "Lactic Acid", type: "water agent", amount: { unit: "ml", value: 3 }, timing: { use: "add_to_mash" } },
    { name: "Campden", type: "water agent", amount: { unit: "g", value: 1 }, timing: { use: "add_to_mash" } },
  ] as never;
  const t = lireTraitement(r)!;
  assert.deepEqual([t.empatage.chlorure, t.acide, t.acideEmpatage], [2, "lactique", 3]);
  assert.deepEqual([...indicesTraitement(r)], [0, 1]);
  assert.deepEqual(preparerFiche(r, CONTEXTE_ESSAI).recette.divers.map((l) => l.nom), ["Campden"]);
});

test("retirer le traitement rend la recette d'origine : ni agents, ni étape de rinçage ajoutée", () => {
  const { r } = stoutTraite();
  const sans = retirerTraitement(r);
  assert.equal(lireTraitement(sans), null);
  assert.deepEqual(sans.mash!.mash_steps.map((p) => p.name), exemple("oatmeal-stout").mash!.mash_steps.map((p) => p.name));
  valide(sans);
});

test("eau de départ et pH visé s'écrivent dans la recette et se relisent", () => {
  const osmo = EAUX_DE_DEPART.find((e) => e.nom === "Eau osmosée")!;
  const r = changerPhVise(5.3)(changerEauDepart(osmo.nom, osmo.ions)(exemple("oatmeal-stout")));
  valide(r);
  assert.equal(lirePhVise(r), 5.3);
  assert.deepEqual(lireEauDepart(r)!.ions, osmo.ions);
  const a = analyserRecette(r, CONTEXTE_ESSAI);
  assert.equal(a.eau!.phVise, 5.3);
  assert.equal(a.eau!.depart.nom, "Eau osmosée");
  // l'eau osmosée n'a pas d'alcalinité : il faut moins d'acide que sur l'eau calcaire
  assert.ok(a.eau!.traitement.acideEmpatage < analyserRecette(exemple("oatmeal-stout"), CONTEXTE_ESSAI).eau!.traitement.acideEmpatage, "moins d’acide sur eau osmosée");
});

test("le curseur malté ↔ amer change le rapport sulfates / chlorures visé", () => {
  const r = exemple("cascade-pale-ale");
  const amer = analyserRecette(r, { ...CONTEXTE_ESSAI, rapport: 4 }).eau!.resultat.empatageTraitee;
  const malte = analyserRecette(r, { ...CONTEXTE_ESSAI, rapport: 0.5 }).eau!.resultat.empatageTraitee;
  assert.ok(amer.so4 / amer.cl > malte.so4 / malte.cl * 2, `${amer.so4 / amer.cl} contre ${malte.so4 / malte.cl}`);
});

// ── La concentration de l'acide ───────────────────────────────────────────────────────────────────────────────────

test("l'acide s'écrit avec sa concentration, celle des réglages, et se relit avec elle", () => {
  const r = exemple("oatmeal-stout");
  const a = analyserRecette(r, { ...CONTEXTE_ESSAI, acides: { lactique: 88, phosphorique: 75 } });
  const v = a.calcul.volumes!;
  assert.equal(a.eau!.traitement.concentration, 88);
  const ecrite = ecrireTraitement(r, a.eau!.traitement, { empatage: v.eauEmpatage, rincage: v.eauRincage }, a.eau!.depart);
  valide(ecrite);
  assert.ok(ecrite.ingredients.miscellaneous_additions!.some((d) => d.name === "Acide lactique 88 %"), ecrite.ingredients.miscellaneous_additions!.map((d) => d.name).join(", "));
  assert.equal(lireTraitement(ecrite)!.concentration, 88);
  // Par défaut : 80 %, le nom d'avant.
  assert.ok(stoutTraite().r.ingredients.miscellaneous_additions!.some((d) => d.name === "Acide lactique 80 %"));
});

test("l'acide écrit dans une recette garde la concentration que son nom annonce ; sans elle, il prend celle des réglages", () => {
  const avec = (nom: string) => {
    const r = exemple("oatmeal-stout");
    r.ingredients.miscellaneous_additions = [{ name: nom, type: "water agent", amount: { unit: "ml", value: 4 }, timing: { use: "add_to_mash" } }] as never;
    return r;
  };
  const reglages = { ...CONTEXTE_ESSAI, acides: { lactique: 50, phosphorique: 75 } };
  assert.equal(lireTraitement(avec("Lactic Acid 88%"))!.concentration, 88);
  assert.equal(lireTraitement(avec("Lactic Acid"))!.concentration, undefined);
  const annoncee = analyserRecette(avec("Lactic Acid 88%"), reglages).eau!;
  const muette = analyserRecette(avec("Lactic Acid"), reglages).eau!;
  assert.equal(annoncee.auto, false, "le traitement de la recette fait foi");
  assert.deepEqual([annoncee.traitement.concentration, muette.traitement.concentration], [88, 50]);
  // Les mêmes 4 mL : à 88 %, le pH descend plus qu'à 50 %.
  assert.ok(annoncee.resultat.ph! < muette.resultat.ph!, `${annoncee.resultat.ph} et ${muette.resultat.ph}`);
  // La fiche nomme l'acide avec sa concentration.
  const lignes = (r: RecetteBeerJson) => preparerFiche(r, reglages).eau!.aAjouter.flatMap((x) => x.lignes.map((l) => l.nom));
  assert.ok(lignes(avec("Lactic Acid 88%")).includes("Acide lactique 88 %"));
  assert.ok(lignes(avec("Lactic Acid")).includes("Acide lactique 50 %"));
});
