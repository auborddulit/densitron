// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { changerNotes, changerQuantiteFermentescible, retirerDivers } from "./edition.ts";
import { CONTEXTE_ESSAI, exemple } from "./essais.ts";
import type { Statut } from "./fichiers.ts";
import { FILTRE_A_L_OUVERTURE, autresChoix, peutComparer, preparerTableau, versionsDeLaFamille, versionsParDefaut, type TableauVersions } from "./versions.ts";

const stout = () => exemple("oatmeal-stout");
const f = (fichier: string, statut: Statut) => ({ fichier, statut });
const FAMILLE = [
  f("stout.beerjson", "archivee"),
  f("stout-v2.beerjson", "production"),
  f("stout-v3.beerjson", "test"),
  f("ipa.beerjson", "brouillon"),
  f("stout (conflit téléphone 2026-12-03).beerjson", "test"),
];
const tableau = (b = stout(), seulement = true): TableauVersions =>
  preparerTableau({ recette: stout(), version: 3, contexte: CONTEXTE_ESSAI }, { recette: b, version: 2, contexte: CONTEXTE_ESSAI }, seulement);
const lignes = (t: TableauVersions, partie: string) => t.parties.find((p) => p.titre === partie)?.lignes ?? [];

test("les versions d'une recette : celles de sa famille, la plus récente d'abord, avec leur statut", () => {
  assert.deepEqual(versionsDeLaFamille("stout-v2.beerjson", FAMILLE), [
    { fichier: "stout-v3.beerjson", version: 3, libelle: "Version 3 · En test" },
    { fichier: "stout-v2.beerjson", version: 2, libelle: "Version 2 · En production" },
    { fichier: "stout.beerjson", version: 1, libelle: "Version 1 · Archivée" },
  ]);
});

test("une recette qui n'a qu'une version ne propose pas « Comparer avec une autre version »", () => {
  assert.equal(peutComparer("ipa.beerjson", FAMILLE), false);
  assert.equal(peutComparer("stout.beerjson", FAMILLE), true);
  // Une copie de conflit n'est pas une version : elle se règle par l'écran « Deux versions ».
  assert.equal(peutComparer("stout (conflit téléphone 2026-12-03).beerjson", FAMILLE), false);
  assert.equal(versionsParDefaut("ipa.beerjson", FAMILLE), null);
});

test("par défaut, la version ouverte et celle d'avant", () => {
  assert.deepEqual(versionsParDefaut("stout-v3.beerjson", FAMILLE), { a: "stout-v3.beerjson", b: "stout-v2.beerjson" });
  assert.deepEqual(versionsParDefaut("stout-v2.beerjson", FAMILLE), { a: "stout-v2.beerjson", b: "stout.beerjson" });
  // Une version manquante au milieu (v2 supprimée) : celle d'avant est la plus proche en dessous.
  assert.deepEqual(versionsParDefaut("stout-v3.beerjson", FAMILLE.filter((x) => x.fichier !== "stout-v2.beerjson")), { a: "stout-v3.beerjson", b: "stout.beerjson" });
});

test("la version 1, qui n'a rien avant elle, se compare à la version en production, à défaut à la plus récente (ticket n° 43)", () => {
  const famille = [f("stout.beerjson", "archivee"), f("stout-v2.beerjson", "production"), f("stout-v3.beerjson", "test"), f("stout-v4.beerjson", "brouillon")];
  assert.deepEqual(versionsParDefaut("stout.beerjson", famille), { a: "stout.beerjson", b: "stout-v2.beerjson" });
  // Sans version en production : la plus récente.
  const sansProduction = famille.map((x) => (x.statut === "production" ? { ...x, statut: "archivee" as const } : x));
  assert.deepEqual(versionsParDefaut("stout.beerjson", sansProduction), { a: "stout.beerjson", b: "stout-v4.beerjson" });
  // La version 1 elle-même en production : la plus récente aussi.
  const v1EnProduction = [f("stout.beerjson", "production"), f("stout-v2.beerjson", "archivee"), f("stout-v3.beerjson", "test")];
  assert.deepEqual(versionsParDefaut("stout.beerjson", v1EnProduction), { a: "stout.beerjson", b: "stout-v3.beerjson" });
});

test("chaque sélecteur propose les versions de la famille, sauf celle que montre l'autre colonne", () => {
  const versions = versionsDeLaFamille("stout-v3.beerjson", FAMILLE);
  assert.deepEqual(autresChoix(versions, "stout-v2.beerjson").map((v) => v.fichier), ["stout-v3.beerjson", "stout.beerjson"]);
});

test("le filtre « Seulement ce qui diffère » est activé à l'ouverture", () => {
  assert.equal(FILTRE_A_L_OUVERTURE, true);
});

test("le tableau : une colonne par version, une ligne par élément, partie par partie dans l'ordre de la fiche", () => {
  const t = tableau(changerQuantiteFermentescible(0, 4.5)(stout()), false);
  assert.deepEqual(t.colonnes, ["Version 3", "Version 2"]);
  assert.deepEqual(t.parties.map((p) => p.titre).slice(0, 3), ["Recette", "Chiffres", "Malts"]);
  assert.deepEqual(lignes(t, "Malts")[0], { libelle: "Maris Otter Pale", a: "3,80\u00a0kg · 6\u00a0EBC", b: "4,50\u00a0kg · 6\u00a0EBC", differe: true });
  // Sans le filtre, ce qui ne change pas est là aussi, sans surlignage.
  const nom = lignes(t, "Recette").find((l) => l.libelle === "Nom")!;
  assert.equal(nom.differe, false);
  assert.equal(nom.a, nom.b);
});

test("une ligne présente d'un seul côté diffère, et la case vide se lit « — »", () => {
  const t = tableau(retirerDivers(0)(stout()));
  const [retiree] = lignes(t, "Divers");
  assert.equal(retiree!.differe, true);
  assert.notEqual(retiree!.a, "—");
  assert.equal(retiree!.b, "—");
});

test("avec le filtre, seules les lignes qui diffèrent restent, et une partie sans différence disparaît", () => {
  const t = tableau(changerQuantiteFermentescible(0, 4.5)(stout()));
  assert.ok(t.parties.every((p) => p.lignes.length > 0 && p.lignes.every((l) => l.differe)));
  assert.equal(t.parties.some((p) => p.titre === "Recette"), false);
  assert.deepEqual(lignes(t, "Malts").map((l) => l.libelle), ["Maris Otter Pale"]);
  // Le filtre ne change pas le compte des différences.
  assert.equal(t.resume, tableau(changerQuantiteFermentescible(0, 4.5)(stout()), false).resume);
});

test("le résumé compte les lignes qui diffèrent, au singulier comme au pluriel", () => {
  const t = tableau(changerNotes("Plus de corps.")(stout()));
  assert.equal(t.resume, "1 ligne diffère");
  assert.deepEqual(t.parties.map((p) => p.titre), ["Notes"]);
  assert.match(tableau(changerQuantiteFermentescible(0, 4.5)(stout())).resume, /^\d+ lignes diffèrent$/);
});

test("deux versions identiques : le tableau filtré est vide et le dit ; sans le filtre, tout se montre", () => {
  const t = tableau(stout());
  assert.equal(t.resume, "Aucune différence");
  assert.deepEqual(t.parties, []);
  assert.equal(t.vide, "Les versions 3 et 2 sont identiques.");
  const tout = tableau(stout(), false);
  assert.ok(tout.parties.length > 0);
  assert.equal(tout.vide, null);
});
