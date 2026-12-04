// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { indicateurDeSynchro, messageDuCoffre, questionDisparues, resumeSynchro, type EtatConnexion } from "./affichage.ts";

const t = Date.UTC(2026, 11, 3, 12);
const base: EtatConnexion = { adresse: "https://cloud.exemple.test", dansLAppli: true, pret: true, enCours: false, erreur: null, derniere: t, aEnvoyer: 0, conflits: 0, maintenant: t + 10_000 };
const ligne = (x: Partial<EtatConnexion>) => resumeSynchro({ ...base, ...x });

test("la ligne d'état dit où en est la synchronisation, comme dans le prototype", () => {
  assert.deepEqual(ligne({}), { texte: "Synchronisé avec cloud.exemple.test · à l’instant", niveau: "bon", vers: "nextcloud" });
  assert.equal(ligne({ enCours: true }).texte, "Envoi vers cloud.exemple.test…");
  assert.equal(ligne({ erreur: { code: "reseau", message: "" }, aEnvoyer: 2 }).texte, "Hors connexion · 2 recettes à envoyer · les recettes restent lisibles");
  assert.equal(ligne({ erreur: { code: "reseau", message: "" } }).texte, "Hors connexion · les recettes restent lisibles");
  assert.deepEqual(ligne({ erreur: { code: "refuse", message: "Le Nextcloud refuse ce compte ou ce mot de passe d’application." } }).niveau, "mauvais");
  assert.equal(ligne({ aEnvoyer: 1 }).texte, "1 recette à envoyer à cloud.exemple.test");
  assert.equal(ligne({ pret: false }).texte, "Connexion à refaire pour synchroniser avec cloud.exemple.test");
});

test("un conflit passe avant tout le reste, et mène à l'écran du choix", () => {
  assert.deepEqual(ligne({ conflits: 1, erreur: { code: "reseau", message: "" } }), { texte: "Une recette a changé ailleurs : choisir la version", niveau: "mauvais", vers: "conflit" });
  assert.equal(ligne({ conflits: 2 }).texte, "2 recettes ont changé ailleurs : choisir la version");
});

test("sans Nextcloud : dans l'appli, une invitation à se connecter ; dans le navigateur, rien à promettre", () => {
  assert.equal(ligne({ adresse: null }).texte, "Recettes gardées sur cet appareil · se connecter au Nextcloud");
  assert.equal(ligne({ adresse: null, dansLAppli: false }).texte, "Recettes gardées dans ce navigateur");
});

test("recettes disparues du Nextcloud en masse : la question les nomme, dit où, et que rien n'a été retiré", () => {
  assert.deepEqual(questionDisparues(["Oatmeal Stout", "Cascade Pale Ale"], "Brassage"), {
    titre: "2 recettes ne sont plus sur le Nextcloud",
    texte: "« Oatmeal Stout » et « Cascade Pale Ale » ne se trouvent plus dans le dossier Brassage. Elles ont pu y être supprimées ou déplacées, ou ce n’est pas le bon dossier. Rien n’a été retiré de cet appareil.",
  });
  const une = questionDisparues(["Oatmeal Stout"], "");
  assert.equal(une.titre, "Une recette n’est plus sur le Nextcloud");
  assert.equal(une.texte, "« Oatmeal Stout » ne se trouve plus dans la racine du Nextcloud. Elle a pu y être supprimée ou déplacée, ou ce n’est pas le bon dossier. Rien n’a été retiré de cet appareil.");
  // Au-delà de cinq, on compte les autres.
  const sept = questionDisparues(["A", "B", "C", "D", "E", "F", "G"], "Brassage");
  assert.equal(sept.titre, "7 recettes ne sont plus sur le Nextcloud");
  assert.ok(sept.texte.startsWith("« A », « B », « C », « D », « E » et 2 autres ne se trouvent plus"));
  assert.ok(questionDisparues(["A", "B", "C", "D", "E", "F"], "Brassage").texte.includes("« E » et 1 autre ne se trouvent"));
});


test("coffre : gardé, l'écran ne dit rien ; sans coffre, il le dit ; un coffre qui refuse dit sa réponse", () => {
  assert.equal(messageDuCoffre(true, null), "");
  assert.equal(messageDuCoffre(null, null), "", "on ne sait pas encore");
  assert.equal(messageDuCoffre(false, null), "Pas de coffre sur cet appareil : la connexion sera à refaire au prochain lancement.");
  assert.equal(
    messageDuCoffre(false, "No command ecrire found for plugin x.AffichagePlugin"),
    "Le coffre de cet appareil n’a pas gardé le mot de passe : la connexion sera à refaire au prochain lancement. Sa réponse : « No command ecrire found for plugin x.AffichagePlugin »",
  );
});

test("l'indicateur compact paraît pendant une synchronisation, et disparaît à la fin, réussie ou non (ticket n° 56)", () => {
  const indicateur = (x: Partial<EtatConnexion>) => indicateurDeSynchro({ ...base, ...x });
  assert.equal(indicateur({ enCours: true, derniere: null }), true);
  // Pendant la synchronisation, même avec un conflit en cours de choix : l'attente se voit.
  assert.equal(indicateur({ enCours: true, conflits: 1 }), true);
  assert.equal(indicateur({ enCours: false, derniere: t }), false, "réussie");
  assert.equal(indicateur({ enCours: false, erreur: { code: "reseau", message: "Le Nextcloud ne répond pas." } }), false, "échouée");
  assert.equal(indicateur({ enCours: true, adresse: null }), false, "sans Nextcloud, rien ne se synchronise");
});
