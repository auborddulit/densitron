// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { accorder } from "./connexion-commune.ts";

const ici = { adresse: "https://cloud.exemple.test", utilisateur: "alix", dossier: "Brassage" };

test("onglet et fenêtre : un changement de dossier fait d'un côté est repris de l'autre", () => {
  assert.deepEqual(accorder(ici, { connue: true, connexion: { ...ici, dossier: "Cave" } }), { quoi: "adopter", connexion: { ...ici, dossier: "Cave" } });
  assert.deepEqual(accorder(ici, { connue: true, connexion: ici }), { quoi: "rien" });
  // Une page sans connexion (fenêtre ouverte après l'onglet) prend celle de l'appli.
  assert.deepEqual(accorder(null, { connue: true, connexion: ici }), { quoi: "adopter", connexion: ici });
});

test("onglet et fenêtre : la première fois, la page donne sa connexion à l'appli ; sans appli de bureau, rien", () => {
  assert.deepEqual(accorder(ici, { connue: false, connexion: null }), { quoi: "ecrire", connexion: ici });
  assert.deepEqual(accorder(null, { connue: false, connexion: null }), { quoi: "rien" });
  assert.deepEqual(accorder(ici, null), { quoi: "rien" }, "téléphone ou navigateur seul");
});

test("onglet et fenêtre : une déconnexion ailleurs n'efface rien ici ; un autre compte ne s'adopte pas en silence", () => {
  assert.deepEqual(accorder(ici, { connue: true, connexion: null }), { quoi: "rien" });
  const autre = { ...ici, utilisateur: "camille" };
  assert.deepEqual(accorder(ici, { connue: true, connexion: autre }), { quoi: "autre-compte", connexion: autre });
});
