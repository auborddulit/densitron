// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { LISTE, lireAdresse, maniereDAller, pasDeSortieDeLEdition, quitteLEdition } from "./navigation.ts";

test("une adresse inconnue ramène à la liste ; un onglet inconnu, à l'onglet Recette", () => {
  assert.deepEqual(lireAdresse(null), LISTE);
  assert.deepEqual(lireAdresse({ ecran: "nimporte" }), LISTE);
  assert.deepEqual(lireAdresse({ ecran: "recette", fichier: "a.beerjson", onglet: "cave" }), { ecran: "recette", fichier: "a.beerjson", onglet: "recette" });
  assert.deepEqual(lireAdresse({ ecran: "recette", fichier: "a.beerjson", onglet: "eau" }), { ecran: "recette", fichier: "a.beerjson", onglet: "eau" });
});

test("ouvrir une recette ajoute une entrée d'historique ; changer d'onglet la remplace", () => {
  const eau = { ecran: "recette" as const, fichier: "a.beerjson", onglet: "eau" as const };
  assert.equal(maniereDAller(LISTE, eau), "ajouter");
  assert.equal(maniereDAller(eau, { ...eau, onglet: "notes" }), "remplacer");
  assert.equal(maniereDAller(eau, { ...eau, fichier: "b.beerjson" }), "ajouter");
  assert.equal(maniereDAller(eau, LISTE), "ajouter");
});

test("l'éditeur et le choix d'un ingrédient sont des écrans : y aller ajoute une entrée, changer d'onglet dans l'éditeur la remplace", () => {
  const fiche = { ecran: "recette" as const, fichier: "a.beerjson", onglet: "recette" as const };
  const editeur = { ecran: "editer" as const, fichier: "a.beerjson", onglet: "recette" as const };
  const ajout = { ecran: "ajouter" as const, fichier: "a.beerjson", onglet: "recette" as const, quoi: "houblon" as const };
  assert.equal(maniereDAller(fiche, editeur), "ajouter");
  assert.equal(maniereDAller(editeur, { ...editeur, onglet: "fermentation" }), "remplacer");
  assert.equal(maniereDAller(editeur, ajout), "ajouter");
  assert.deepEqual(lireAdresse(ajout), ajout);
  assert.deepEqual(lireAdresse({ ...ajout, quoi: "cave" }), LISTE);
  assert.deepEqual(lireAdresse(editeur), editeur);
});

test("quitter l'éditeur se reconnaît, pour demander avant de perdre des modifications", () => {
  const editeur = { ecran: "editer" as const, fichier: "a.beerjson", onglet: "recette" as const };
  const ajout = { ecran: "ajouter" as const, fichier: "a.beerjson", onglet: "recette" as const, quoi: "levure" as const };
  assert.equal(quitteLEdition(editeur, { ecran: "recette", fichier: "a.beerjson", onglet: "recette" }), true);
  assert.equal(quitteLEdition(editeur, LISTE), true);
  assert.equal(quitteLEdition(editeur, ajout), false);
  assert.equal(quitteLEdition(ajout, editeur), false);
  assert.equal(quitteLEdition(LISTE, editeur), false);
});

test("ouvrir une autre recette depuis la liste, pendant l'édition, ramène d'abord avant l'éditeur, pour que le retour ne le rouvre pas", () => {
  const fiche = { ecran: "recette" as const, fichier: "a.beerjson", onglet: "eau" as const };
  const editeur = { ecran: "editer" as const, fichier: "a.beerjson", onglet: "eau" as const };
  const ajout = { ecran: "ajouter" as const, fichier: "a.beerjson", onglet: "eau" as const, quoi: "levure" as const };
  assert.equal(pasDeSortieDeLEdition(editeur), 1);
  assert.equal(pasDeSortieDeLEdition(ajout), 2);
  assert.equal(pasDeSortieDeLEdition(fiche), 0);
  assert.equal(pasDeSortieDeLEdition(LISTE), 0);
});

test("l'écran du Nextcloud et celui d'un conflit sont des adresses comme les autres : y aller ajoute une entrée", () => {
  const conflit = { ecran: "conflit" as const, fichier: "a.beerjson" };
  assert.deepEqual(lireAdresse({ ecran: "nextcloud" }), { ecran: "nextcloud" });
  assert.deepEqual(lireAdresse(conflit), conflit);
  assert.deepEqual(lireAdresse({ ecran: "conflit" }), LISTE);
  assert.equal(maniereDAller(LISTE, { ecran: "nextcloud" }), "ajouter");
  assert.equal(maniereDAller({ ecran: "recette", fichier: "a.beerjson", onglet: "recette" }, conflit), "ajouter");
});

test("les réglages, les alertes et un matériel ont leur adresse ; un chemin de matériel bizarre ouvre un nouveau matériel", () => {
  assert.deepEqual(lireAdresse({ ecran: "reglages" }), { ecran: "reglages" });
  assert.deepEqual(lireAdresse({ ecran: "alertes" }), { ecran: "alertes" });
  assert.deepEqual(lireAdresse({ ecran: "materiel", chemin: "materiel/salle.beerjson" }), { ecran: "materiel", chemin: "materiel/salle.beerjson" });
  assert.deepEqual(lireAdresse({ ecran: "materiel", chemin: "../recettes/x.beerjson" }), { ecran: "materiel", chemin: null });
  assert.equal(maniereDAller({ ecran: "reglages" }, { ecran: "alertes" }), "ajouter");
});

test("« À propos » a son adresse : on y entre par les réglages, et le retour y ramène", () => {
  assert.deepEqual(lireAdresse({ ecran: "a-propos" }), { ecran: "a-propos" });
  assert.equal(maniereDAller({ ecran: "reglages" }, { ecran: "a-propos" }), "ajouter");
});

test("comparer les versions d'une recette est un écran : y aller ajoute une entrée, que le retour quitte", () => {
  const fiche = { ecran: "recette" as const, fichier: "stout-v3.beerjson", onglet: "recette" as const };
  const comparer = { ecran: "comparer" as const, fichier: "stout-v3.beerjson" };
  assert.equal(maniereDAller(fiche, comparer), "ajouter");
  assert.deepEqual(lireAdresse(comparer), comparer);
  assert.deepEqual(lireAdresse({ ecran: "comparer" }), LISTE);
});
