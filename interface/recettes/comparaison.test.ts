// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { PARTIES, comparer, type LigneComparee, type PartieComparee } from "./comparaison.ts";
import { differences } from "./comparaison.ts";
import { ajouterEtapeFermentation, ajouterHoublon, ajouterPalier, changerCarbonatation, changerEbullition, changerEtapeFermentation, changerNotes, changerPalier, changerQuantiteFermentescible, changerVolume, retirerDivers, retirerPalier } from "./edition.ts";
import { changerNom } from "./edition.ts";
import { CONTEXTE_ESSAI, exemple } from "./essais.ts";
import { changerEauDepart } from "./traitement.ts";

test("deux versions d'une recette se comparent ligne par ligne : seul ce qui diffère est montré", () => {
  const a = exemple("oatmeal-stout");
  const b = changerNom("Stout du dimanche")(exemple("oatmeal-stout"));
  b.ingredients.hop_additions![0]!.amount = { unit: "g", value: 55 };
  const d = differences(a, b);
  assert.deepEqual(d.map(([n]) => n), ["Nom", "Chiffres", "Ingrédients"]);
  assert.deepEqual(d[0], ["Nom", "Oatmeal Stout", "Stout du dimanche"]);
  assert.match(d[2]![1], /East Kent Goldings 40 g/);
  assert.match(d[2]![2], /East Kent Goldings 55 g/);
});

test("deux versions qui ne diffèrent que dans le détail le disent", () => {
  const a = exemple("oatmeal-stout");
  const b = exemple("oatmeal-stout");
  b.mash!.mash_steps[0]!.step_time = { unit: "min", value: 61 };
  assert.deepEqual(differences(a, b), [["Contenu", "identique en apparence", "détails différents (empâtage, eau, fermentation…)"]]);
});

// ── La comparaison par parties (ticket n° 4) ─────────────────────────────────────────────────────────────────────────

const stout = () => exemple("oatmeal-stout");
const partie = (parties: PartieComparee[], titre: string): LigneComparee[] => parties.find((p) => p.titre === titre)?.lignes ?? [];
const ligne = (parties: PartieComparee[], titre: string, libelle: string): LigneComparee | undefined => partie(parties, titre).find((l) => l.libelle === libelle);
/** Les lignes qui ne sont pas identiques, « Partie › libellé ». */
const ecarts = (parties: PartieComparee[]): string[] => parties.flatMap((p) => p.lignes.filter((l) => l.nature !== "identique").map((l) => `${p.titre} › ${l.libelle}`));

test("les parties viennent dans l'ordre de la fiche, et une recette comparée à elle-même n'a que des lignes identiques", () => {
  const parties = comparer(stout(), stout(), CONTEXTE_ESSAI);
  assert.deepEqual([...PARTIES], ["Recette", "Chiffres", "Malts", "Houblons", "Divers", "Levure", "Empâtage", "Fermentation", "Eau", "Notes"]);
  // L'Oatmeal Stout d'exemple n'a ni étape de fermentation ni carbonatation : la partie Fermentation, vide, n'est pas rendue.
  assert.deepEqual(parties.map((p) => p.titre), ["Recette", "Chiffres", "Malts", "Houblons", "Divers", "Levure", "Empâtage", "Eau", "Notes"]);
  assert.deepEqual(ecarts(parties), []);
  assert.deepEqual(ligne(parties, "Malts", "Flaked Oats"), { libelle: "Flaked Oats", a: "500\u00a0g · 2\u00a0EBC", b: "500\u00a0g · 2\u00a0EBC", nature: "identique" });
});

test("une ligne ajoutée : le houblon que seule la seconde recette contient", () => {
  const b = ajouterHoublon({ name: "Fuggle", alpha_acid: { unit: "%", value: 4.5 } }, 30)(stout());
  const l = ligne(comparer(stout(), b, CONTEXTE_ESSAI), "Houblons", "Fuggle")!;
  assert.equal(l.nature, "ajoutee");
  assert.equal(l.a, "");
  assert.match(l.b, /^30\u00a0g · 4,5\u00a0%/);
});

test("une ligne retirée : le divers que la seconde recette n'a plus, et la partie reste montrée", () => {
  const parties = comparer(stout(), retirerDivers(0)(stout()), CONTEXTE_ESSAI);
  assert.deepEqual(partie(parties, "Divers"), [{ libelle: "Irish Moss", a: "5\u00a0g · Ébullition, 15\u00a0min", b: "", nature: "retiree" }]);
});

test("une ligne changée : la quantité d'un malt, avec les chiffres qui en découlent", () => {
  const parties = comparer(stout(), changerQuantiteFermentescible(0, 4.5)(stout()), CONTEXTE_ESSAI);
  assert.deepEqual(ligne(parties, "Malts", "Maris Otter Pale"), { libelle: "Maris Otter Pale", a: "3,80\u00a0kg · 6\u00a0EBC", b: "4,50\u00a0kg · 6\u00a0EBC", nature: "changee" });
  assert.equal(ligne(parties, "Malts", "Flaked Oats")!.nature, "identique");
  assert.equal(ligne(parties, "Chiffres", "DI")!.nature, "changee");
  assert.equal(ligne(parties, "Chiffres", "DI")!.a, "13,2\u00a0°P");
});

test("deux ajouts du même houblon se comparent chacun au sien", () => {
  const b = stout();
  b.ingredients.hop_additions![1]!.amount = { unit: "g", value: 25 };
  const lignes = partie(comparer(stout(), b, CONTEXTE_ESSAI), "Houblons");
  assert.deepEqual(lignes.map((l) => [l.libelle, l.nature]), [["East Kent Goldings", "identique"], ["East Kent Goldings", "changee"]]);
  assert.match(lignes[1]!.a, /^20\u00a0g/);
  assert.match(lignes[1]!.b, /^25\u00a0g/);
});

test("la recette : le nom, le style et le volume", () => {
  const parties = comparer(stout(), changerVolume(25)(changerNom("Stout du dimanche")(stout())), CONTEXTE_ESSAI);
  assert.deepEqual(partie(parties, "Recette"), [
    { libelle: "Nom", a: "Oatmeal Stout", b: "Stout du dimanche", nature: "changee" },
    { libelle: "Style", a: "Oatmeal Stout (BJCP 16B)", b: "Oatmeal Stout (BJCP 16B)", nature: "identique" },
    { libelle: "Volume", a: "20,0\u00a0L", b: "25,0\u00a0L", nature: "changee" },
  ]);
});

test("les étapes d'empâtage : un palier changé, un palier retiré, un palier ajouté, et la durée d'ébullition", () => {
  const a = stout();
  const change = changerEbullition(90)(changerPalier(0, { temperature: 65, duree: 75 })(a));
  const parties = comparer(a, change, CONTEXTE_ESSAI);
  assert.deepEqual(ligne(parties, "Empâtage", "Saccharification"), { libelle: "Saccharification", a: "67\u00a0°C · 60\u00a0min", b: "65\u00a0°C · 75\u00a0min", nature: "changee" });
  assert.equal(ligne(parties, "Empâtage", "Mash-out")!.nature, "identique");
  assert.deepEqual(ligne(parties, "Empâtage", "Ébullition"), { libelle: "Ébullition", a: "60\u00a0min", b: "90\u00a0min", nature: "changee" });

  assert.deepEqual(ligne(comparer(a, retirerPalier(1)(a), CONTEXTE_ESSAI), "Empâtage", "Mash-out"), { libelle: "Mash-out", a: "76\u00a0°C · 10\u00a0min", b: "", nature: "retiree" });
  const plus = ajouterPalier()(a);
  const ajoutes = partie(comparer(a, plus, CONTEXTE_ESSAI), "Empâtage").filter((l) => l.nature === "ajoutee");
  assert.equal(ajoutes.length, 1);
  assert.equal(ajoutes[0]!.a, "");
});

test("les étapes de fermentation et la carbonatation", () => {
  const a = changerEtapeFermentation(0, { nom: "Primaire", temperature: 19, jours: 10 })(ajouterEtapeFermentation()(stout()));
  const b = changerCarbonatation(2.4)(changerEtapeFermentation(1, { nom: "Garde", temperature: 4, jours: 14 })(ajouterEtapeFermentation()(changerEtapeFermentation(0, { temperature: 21 })(a))));
  const parties = comparer(a, b, CONTEXTE_ESSAI);
  assert.deepEqual(partie(parties, "Fermentation"), [
    { libelle: "Primaire", a: "19\u00a0°C · 10\u00a0jours", b: "21\u00a0°C · 10\u00a0jours", nature: "changee" },
    { libelle: "Garde", a: "", b: "4\u00a0°C · 14\u00a0jours", nature: "ajoutee" },
    { libelle: "Carbonatation", a: "", b: "2,4 vol. de CO₂", nature: "ajoutee" },
  ]);
  assert.ok(parties.findIndex((p) => p.titre === "Fermentation") === parties.findIndex((p) => p.titre === "Empâtage") + 1);
});

test("l'eau : l'eau de départ et les sels, empâtage et rinçage séparés", () => {
  const a = stout();
  const b = changerEauDepart("Eau osmosée", { ca: 1, mg: 0, na: 2, so4: 1, cl: 1, hco3: 5 })(a);
  const parties = comparer(a, b, CONTEXTE_ESSAI);
  assert.deepEqual(ligne(parties, "Eau", "Eau de départ"), { libelle: "Eau de départ", a: "Robinet · Val-Claire (00000)", b: "Eau osmosée", nature: "changee" });
  // Avec l'eau du robinet d'essai, calcaire, il faut de l'acide ; avec l'eau osmosée, du gypse et du chlorure de calcium.
  // 0,6 g et 8,4 mL depuis le ticket n° 105 : la perte de 1 L du pilote se remplit avec l'eau d'empâtage, calcaire, et
  // le sel d'Epsom, que l'arrondi au plus proche (0,5 g) laissait sous le bas de la plage des sulfates, monte d’un cran.
  assert.deepEqual(ligne(parties, "Eau", "Sel d’Epsom, empâtage"), { libelle: "Sel d’Epsom, empâtage", a: "0,6\u00a0g", b: "", nature: "retiree" });
  assert.equal(ligne(parties, "Eau", "Sel d’Epsom, rinçage")!.a, "0,5\u00a0g");
  assert.equal(ligne(parties, "Eau", "Acide lactique 80 %, empâtage")!.a, "8,4\u00a0mL");
  assert.ok(partie(parties, "Eau").some((l) => l.nature === "ajoutee" && /empâtage$/.test(l.libelle)));
});

test("l'eau sans matériel : rien ne se calcule, les sels écrits dans les recettes se comparent quand même", () => {
  const a = stout();
  a.ingredients.miscellaneous_additions!.push({ name: "Gypse", type: "water agent", amount: { unit: "g", value: 3 }, timing: { use: "add_to_mash" } });
  const b = structuredClone(a);
  b.ingredients.miscellaneous_additions![1]!.amount = { unit: "g", value: 4.5 };
  const parties = comparer(a, b);
  assert.deepEqual(partie(parties, "Eau"), [{ libelle: "Gypse, empâtage", a: "3\u00a0g", b: "4,5\u00a0g", nature: "changee" }]);
  // Le gypse est un sel de l'eau : il ne se répète pas dans les divers.
  assert.deepEqual(partie(parties, "Divers").map((l) => l.libelle), ["Irish Moss"]);
});

test("le goût visé : chaque recette vient avec le sien, gardé à côté de son fichier", () => {
  const a = stout();
  const parties = comparer(a, a, CONTEXTE_ESSAI, { ...CONTEXTE_ESSAI, rapport: 2 });
  assert.deepEqual(ligne(parties, "Eau", "Goût visé"), { libelle: "Goût visé", a: "Équilibré · sulfates / chlorures 1,0", b: "Amer · sulfates / chlorures 2,0", nature: "changee" });
  // Le goût change les sels proposés : la même recette n'a plus la même eau.
  assert.ok(partie(parties, "Eau").some((l) => l.libelle !== "Goût visé" && l.nature !== "identique"));
  assert.deepEqual(ecarts(parties).filter((e) => !e.startsWith("Eau › ")), []);
  // Sans contexte pour la seconde, elle prend celui de la première.
  assert.equal(ligne(comparer(a, a, { ...CONTEXTE_ESSAI, rapport: 2 }), "Eau", "Goût visé")!.nature, "identique");
});

test("les notes : changées, ajoutées, retirées ; sans notes des deux côtés, pas de partie", () => {
  const a = stout(), sans = changerNotes("")(stout());
  assert.deepEqual(partie(comparer(a, changerNotes("Plus de corps.")(a), CONTEXTE_ESSAI), "Notes"), [{ libelle: "Notes", a: a.notes, b: "Plus de corps.", nature: "changee" }]);
  assert.equal(ligne(comparer(sans, a, CONTEXTE_ESSAI), "Notes", "Notes")!.nature, "ajoutee");
  assert.equal(ligne(comparer(a, sans, CONTEXTE_ESSAI), "Notes", "Notes")!.nature, "retiree");
  assert.equal(comparer(sans, sans, CONTEXTE_ESSAI).some((p) => p.titre === "Notes"), false);
});
