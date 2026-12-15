// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { apercuDuMateriel } from "./apercu-materiel.ts";
import { cheminDuMateriel, ecrireMateriel, lireFichierMateriel, lireMateriel, MATERIEL_NEUF, NOTE_EAU_CHAUDE, texteDuMateriel, verifierMateriel } from "./materiel.ts";

test("matériel : un profil saisi s'écrit en BeerJSON valide (une entrée par cuve) et se relit à l'identique", () => {
  const p = { ...MATERIEL_NEUF, nom: "Salle de brassage", volumeEauChaude: 1500, pertesEauChaude: 20, volumeCuveEmpatage: 1200, pertesCuveEmpatage: 40, volumeChaudiere: 1300, evaporation: 50, pertesChaudiere: 35, volumeFermenteur: 1200, pertesFermenteur: 20 };
  assert.deepEqual(verifierMateriel(p), { valide: true });
  const m = lireFichierMateriel(texteDuMateriel(ecrireMateriel(p)));
  assert.ok(m);
  assert.deepEqual(m.equipment_items.map((e) => e.form), ["HLT", "Mash Tun", "Brew Kettle", "Fermenter"]);
  assert.deepEqual(lireMateriel(m), p);
});

test("matériel : sans cuve d'eau chaude, pas d'entrée HLT ; un volume manquant est refusé en français", () => {
  assert.deepEqual(ecrireMateriel(MATERIEL_NEUF).equipment_items.map((e) => e.form), ["Mash Tun", "Brew Kettle", "Fermenter"]);
  assert.equal((verifierMateriel({ ...MATERIEL_NEUF, nom: " " }) as { message: string }).message, "Donnez un nom au matériel.");
  assert.match((verifierMateriel({ ...MATERIEL_NEUF, volumeChaudiere: null }) as { message: string }).message, /chaudière/);
});

test("matériel : un fichier illisible ou qui n'est pas un matériel ne se lit pas ; le chemin suit le nom", () => {
  assert.equal(lireFichierMateriel("{"), null);
  assert.equal(lireFichierMateriel(JSON.stringify({ beerjson: { version: 2.06, recipes: [] } })), null);
  assert.equal(cheminDuMateriel("Salle de brassage 10 hL", []), "materiel/salle-de-brassage-10-hl.beerjson");
  assert.equal(cheminDuMateriel("Salle de brassage 10 hL", ["materiel/salle-de-brassage-10-hl.beerjson"]), "materiel/salle-de-brassage-10-hl-2.beerjson");
});

test("matériel : l'écran dit que la cuve d'eau chaude part dans le fichier, sans effet sur les calculs (ticket n° 57)", () => {
  assert.match(NOTE_EAU_CHAUDE, /logiciel de brassage/);
  assert.match(NOTE_EAU_CHAUDE, /sans effet sur les calculs de Densitron/);
  const ecran = readFileSync(new URL("../pages/Materiel.tsx", import.meta.url), "utf8");
  assert.match(ecran, /\{NOTE_EAU_CHAUDE\}/, "la phrase est affichée dans la fiche de la cuve d'eau chaude");
  // Et c'est vrai : une cuve d'eau chaude ne change pas l'aperçu des volumes.
  assert.deepEqual(apercuDuMateriel({ ...MATERIEL_NEUF, volumeEauChaude: 40, pertesEauChaude: 2 }, 100), apercuDuMateriel(MATERIEL_NEUF, 100));
});
