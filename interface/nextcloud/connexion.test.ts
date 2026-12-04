// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { attendreLaConnexion, Tentatives, dateDuJour, depuis, dossierNet, nomDeLAppareil, verifierCompte } from "./connexion.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";
import { ErreurNextcloud } from "./transport.ts";

test("le compte se vérifie par une requête sur le dossier de l'utilisateur ; un mot de passe refusé se dit clairement", async () => {
  const nc = new FauxNextcloud();
  await verifierCompte(nc);
  assert.deepEqual(nc.journal, ["PROPFIND "]);
  nc.motDePasseRefuse = true;
  await assert.rejects(verifierCompte(nc), (e) => e instanceof ErreurNextcloud && e.code === "refuse" && /mot de passe d’application/.test(e.message));
  nc.motDePasseRefuse = false;
  nc.horsLigne = true;
  await assert.rejects(verifierCompte(nc), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
});

test("le dossier s'écrit sans barres au début ni à la fin ; vide, c'est la racine", () => {
  assert.equal(dossierNet(" /Brassage/ "), "Brassage");
  assert.equal(dossierNet("Brasserie//Recettes"), "Brasserie/Recettes");
  assert.equal(dossierNet("/"), "");
});

test("une copie de conflit dit d'où elle vient (téléphone ou ordinateur) et quel jour", () => {
  assert.equal(nomDeLAppareil("Mozilla/5.0 (Linux; Android 15; Pixel 8)"), "téléphone");
  assert.equal(nomDeLAppareil("Mozilla/5.0 (X11; Linux x86_64)"), "ordinateur");
  assert.equal(dateDuJour(new Date(2026, 11, 3, 23, 59)), "2026-12-03");
});

test("la dernière synchronisation se lit en français", () => {
  const t = Date.UTC(2026, 11, 3, 12, 0, 0);
  assert.equal(depuis(t, t + 20_000), "à l’instant");
  assert.equal(depuis(t, t + 5 * 60_000), "il y a 5 min");
  assert.equal(depuis(t, t + 2 * 3600_000), "il y a 2 h");
});

test("connexion par le navigateur : on attend la réponse de Nextcloud, malgré une coupure du réseau", async () => {
  const reponses: (string | null | ErreurNextcloud)[] = [null, new ErreurNextcloud("reseau", "coupé"), null, "connecté"];
  let demandes = 0;
  const r = await attendreLaConnexion(async () => {
    demandes++;
    const x = reponses.shift()!;
    if (x instanceof ErreurNextcloud) throw x;
    return x;
  }, { annule: () => false, dormir: async () => undefined });
  assert.equal(r, "connecté");
  assert.equal(demandes, 4);
});

test("connexion par le navigateur : renoncer ou dépasser le délai rend null ; une autre erreur s'arrête et se dit", async () => {
  let annule = false;
  assert.equal(await attendreLaConnexion(async () => { annule = true; return null; }, { annule: () => annule, dormir: async () => undefined }), null);
  let demandes = 0;
  assert.equal(await attendreLaConnexion(async () => { demandes++; return null; }, { annule: () => false, dormir: async () => undefined, intervalle: 2000, delai: 10_000 }), null);
  assert.equal(demandes, 5);
  await assert.rejects(attendreLaConnexion(async () => { throw new ErreurNextcloud("serveur", "Le Nextcloud renvoie vers un autre serveur."); }, { annule: () => false, dormir: async () => undefined }), /autre serveur/);
});

test("connexion par le navigateur : une attente annulée reste annulée quand on recommence", () => {
  const t = new Tentatives();
  const premiere = t.commencer();
  t.renoncer();
  const seconde = t.commencer();
  assert.equal(premiere(), true, "la première attente ne reprend pas");
  assert.equal(seconde(), false);
  const troisieme = t.commencer();
  assert.equal(seconde(), true, "recommencer remplace l'attente en cours");
  assert.equal(troisieme(), false);
});
