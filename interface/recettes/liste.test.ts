// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { exemple, stoutTropFonce } from "./essais.ts";
import { filtrerEtTrier } from "./fiche.ts";
import { badgesCarte, filtrerParStatut, FILTRES, marqueVersion, signeDuBadge, TRIS } from "./liste.ts";
import { recetteVide } from "./edition.ts";

const liste = [
  { fichier: "a-0001.beerjson", statut: "brouillon" as const },
  { fichier: "b-0002.beerjson", statut: "test" as const },
  { fichier: "c-0003.beerjson", statut: "production" as const },
  { fichier: "d-0004.beerjson", statut: "archivee" as const },
];

test("« Afficher » garde par défaut les brouillons, essais et production ; les archives se montrent à part ou avec « Toutes »", () => {
  assert.equal(FILTRES[0][0], "actives");
  const garde = (f: (typeof FILTRES)[number][0]) => filtrerParStatut(liste, f).map((x) => x.fichier[0]).join("");
  assert.equal(garde("actives"), "abc");
  assert.equal(garde("brouillon"), "a");
  assert.equal(garde("test"), "b");
  assert.equal(garde("production"), "c");
  assert.equal(garde("archivee"), "d");
  assert.equal(garde("toutes"), "abcd");
});

test("une carte porte son statut, le plus grave de ses points d'attention et « Hors style »", () => {
  const stout = badgesCarte({ fichier: "oatmeal-stout-91bc-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") });
  assert.deepEqual(stout[0], { niveau: "attente", texte: "En test" });
  assert.ok(!stout.some((b) => b.texte === "Hors style"), "68 EBC : dans le style");
  const fonce = badgesCarte({ fichier: "oatmeal-stout-91bc-v3.beerjson", statut: "test", recette: stoutTropFonce() });
  assert.ok(fonce.some((b) => b.texte === "Hors style"), "82 EBC : au-dessus du style");
  const vide = badgesCarte({ fichier: "x-0001.beerjson", statut: "production", recette: recetteVide() });
  assert.deepEqual(vide[0], { niveau: "bon", texte: "En production" });
  assert.match(vide[1]?.texte ?? "", /^\d+ à corriger$/, "une recette sans grain a des points à corriger");
  assert.equal(vide.filter((b) => /à (corriger|vérifier)/.test(b.texte)).length, 1, "un seul badge de points d'attention");
});

test("la version se lit à côté du nom à partir de la deuxième", () => {
  assert.equal(marqueVersion("stout-91bc.beerjson"), "");
  assert.equal(marqueVersion("stout-91bc-v2.beerjson"), "v2");
});

test("liste : les points d'attention et « Hors style » deviennent un petit signe avec leur nombre ; le texte reste pour le lecteur d'écran", () => {
  assert.deepEqual(signeDuBadge({ niveau: "mauvais", texte: "2 à corriger" }), { symbole: "⚠", nombre: "2", niveau: "mauvais", texte: "2 à corriger" });
  assert.deepEqual(signeDuBadge({ niveau: "attente", texte: "1 à vérifier" }), { symbole: "⚠", nombre: "1", niveau: "attente", texte: "1 à vérifier" });
  assert.deepEqual(signeDuBadge({ niveau: "info", texte: "Hors style" }), { symbole: "≠", nombre: "", niveau: "info", texte: "Hors style" });
  const stout = badgesCarte({ fichier: "oatmeal-stout-91bc-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") });
  assert.ok(stout.slice(1).map(signeDuBadge).every((s) => s.symbole === "⚠" || s.symbole === "≠"));
});

test("la liste s'ouvre sur « Récentes », le premier bouton ; « Nom » et « Style » restent", () => {
  assert.deepEqual(TRIS, [["recentes", "Récentes"], ["nom", "Nom"], ["style", "Style"]]);
});

test("« Récentes » : les dernières modifiées d'abord ; à date égale, par nom ; sans date connue, après les autres, par nom", () => {
  const r = (nom: string) => ({ fichier: `${nom}.beerjson`, recette: recetteVide(nom) });
  const dates: Record<string, number | null> = { "Blonde.beerjson": 2000, "Ambrée.beerjson": 3000, "Triple.beerjson": 2000, "Zeste.beerjson": null, "Épeautre.beerjson": null };
  const liste = [r("Zeste"), r("Triple"), r("Blonde"), r("Sans suivi"), r("Épeautre"), r("Ambrée")];
  const noms = (l: typeof liste) => l.map((x) => x.recette.name);
  assert.deepEqual(noms(filtrerEtTrier(liste, "", "recentes", (x) => dates[x.fichier] ?? null)), ["Ambrée", "Blonde", "Triple", "Épeautre", "Sans suivi", "Zeste"]);
  assert.deepEqual(noms(filtrerEtTrier(liste, "", "recentes")), ["Ambrée", "Blonde", "Épeautre", "Sans suivi", "Triple", "Zeste"], "sans aucune date : par nom");
  assert.deepEqual(noms(filtrerEtTrier(liste, "e", "recentes", (x) => dates[x.fichier] ?? null)), ["Ambrée", "Blonde", "Triple", "Épeautre", "Zeste"], "la recherche garde l'ordre");
  assert.deepEqual(noms(filtrerEtTrier(liste, "", "nom", (x) => dates[x.fichier] ?? null)), ["Ambrée", "Blonde", "Épeautre", "Sans suivi", "Triple", "Zeste"], "« Nom » ne regarde pas les dates");
});
