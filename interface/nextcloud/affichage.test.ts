// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { exemple } from "../recettes/essais.ts";
import { changerReglage, lireReglagesDuTexte, REGLAGES_PAR_DEFAUT, texteDesReglages } from "../recettes/reglages.ts";
import { ceQuiAttend, datesDuConflit, indicateurDeSynchro, NEXTCLOUD_HORS_APPLI, messageDuCoffre, questionDisparues, questionMaterielsDisparus, resumeSynchro, texteAEnvoyer, type EtatConnexion } from "./affichage.ts";
import { CHEMIN_REGLAGES, ecrireDocument, ETAT_DOCUMENTS_VIDE, supprimerDocument, synchroniserDocuments, type EtatDocuments } from "./documents.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";
import { supprimerDansLEtat, synchroniser, type EtatSynchro } from "./synchro.ts";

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

test("dans un navigateur sans l'appli de bureau, l'écran dit que le Nextcloud n'est pas joignable, et où il l'est (ticket n° 53)", () => {
  assert.match(NEXTCLOUD_HORS_APPLI, /navigateur ouvert sans l’appli de bureau, le Nextcloud n’est pas joignable/);
  assert.match(NEXTCLOUD_HORS_APPLI, /l’onglet que l’appli de bureau ouvre/);
  assert.doesNotMatch(NEXTCLOUD_HORS_APPLI, /viendra/);
  // l'écran affiche ce texte, et plus l'ancien
  const ecran = readFileSync(new URL("../pages/Nextcloud.tsx", import.meta.url), "utf8");
  assert.match(ecran, /\{NEXTCLOUD_HORS_APPLI\}/);
  assert.doesNotMatch(ecran, /viendra avec le/);
});

// ── Ticket n° 49 : « À envoyer » compte tout ce qui attend ────────────────────────────────────────────────────────
const O = { dossier: "Brassage", appareil: "téléphone", aujourdhui: "2026-12-04" };
/** Un appareil synchronisé avec un faux Nextcloud : deux recettes, un matériel, les réglages ; plus rien n'attend. */
const appareilSynchronise = async () => {
  const nc = new FauxNextcloud();
  const recettes = { etat: { fichiers: [
    { fichier: "oatmeal-stout-91bc-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") },
    { fichier: "west-coast-ipa-4f20-v3.beerjson", statut: "production", recette: exemple("west-coast-ipa") },
  ], suivis: {}, conflits: [] } as EtatSynchro };
  const docs = { e: ecrireDocument(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", "{}"), CHEMIN_REGLAGES, texteDesReglages(REGLAGES_PAR_DEFAUT)) };
  const synchroniserTout = async () => {
    await synchroniser(nc, { lire: () => recettes.etat, modifier: (f) => { recettes.etat = f(recettes.etat); } }, O);
    await synchroniserDocuments(nc, { lire: () => docs.e, modifier: (f: (e: EtatDocuments) => EtatDocuments) => { docs.e = f(docs.e); } }, O);
  };
  await synchroniserTout();
  return { nc, recettes, docs, synchroniserTout };
};
const ligneDe = (a: { recettes: number; autres: number; total: number }, x: Partial<EtatConnexion> = {}) => ligne({ aEnvoyer: a.total, autresAEnvoyer: a.autres, ...x });

test("« À envoyer » : un réglage changé hors connexion est compté, et l'état n'est plus « Synchronisé »", async () => {
  const { nc, recettes, docs, synchroniserTout } = await appareilSynchronise();
  assert.deepEqual(ceQuiAttend(recettes.etat, docs.e), { recettes: 0, autres: 0, total: 0 });
  assert.match(ligneDe(ceQuiAttend(recettes.etat, docs.e)).texte, /^Synchronisé avec/);
  nc.horsLigne = true;
  const a = changerReglage(lireReglagesDuTexte(docs.e.textes[CHEMIN_REGLAGES]!), "couleur", "SRM");
  docs.e = ecrireDocument(docs.e, CHEMIN_REGLAGES, texteDesReglages(a.reglages), [a.cle]);
  await assert.rejects(synchroniserTout());
  const attente = ceQuiAttend(recettes.etat, docs.e);
  // La déconnexion prévient dès que le total n'est pas nul (pages/Nextcloud.tsx).
  assert.deepEqual(attente, { recettes: 0, autres: 1, total: 1 });
  assert.equal(ligneDe(attente).texte, "1 changement à envoyer à cloud.exemple.test");
  assert.equal(ligneDe(attente, { erreur: { code: "reseau", message: "" } }).texte, "Hors connexion · 1 changement à envoyer · les recettes restent lisibles");
  nc.horsLigne = false;
  await synchroniserTout();
  assert.equal(ceQuiAttend(recettes.etat, docs.e).total, 0);
});

test("« À envoyer » : une recette supprimée hors connexion est comptée, un matériel supprimé aussi", async () => {
  const { nc, recettes, docs, synchroniserTout } = await appareilSynchronise();
  nc.horsLigne = true;
  recettes.etat = supprimerDansLEtat(recettes.etat, "oatmeal-stout-91bc-v2.beerjson");
  assert.deepEqual(ceQuiAttend(recettes.etat, docs.e), { recettes: 0, autres: 1, total: 1 });
  docs.e = supprimerDocument(docs.e, "materiel/salle.beerjson");
  recettes.etat = { ...recettes.etat, suivis: { ...recettes.etat.suivis, "west-coast-ipa-4f20-v3.beerjson": { ...recettes.etat.suivis["west-coast-ipa-4f20-v3.beerjson"]!, aEnvoyer: true } } };
  const attente = ceQuiAttend(recettes.etat, docs.e);
  assert.deepEqual(attente, { recettes: 1, autres: 2, total: 3 });
  assert.equal(ligneDe(attente).texte, "3 changements à envoyer à cloud.exemple.test");
  nc.horsLigne = false;
  await synchroniserTout();
  assert.equal(ceQuiAttend(recettes.etat, docs.e).total, 0);
  assert.deepEqual(nc.corbeille.sort(), ["Brassage/materiel/salle.beerjson", "Brassage/recettes/essais/oatmeal-stout-91bc-v2.beerjson"]);
});

test("« À envoyer » se dit en recettes quand seules des recettes attendent, en changements sinon", () => {
  assert.equal(texteAEnvoyer({ recettes: 1, autres: 0, total: 1 }), "1 recette");
  assert.equal(texteAEnvoyer({ recettes: 2, autres: 0, total: 2 }), "2 recettes");
  assert.equal(texteAEnvoyer({ recettes: 0, autres: 1, total: 1 }), "1 changement");
  assert.equal(texteAEnvoyer({ recettes: 2, autres: 1, total: 3 }), "3 changements");
});

test("matériels disparus du Nextcloud en masse : la question les nomme, dit où, et que rien n'a été retiré", () => {
  assert.deepEqual(questionMaterielsDisparus(["Salle", "Pilote"], "Brassage"), {
    titre: "2 matériels ne sont plus sur le Nextcloud",
    texte: "« Salle » et « Pilote » ne se trouvent plus dans le dossier Brassage. Ils ont pu y être supprimés ou déplacés, ou ce n’est pas le bon dossier. Rien n’a été retiré de cet appareil.",
  });
  assert.deepEqual(questionMaterielsDisparus(["Salle"], ""), {
    titre: "Un matériel n’est plus sur le Nextcloud",
    texte: "« Salle » ne se trouve plus dans la racine du Nextcloud. Il a pu y être supprimé ou déplacé, ou ce n’est pas le bon dossier. Rien n’a été retiré de cet appareil.",
  });
});

test("« Deux versions » : la date de chaque version, celle du Nextcloud et celle de l'appareil (ticket n° 48)", () => {
  const PARIS = "Europe/Paris";
  const maintenant = Date.UTC(2026, 11, 4, 21, 0, 0); // le 4 décembre à 22 h, heure de Paris
  const conflit = { fichier: "stout.beerjson", date: "2026-12-04", modifie: Date.UTC(2026, 11, 4, 20, 40, 0) };
  const etat = (modifie?: number): Pick<EtatSynchro, "suivis"> => ({ suivis: { "stout.beerjson": { distant: { statut: "test", etag: "e1", ...(modifie === undefined ? {} : { modifie }) }, aEnvoyer: false } } });
  assert.deepEqual(datesDuConflit(etat(Date.UTC(2026, 11, 4, 20, 52, 0)), conflit, maintenant, PARIS), { nextcloud: "aujourd’hui, 21:52", appareil: "aujourd’hui, 21:40" }, "comme le prototype");
  assert.deepEqual(datesDuConflit(etat(Date.UTC(2026, 11, 3, 8, 5, 0)), { ...conflit, modifie: Date.UTC(2026, 11, 3, 23, 30, 0) }, maintenant, PARIS), { nextcloud: "3 décembre, 09:05", appareil: "aujourd’hui, 00:30" }, "le jour se compte à l'heure de l'appareil");
  assert.equal(datesDuConflit(etat(Date.UTC(2025, 11, 31, 12, 0, 0)), conflit, maintenant, PARIS).nextcloud, "31 décembre 2025, 13:00", "une autre année se dit");
  // Sans date gardée : le jour de la copie pour l'appareil, et rien d'inventé pour le Nextcloud.
  const { modifie: _sans, ...sansDate } = conflit;
  assert.deepEqual(datesDuConflit(etat(), { ...sansDate, date: "2026-12-03" }, maintenant, PARIS), { nextcloud: "date inconnue", appareil: "3 décembre" });
  assert.equal(datesDuConflit(etat(), { ...sansDate, date: "2025-12-03" }, maintenant, PARIS).appareil, "3 décembre 2025");
  assert.equal(datesDuConflit({ suivis: {} }, conflit, maintenant, PARIS).nextcloud, "date inconnue");
});
