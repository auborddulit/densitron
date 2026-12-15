// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { apercuDuMateriel } from "./apercu-materiel.ts";
import { MATERIEL_NEUF } from "./materiel.ts";

test("matériel : l'aperçu en direct dit ce que donne une recette type au volume du fermenteur, et suit la saisie", () => {
  const a = apercuDuMateriel({ ...MATERIEL_NEUF, volumeFermenteur: 20 }, 100)!;
  assert.match(a.titre, /^Pour 20,0 L en fermenteur, avec 4,40 kg de malt pâle/);
  assert.equal(a.lignes.length, 5);
  assert.match(a.lignes[0]!, /d’eau d’empâtage/);
  // Plus de pertes à la chaudière : plus d’eau avant ébullition.
  const avant = (x: typeof a) => Number(x.lignes[3]!.split(" ")[0]!.replace(",", "."));
  const pertes = apercuDuMateriel({ ...MATERIEL_NEUF, volumeFermenteur: 20, pertesChaudiere: (MATERIEL_NEUF.pertesChaudiere ?? 0) + 3 }, 100)!;
  assert.ok(avant(pertes) > avant(a), `${pertes.lignes[3]} contre ${a.lignes[3]}`);
  // Sans fermenteur, pas d'aperçu ; une cuve trop petite se dit.
  assert.equal(apercuDuMateriel({ ...MATERIEL_NEUF, volumeFermenteur: null }, 100), null);
  assert.match(apercuDuMateriel({ ...MATERIEL_NEUF, volumeFermenteur: 20, volumeCuveEmpatage: 5 }, 100)!.alertes[0] ?? "", /^La cuve d’empâtage-filtration déborde/);
});

test("matériel : l'aperçu ne lit que des volumes, ses lignes sont celles d'avant le ticket n° 38", () => {
  // Relevé sur main avant le ticket n° 38 (la densité d'avant ébullition ne compte plus que la maische). Depuis le
  // ticket n° 105, la perte de 1 L du matériel neuf passe du rinçage à l'empâtage : 13,2 + 1 et 17,3 − 1.
  assert.deepEqual(apercuDuMateriel({ ...MATERIEL_NEUF, volumeFermenteur: 20 }, 100), {
    titre: "Pour 20,0\u00a0L en fermenteur, avec 4,40\u00a0kg de malt pâle (une bière vers 12\u00a0°P) :",
    lignes: ["14,2\u00a0L d’eau d’empâtage, 3,0\u00a0L/kg", "16,3\u00a0L d’eau de rinçage", "4,4\u00a0L absorbés par le grain", "25,1\u00a0L avant ébullition", "3,0\u00a0L évaporés pendant l’ébullition"],
    alertes: [],
  });
});

test("matériel : l'aperçu reçoit le point d'ébullition des réglages ; sa recette type n'a qu'un palier, ses lignes n'en dépendent pas (ticket n° 109)", () => {
  const m = { ...MATERIEL_NEUF, volumeFermenteur: 20 };
  assert.deepEqual(apercuDuMateriel(m, 96.7), apercuDuMateriel(m, 100));
});
