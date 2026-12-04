// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { FERMENTESCIBLES, HOUBLONS } from "./catalogue.ts";
import { ajouterFermentescible, ajouterHoublon, recetteVide } from "./edition.ts";
import { choixMoments, decrireEntree, effetAjout, momentChoisi, preparerEditeur } from "./editeur.ts";
import { exemple, stoutTropFonce, CONTEXTE_ESSAI } from "./essais.ts";
import { contexteEau, passerALaMain, reglagesParDefaut } from "./reglages-eau.ts";

test("l'éditeur de l'Oatmeal Stout : chiffres, général, lignes et levure", () => {
  const ed = preparerEditeur(exemple("oatmeal-stout"), CONTEXTE_ESSAI);
  assert.deepEqual(ed.tuiles.map((t) => t.titre), ["DI\u00a0°P", "DF\u00a0°P", "Alcool\u00a0%", "IBU", "EBC"]);
  // les cinq chiffres de l'Oatmeal Stout sont dans son style ; les valeurs sont des nombres seuls, pour tenir sur un téléphone
  assert.deepEqual(ed.tuiles.map((t) => [t.valeur.match(/^-?\d+(,\d)?$/) !== null, t.hors]), [[true, false], [true, false], [true, false], [true, false], [true, false]]);
  assert.equal(ed.tuiles[4]!.valeur, "68");
  // avec plus d'orge torréfiée (82 EBC), la couleur passe au-dessus du style, et elle seule
  assert.deepEqual(preparerEditeur(stoutTropFonce(), CONTEXTE_ESSAI).tuiles.map((t) => t.hors), [false, false, false, false, true]);
  assert.deepEqual(ed.general, { nom: "Oatmeal Stout", style: "16B", volume: 20, rendement: 70, ebullition: 60, materiel: "Pilote 25 L, choisi d’après le volume" });
  assert.equal(ed.fermentescibles.length, 5);
  assert.deepEqual(ed.fermentescibles[0], { nom: "Maris Otter Pale", detail: "6 EBC · 75 %", quantite: 3.8, unite: "kg", moment: { etape: "empatage" }, choix: ["empatage"] });
  // le crystal et les torréfiés peuvent s'infuser
  assert.deepEqual(ed.fermentescibles[2]!.choix, ["empatage", "infusion"]);
  assert.match(ed.houblons[0]!.ibu, /^\d+ IBU$/);
  assert.equal(ed.levure?.nom, "SafAle S-04 · Fermentis");
  assert.match(ed.levure!.detail, /15 à 20 °C/);
  // plus rien à signaler sur l'exemple ; le stout trop foncé garde son signalement « Hors style »
  assert.deepEqual(ed.resume, []);
  assert.deepEqual(preparerEditeur(stoutTropFonce(), CONTEXTE_ESSAI).resume.filter((x) => x.niveau === "info"), [{ niveau: "info", texte: "1 signalement" }]);
});

test("changer de moment garde ce qui vaut encore, et prend des valeurs habituelles sinon", () => {
  const eb = { etape: "ebullition" as const, minutesAvantFin: 15 };
  assert.equal(momentChoisi("ebullition", eb, "houblon"), eb);
  assert.deepEqual(momentChoisi("hopstand", eb, "houblon"), { etape: "hopstand", minutes: 20, temperature: 80 });
  assert.deepEqual(momentChoisi("fermentation", eb, "houblon"), { etape: "fermentation", jours: 4 });
  assert.deepEqual(momentChoisi("fermentation", eb, "fermentescible"), { etape: "fermentation", declencheur: { type: "jour", jour: 3 } });
  assert.deepEqual(choixMoments("fermentescible", { name: "Sucre blanc", type: "sugar", amount: { unit: "kg", value: 1 } } as never), ["ebullition", "fermentation", "conditionnement"]);
});

test("avant d'ajouter, l'éditeur dit ce que l'ajout change et les alertes qu'il ferait apparaître", () => {
  const r = exemple("oatmeal-stout");
  const effet = effetAjout(r, ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Crystal 60L")!, 1));
  assert.ok(effet.changements.some((c) => c.startsWith("DI ")), effet.changements.join(" | "));
  assert.ok(effet.changements.some((c) => c.startsWith("couleur ")));
  // 1 kg de crystal : trop de crystal au total, et au-dessus de son propre taux conseillé (15 %) ; la couleur, déjà hors style, n'est pas nouvelle
  assert.ok(["crystal", "malt-max"].every((x) => effet.nouvelles.some((a) => a.regle === x)));
  assert.ok(!effet.nouvelles.some((a) => a.sujet === "Couleur"));
  const rien = effetAjout(recetteVide(), ajouterHoublon(HOUBLONS[0]!, 0.0001));
  assert.deepEqual(rien.changements, []);
});

test("le catalogue se décrit en une ligne", () => {
  assert.equal(decrireEntree({ quoi: "fermentescible", entree: FERMENTESCIBLES.find((f) => f.name === "Malt de blé")! }), "4 EBC · rendement 83 % · 70 % au plus");
  assert.equal(decrireEntree({ quoi: "houblon", entree: HOUBLONS.find((h) => h.name === "Saaz")! }), "3,5 % d’acides alpha · Tchéquie");
});

test("l'éditeur prépare l'empâtage et l'eau à modifier ; les sels écrits ne s'affichent pas parmi les divers", () => {
  const r = exemple("oatmeal-stout");
  const ed = preparerEditeur(r, CONTEXTE_ESSAI);
  assert.deepEqual(ed.empatage!.paliers.map((p) => [p.nom, p.type, p.temperature, p.duree]), [["Saccharification", "infusion", 67, 60], ["Mash-out", "temperature", 76, 10]]);
  assert.match(ed.empatage!.paliers[0]!.consigne, /^Empâter avec /);
  assert.equal(ed.eau!.auto, true);
  assert.equal(ed.eau!.depart.choix, "Robinet · Val-Claire (00000)");
  assert.deepEqual(ed.eau!.manuel.map((m) => m.ou), ["empatage", "rincage"]);
  assert.ok(ed.eau!.manuel[0]!.sels.some((s) => s.sel === "gypse"));
  // à la main : le traitement est écrit dans la recette, mais l'onglet Recette ne le montre pas en divers
  const main = passerALaMain(reglagesParDefaut(r), CONTEXTE_ESSAI)(r);
  const ed2 = preparerEditeur(main, contexteEau({ auto: false, rapport: null }, CONTEXTE_ESSAI));
  assert.equal(ed2.eau!.auto, false);
  assert.deepEqual(ed2.divers.map((d) => d.nom), ed.divers.map((d) => d.nom));
  assert.ok(ed2.eau!.manuel[0]!.acide > 0);
});
