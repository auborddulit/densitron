// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'état d'envoi d'une recette, sur sa fiche et dans l'annonce d'enregistrement (ticket n° 54), joué contre le faux
// Nextcloud.

import assert from "node:assert/strict";
import { test } from "node:test";
import { changerNom } from "../recettes/edition.ts";
import { exemple } from "../recettes/essais.ts";
import { texteDuFichier, type FichierRecette } from "../recettes/fichiers.ts";
import { annoncesDEnregistrement, cheminDuFichier, etatDEnvoi, suiteDeLEnvoi } from "./envoi.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";
import { renommerDansLEtat, synchroniser, type EtatSynchro, type Magasin, type OptionsSynchro } from "./synchro.ts";

const O: OptionsSynchro = { dossier: "Brassage", appareil: "téléphone", aujourdhui: "2026-12-04" };
const STOUT = "oatmeal-stout-v2.beerjson";

function magasin(fichiers: FichierRecette[]): Magasin & { etat: EtatSynchro } {
  const m = {
    etat: { fichiers, suivis: {}, conflits: [] } as EtatSynchro,
    lire: () => m.etat,
    modifier: (f: (e: EtatSynchro) => EtatSynchro) => { m.etat = f(m.etat); },
  };
  return m;
}
const stout = (): FichierRecette => ({ fichier: STOUT, statut: "test", recette: exemple("oatmeal-stout") });
/** Ce que fait « Enregistrer » sur l'appareil : la recette change, et elle attend d'être envoyée. */
const enregistrerIci = (m: Magasin, fichier: string, nom: string) => m.modifier((e) => ({
  ...e,
  fichiers: e.fichiers.map((f) => (f.fichier === fichier ? { ...f, recette: changerNom(nom)(f.recette) } : f)),
  suivis: e.suivis[fichier] ? { ...e.suivis, [fichier]: { ...e.suivis[fichier], aEnvoyer: true } } : e.suivis,
}));

test("une recette modifiée hors connexion : la fiche dit « À envoyer » ; après synchronisation, « À jour sur le Nextcloud »", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  assert.deepEqual(etatDEnvoi(m.etat, STOUT, true), { texte: "À jour sur le Nextcloud", niveau: "bon", lien: null });
  nc.horsLigne = true;
  enregistrerIci(m, STOUT, "Stout du dimanche");
  await assert.rejects(synchroniser(nc, m, O));
  assert.deepEqual(etatDEnvoi(m.etat, STOUT, true), { texte: "À envoyer", niveau: "info", lien: null });
  nc.horsLigne = false;
  await synchroniser(nc, m, O);
  assert.equal(etatDEnvoi(m.etat, STOUT, true)?.texte, "À jour sur le Nextcloud");
});

test("sans Nextcloud branché, la fiche ne dit rien de l'envoi", () => {
  const m = magasin([stout()]);
  assert.equal(etatDEnvoi(m.etat, STOUT, false), null);
});

test("une recette jamais envoyée attend ; une recette en conflit mène au choix, avant tout le reste", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  assert.equal(etatDEnvoi(m.etat, STOUT, true)?.texte, "À envoyer");
  await synchroniser(nc, m, O);
  // Changée ailleurs et ici : la synchronisation garde les deux versions.
  nc.ecrireAilleurs(`Brassage/recettes/essais/${STOUT}`, texteDuFichier(changerNom("Version de l’ordinateur")(exemple("oatmeal-stout"))));
  enregistrerIci(m, STOUT, "Version du téléphone");
  const r = await synchroniser(nc, m, O);
  assert.equal(r.conflits, 1);
  assert.deepEqual(etatDEnvoi(m.etat, STOUT, true), { texte: "Deux versions :", niveau: "mauvais", lien: "choisir laquelle garder" });
});

test("le bas de la fiche donne le chemin du fichier, avec le dossier de Densitron devant quand un Nextcloud est branché", () => {
  assert.equal(cheminDuFichier(STOUT, "test", "Brassage"), "Brassage/recettes/essais/oatmeal-stout-v2.beerjson");
  assert.equal(cheminDuFichier(STOUT, "test", "/Documents/Brassage/"), "Documents/Brassage/recettes/essais/oatmeal-stout-v2.beerjson");
  assert.equal(cheminDuFichier(STOUT, "test", ""), "recettes/essais/oatmeal-stout-v2.beerjson", "à la racine du Nextcloud");
  assert.equal(cheminDuFichier(STOUT, "test", null), "recettes/essais/oatmeal-stout-v2.beerjson", "sans Nextcloud");
  assert.equal(cheminDuFichier("pale-ale.beerjson", "brouillon", null), "recettes/brouillons/pale-ale.beerjson");
  assert.equal(cheminDuFichier("pale-ale.beerjson", "production", null), "recettes/production/pale-ale.beerjson");
  assert.equal(cheminDuFichier("pale-ale.beerjson", "archivee", null), "recettes/archives/pale-ale.beerjson");
});

test("le chemin suit un renommage", () => {
  const m = magasin([stout()]);
  const apres = renommerDansLEtat(m.etat, new Map([[STOUT, "stout-du-dimanche-v2.beerjson"]]));
  const f = apres.fichiers[0]!;
  assert.equal(cheminDuFichier(f.fichier, f.statut, "Brassage"), "Brassage/recettes/essais/stout-du-dimanche-v2.beerjson");
});

test("l'annonce d'enregistrement, en deux temps : sur l'appareil tout de suite, puis envoyée", () => {
  assert.deepEqual(annoncesDEnregistrement(null, ""), { aussitot: "Enregistrée sur cet appareil.", envoyee: "Enregistrée et envoyée." });
  assert.deepEqual(annoncesDEnregistrement({ nouvelle: 2, ancienne: 1 }, ""), {
    aussitot: "Version 2 enregistrée, en test. La version 1 reste telle quelle.",
    envoyee: "Version 2 enregistrée, en test, et envoyée. La version 1 reste telle quelle.",
  });
  // Le renommage se dit dans les deux.
  const r = annoncesDEnregistrement(null, " Fichier renommé : stout-du-dimanche.beerjson.");
  assert.equal(r.aussitot, "Enregistrée sur cet appareil. Fichier renommé : stout-du-dimanche.beerjson.");
  assert.equal(r.envoyee, "Enregistrée et envoyée. Fichier renommé : stout-du-dimanche.beerjson.");
});

test("enregistrer en ligne : après la synchronisation, la recette n'attend plus, on annonce « envoyée »", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  enregistrerIci(m, STOUT, "Stout du dimanche");
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, false), "oublier", "la synchronisation n'a pas encore tourné, et rien ne la relance");
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, true), "attendre", "une synchronisation est déjà relancée : la seconde phrase viendra après elle");
  await synchroniser(nc, m, O);
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, false), "annoncer");
});

test("enregistrer en ligne une recette renommée : envoyée quand le fichier est arrivé sous son nouveau nom", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  const nouveau = "stout-du-dimanche-v2.beerjson";
  enregistrerIci(m, STOUT, "Stout du dimanche");
  m.modifier((e) => renommerDansLEtat(e, new Map([[STOUT, nouveau]])));
  assert.equal(suiteDeLEnvoi(m.etat, nouveau, true), "attendre");
  await synchroniser(nc, m, O);
  assert.ok(nc.fichiers.has(`Brassage/recettes/essais/${nouveau}`));
  assert.equal(suiteDeLEnvoi(m.etat, nouveau, false), "annoncer");
});

test("enregistrer hors connexion : l'envoi échoue, la première phrase reste et rien d'autre ne s'annonce", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  nc.horsLigne = true;
  enregistrerIci(m, STOUT, "Stout du dimanche");
  await assert.rejects(synchroniser(nc, m, O));
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, false), "oublier");
});

test("enregistrer une recette qui se retrouve en conflit : l'annonce de conflit suffit, pas de « envoyée »", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  nc.ecrireAilleurs(`Brassage/recettes/essais/${STOUT}`, texteDuFichier(changerNom("Version de l’ordinateur")(exemple("oatmeal-stout"))));
  enregistrerIci(m, STOUT, "Version du téléphone");
  await synchroniser(nc, m, O);
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, false), "oublier");
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, true), "oublier");
});

test("une recette retirée de l'appareil entre-temps : rien à annoncer", () => {
  const m = magasin([]);
  assert.equal(suiteDeLEnvoi(m.etat, STOUT, false), "oublier");
});
