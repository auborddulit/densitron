// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLE_CONNEXION, CLE_DEPOT, CLE_FICHIERS, CLE_REGLAGES, CLE_SYNCHRO, effacerLAppareil, garderArborescence, garderConnexion, garderDocuments, garderReglages, garderSynchro,
  lireArborescence, lireConnexion, lireDocuments, lireReglages, lireSynchro, RANGEMENT_DES_EXEMPLES, renommerReglages, sansExemplesIntacts, type Stockage,
} from "./depot.ts";
import { changerNom, recetteVide } from "./edition.ts";
import { exemple } from "./essais.ts";
import { changerStatut, texteDuFichier } from "./fichiers.ts";

class Memoire implements Stockage {
  valeurs = new Map<string, string>();
  getItem(cle: string) { return this.valeurs.get(cle) ?? null; }
  setItem(cle: string, valeur: string) { this.valeurs.set(cle, valeur); }
  removeItem(cle: string) { this.valeurs.delete(cle); }
}

const SOURCES = ["oatmeal-stout", "west-coast-ipa", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "brewdog-punk-ipa-2007"];
const exemples = SOURCES.map((n) => ({ fichier: `${n}.beerjson`, recette: exemple(n) }));
const resume = (l: { fichier: string; statut: string }[]) => l.map((x) => `${x.statut} ${x.fichier}`).sort();

test("au premier lancement, les six exemples sont rangés comme dans le prototype : chaque statut est représenté", () => {
  const s = new Memoire();
  const l = lireArborescence(s, exemples);
  assert.deepEqual(resume(l), [
    "archivee punk-ipa-2007-2010.beerjson",
    "brouillon double-ipa-single-hop-mandarina.beerjson",
    "production cascade-pale-ale.beerjson",
    "production west-coast-ipa-v3.beerjson",
    "test mosaic-smash-neipa.beerjson",
    "test oatmeal-stout-v2.beerjson",
  ]);
  assert.equal(Object.keys(RANGEMENT_DES_EXEMPLES).length, 6);
  // L'arborescence est écrite : chemin → texte du fichier, tel qu'il partira sur le Nextcloud.
  const gardee = JSON.parse(s.getItem(CLE_FICHIERS)!) as Record<string, string>;
  assert.equal(gardee["recettes/essais/oatmeal-stout-v2.beerjson"], texteDuFichier(exemple("oatmeal-stout")));
  assert.deepEqual(Object.keys(gardee).sort()[0], "recettes/archives/punk-ipa-2007-2010.beerjson");
});

test("les recettes gardées aux étapes 3 et 4 rejoignent l'arborescence, et leurs réglages de l'eau les suivent", () => {
  const s = new Memoire();
  s.setItem(CLE_DEPOT, JSON.stringify({ "oatmeal-stout.beerjson": changerNom("Stout du dimanche")(exemple("oatmeal-stout")), "ale-blonde.beerjson": recetteVide("Ale blonde") }));
  s.setItem(CLE_REGLAGES, JSON.stringify({ "oatmeal-stout.beerjson": { eau: { auto: false, rapport: 0.8 } }, "ale-blonde.beerjson": { eau: { auto: true, rapport: null } } }));
  const l = lireArborescence(s, exemples);
  assert.equal(l.find((x) => x.fichier === "oatmeal-stout-v2.beerjson")?.recette.name, "Stout du dimanche");
  assert.deepEqual(l.find((x) => x.fichier === "ale-blonde.beerjson")?.statut, "brouillon");
  assert.equal(l.length, 7);
  assert.deepEqual(lireReglages(s), { "oatmeal-stout-v2.beerjson": { eau: { auto: false, rapport: 0.8 } }, "ale-blonde.beerjson": { eau: { auto: true, rapport: null } } });
  // Au lancement suivant, l'arborescence gardée fait foi : rien n'est repris une deuxième fois.
  s.setItem(CLE_DEPOT, JSON.stringify({ "autre.beerjson": recetteVide("Autre") }));
  assert.equal(lireArborescence(s, exemples).length, 7);
});

test("un changement de statut déplace le fichier d'un dossier à l'autre, et se retrouve au lancement suivant", () => {
  const s = new Memoire();
  const l = lireArborescence(s, exemples);
  const { tous } = changerStatut(l, "mosaic-smash-neipa.beerjson", "production");
  assert.ok(garderArborescence(s, tous));
  const gardee = Object.keys(JSON.parse(s.getItem(CLE_FICHIERS)!) as object);
  assert.ok(gardee.includes("recettes/production/mosaic-smash-neipa.beerjson"));
  assert.ok(!gardee.includes("recettes/essais/mosaic-smash-neipa.beerjson"));
  assert.equal(lireArborescence(s, exemples).find((x) => x.fichier === "mosaic-smash-neipa.beerjson")?.statut, "production");
});

test("un stockage absent, abîmé ou plein ne fait pas tomber l'appli", () => {
  assert.equal(lireArborescence(null, exemples).length, 6, "sans stockage, les exemples restent visibles");
  assert.equal(garderArborescence(null, []), false);
  const s = new Memoire();
  s.setItem(CLE_FICHIERS, "pas du json");
  assert.deepEqual(lireArborescence(s, exemples), []);
  s.setItem(CLE_FICHIERS, JSON.stringify({
    "recettes/brouillons/bonne-0001.beerjson": texteDuFichier(recetteVide("Bonne")),
    "recettes/ailleurs/a-0002.beerjson": texteDuFichier(recetteVide("Mal rangée")),
    "recettes/essais/b-0003.beerjson": "pas du json",
    "recettes/essais/c-0004.beerjson": JSON.stringify({ beerjson: { version: 2.06, recipes: [] } }),
    "recettes/essais/bonne-0001.beerjson": texteDuFichier(recetteVide("Doublon")),
  }));
  assert.deepEqual(lireArborescence(s, exemples).map((x) => x.recette.name), ["Bonne"]);
  const plein: Stockage = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => undefined };
  assert.equal(garderArborescence(plein, []), false);
  assert.equal(lireArborescence(plein, exemples).length, 6);
  const interdit: Stockage = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => { throw new Error("SecurityError"); }, removeItem: () => { throw new Error("SecurityError"); } };
  assert.equal(lireArborescence(interdit, exemples).length, 6);
});

test("les réglages de l'eau se gardent à côté de la recette, jamais dans son fichier", () => {
  const s = new Memoire();
  assert.ok(garderReglages(s, "a.beerjson", { eau: { auto: false, rapport: 2.5 } }));
  assert.deepEqual(lireReglages(s), { "a.beerjson": { eau: { auto: false, rapport: 2.5 } } });
  assert.equal(s.getItem(CLE_FICHIERS), null, "rien n'est écrit dans les fichiers recettes");
  s.setItem(CLE_REGLAGES, JSON.stringify({ "b.beerjson": { eau: { auto: "oui" } } }));
  assert.deepEqual(lireReglages(s), {});
});

test("première connexion : les exemples jamais touchés quittent l'appareil ; ceux qu'on a changés partent sur le Nextcloud", () => {
  const s = new Memoire();
  const l = lireArborescence(s, exemples);
  const touches = changerStatut(l, "mosaic-smash-neipa.beerjson", "production").tous
    .map((f) => (f.fichier === "double-ipa-single-hop-mandarina.beerjson" ? { ...f, recette: changerNom("DIPA à moi")(f.recette) } : f));
  const vous = [...touches, { fichier: "ale-blonde.beerjson", statut: "brouillon" as const, recette: recetteVide("Ale blonde") }];
  assert.deepEqual(sansExemplesIntacts(vous, exemples).map((f) => f.fichier).sort(), ["ale-blonde.beerjson", "double-ipa-single-hop-mandarina.beerjson", "mosaic-smash-neipa.beerjson"]);
});

test("la connexion et le suivi du Nextcloud se gardent sans mot de passe ; se déconnecter efface tout l'appareil", () => {
  const s = new Memoire();
  assert.equal(lireConnexion(s), null);
  assert.equal(lireSynchro(s), null, "jamais synchronisé");
  assert.ok(garderConnexion(s, { adresse: "https://cloud.exemple.test", utilisateur: "alix", dossier: "Brassage" }));
  assert.deepEqual(lireConnexion(s), { adresse: "https://cloud.exemple.test", utilisateur: "alix", dossier: "Brassage" });
  assert.ok(!s.getItem(CLE_CONNEXION)!.includes("mot"), "aucun mot de passe");
  assert.ok(garderSynchro(s, { suivis: { "a.beerjson": { distant: { statut: "test", etag: "e1" }, aEnvoyer: false }, "b.beerjson": { distant: { statut: "nulle part", etag: 1 } as never, aEnvoyer: true } }, conflits: [] }));
  assert.deepEqual(lireSynchro(s), { suivis: { "a.beerjson": { distant: { statut: "test", etag: "e1" }, aEnvoyer: false } }, conflits: [], supprimes: [] });
  lireArborescence(s, exemples);
  garderReglages(s, "a.beerjson", { eau: { auto: true, rapport: null } });
  effacerLAppareil(s);
  for (const cle of [CLE_FICHIERS, CLE_SYNCHRO, CLE_CONNEXION, CLE_REGLAGES, CLE_DEPOT]) assert.equal(s.getItem(cle), null, cle);
  assert.equal(lireArborescence(s, exemples).length, 6, "après la déconnexion, l'appareil repart des exemples");
});

test("les réglages de l'eau suivent le renommage du fichier", () => {
  const s = new Memoire();
  garderReglages(s, "stout.beerjson", { eau: { auto: false, rapport: 0.8 } });
  garderReglages(s, "ipa.beerjson", { eau: { auto: true, rapport: null } });
  assert.ok(renommerReglages(s, new Map([["stout.beerjson", "stout-du-dimanche.beerjson"]])));
  assert.deepEqual(Object.keys(lireReglages(s)).sort(), ["ipa.beerjson", "stout-du-dimanche.beerjson"]);
});

test("la marque d'une recette disparue du Nextcloud en masse se retrouve au lancement suivant", () => {
  const s = new Memoire();
  const suivis = { "a.beerjson": { distant: { statut: "test" as const, etag: "e1" }, aEnvoyer: false, disparue: true as const } };
  assert.ok(garderSynchro(s, { suivis, conflits: [] }));
  assert.deepEqual(lireSynchro(s)?.suivis, suivis);
});

test("la marque d'un matériel disparu du Nextcloud en masse se retrouve au lancement suivant", () => {
  const s = new Memoire();
  const e = { textes: { "materiel/salle.beerjson": "{}" }, suivis: { "materiel/salle.beerjson": { etag: "e1", aEnvoyer: false, disparu: true as const } } };
  assert.ok(garderDocuments(s, e));
  assert.deepEqual(lireDocuments(s), e);
});

test("les dates d'une recette se gardent à côté d'elle, dans le suivi, et jamais dans son fichier ; une date abîmée est laissée de côté", () => {
  const s = new Memoire();
  const suivis = {
    "a.beerjson": { distant: { statut: "test" as const, etag: "e1", modifie: 1796385600000 }, aEnvoyer: false },
    "b.beerjson": { distant: null, aEnvoyer: true, enregistree: 1796385660000 },
  };
  assert.ok(garderSynchro(s, { suivis, conflits: [] }));
  assert.deepEqual(lireSynchro(s)?.suivis, suivis);
  const abime = { "a.beerjson": { distant: { statut: "test", etag: "e1", modifie: "hier" }, aEnvoyer: false, enregistree: null }, "b.beerjson": { distant: null, aEnvoyer: true, enregistree: -1 } };
  assert.ok(garderSynchro(s, { suivis: abime as never, conflits: [] }));
  assert.deepEqual(lireSynchro(s)?.suivis, { "a.beerjson": { distant: { statut: "test", etag: "e1" }, aEnvoyer: false }, "b.beerjson": { distant: null, aEnvoyer: true } }, "le suivi reste, sans la date illisible");
  const fichiers = lireArborescence(s, exemples);
  garderArborescence(s, fichiers);
  assert.ok(!/enregistree|modifie/.test(s.getItem(CLE_FICHIERS)!), "rien dans les fichiers");
});

test("un conflit gardé porte la date de sa version ; une date illisible tombe, le conflit reste (ticket n° 48)", () => {
  const s = new Memoire();
  const conflit = { fichier: "a.beerjson", copie: "a (conflit téléphone 2026-12-04).beerjson", statut: "test" as const, recette: exemples[0]!.recette, etag: "e2", appareil: "téléphone", date: "2026-12-04" };
  assert.ok(garderSynchro(s, { suivis: {}, conflits: [{ ...conflit, modifie: 1_796_385_600_000 }, { ...conflit, copie: "a (conflit téléphone 2026-12-04 2).beerjson", modifie: "hier" as never }] }));
  assert.deepEqual(lireSynchro(s)?.conflits, [{ ...conflit, modifie: 1_796_385_600_000 }, { ...conflit, copie: "a (conflit téléphone 2026-12-04 2).beerjson" }]);
});

test("le texte gardé avec une suppression en attente se relit ; un texte illisible est laissé de côté (ticket n° 50)", () => {
  const s = new Memoire();
  assert.ok(garderSynchro(s, { suivis: {}, conflits: [], supprimes: [{ nom: "a.beerjson", statut: "test", etag: null, texte: "{}" }, { nom: "b.beerjson", statut: "test", etag: "e2", texte: 3 as never }] }));
  assert.deepEqual(lireSynchro(s)?.supprimes, [{ nom: "a.beerjson", statut: "test", etag: null, texte: "{}" }, { nom: "b.beerjson", statut: "test", etag: "e2" }]);
  assert.ok(garderDocuments(s, { textes: {}, suivis: { "materiel/a.beerjson": { etag: null, aEnvoyer: false, supprime: true, texte: "{}" }, "materiel/b.beerjson": { etag: "e2", aEnvoyer: false, supprime: true, texte: 3 as never } } }));
  assert.deepEqual(lireDocuments(s).suivis, { "materiel/a.beerjson": { etag: null, aEnvoyer: false, supprime: true, texte: "{}" }, "materiel/b.beerjson": { etag: "e2", aEnvoyer: false, supprime: true } });
});
