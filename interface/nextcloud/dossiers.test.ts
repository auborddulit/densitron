// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Choisir le dossier de Densitron en naviguant dans le Nextcloud, et en changer en déplaçant tout (retours de test du
// 3 décembre 2026), joués contre le faux Nextcloud.

import assert from "node:assert/strict";
import { test } from "node:test";
import { exemple } from "../recettes/essais.ts";
import type { FichierRecette } from "../recettes/fichiers.ts";
import { creerDossier, deplacerDensitron, listerDossier, morceauxDuChemin, parentDe } from "./dossiers.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";
import { synchroniser, type EtatSynchro, type Magasin } from "./synchro.ts";

function magasin(fichiers: FichierRecette[]): Magasin & { etat: EtatSynchro } {
  const m = { etat: { fichiers, suivis: {}, conflits: [] } as EtatSynchro, lire: () => m.etat, modifier: (f: (e: EtatSynchro) => EtatSynchro) => { m.etat = f(m.etat); } };
  return m;
}
const stout = (): FichierRecette => ({ fichier: "oatmeal-stout-91bc-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") });

/** Un Nextcloud où Densitron range déjà ses fichiers dans « Brassage », à côté d'autres dossiers. */
function nextcloudRempli() {
  const nc = new FauxNextcloud();
  for (const d of ["Photos", "Documents", "Brassage", "Brassage/Anciennes", "Cave"]) nc.dossiers.add(d);
  nc.ecrireAilleurs("Brassage/recettes/essais/oatmeal-stout-91bc-v2.beerjson", "{}");
  nc.ecrireAilleurs("Brassage/materiel/salle.beerjson", "{}");
  nc.ecrireAilleurs("Brassage/reglages-densitron.json", "{}");
  nc.ecrireAilleurs("Documents/facture.pdf", "x");
  return nc;
}

test("dossiers : on navigue dans le Nextcloud ; chaque dossier dit ses sous-dossiers et ce qu'il contient de Densitron", async () => {
  const nc = nextcloudRempli();
  assert.deepEqual(await listerDossier(nc, ""), { sousDossiers: ["Brassage", "Cave", "Documents", "Photos"], densitron: [] });
  assert.deepEqual(await listerDossier(nc, "/Brassage/"), { sousDossiers: ["Anciennes", "materiel", "recettes"], densitron: ["recettes", "materiel", "reglages-densitron.json"] });
  assert.deepEqual((await listerDossier(nc, "Documents")).sousDossiers, [], "un fichier n'est pas un dossier");
  await assert.rejects(listerDossier(nc, "Absent"), /n’existe pas/);
  assert.equal(parentDe("Brassage/Anciennes"), "Brassage");
  assert.equal(parentDe("Brassage"), "");
});

test("dossiers : un nouveau dossier se crée là où l'on est ; un nom pris ou impossible est refusé en français", async () => {
  const nc = nextcloudRempli();
  assert.equal(await creerDossier(nc, "Cave", " Densitron "), "Cave/Densitron");
  assert.ok(nc.dossiers.has("Cave/Densitron"));
  assert.equal(await creerDossier(nc, "", "Bières"), "Bières");
  await assert.rejects(creerDossier(nc, "Cave", "Densitron"), /existe déjà/);
  for (const mauvais of ["", "  ", "a/b", "..", "."]) await assert.rejects(creerDossier(nc, "", mauvais), /pas possible/);
});

test("changer de dossier déplace tout, sans rien recréer : les fichiers gardent leur ETag, et la synchronisation suivante n'envoie rien", async () => {
  const nc = new FauxNextcloud();
  nc.dossiers.add("Cave");
  const m = magasin([stout()]);
  await synchroniser(nc, m, { dossier: "Brassage", appareil: "téléphone", aujourdhui: "2026-12-03" });
  nc.ecrireAilleurs("Brassage/materiel/salle.beerjson", "{}");
  nc.ecrireAilleurs("Brassage/reglages-densitron.json", "{}");
  const avant = nc.fichiers.get("Brassage/recettes/essais/oatmeal-stout-91bc-v2.beerjson")!.etag;
  nc.journal = [];
  assert.deepEqual(await deplacerDensitron(nc, "Brassage", "Cave/Densitron 2027"), { deplaces: ["recettes", "materiel", "reglages-densitron.json"] });
  assert.deepEqual(nc.journal.filter((l) => l.startsWith("MOVE")), [
    "MOVE Brassage/recettes/ → Cave/Densitron 2027/recettes/",
    "MOVE Brassage/materiel/ → Cave/Densitron 2027/materiel/",
    "MOVE Brassage/reglages-densitron.json → Cave/Densitron 2027/reglages-densitron.json",
  ]);
  assert.ok(!nc.journal.some((l) => /^(PUT|DELETE)/.test(l)), "rien n'est recréé ni effacé");
  assert.equal(nc.fichiers.get("Cave/Densitron 2027/recettes/essais/oatmeal-stout-91bc-v2.beerjson")!.etag, avant);
  assert.ok(nc.fichiers.has("Cave/Densitron 2027/materiel/salle.beerjson") && nc.fichiers.has("Cave/Densitron 2027/reglages-densitron.json"));
  assert.ok(![...nc.fichiers.keys()].some((c) => c.startsWith("Brassage/")), "l'ancien dossier est vide de Densitron");
  nc.journal = [];
  const r = await synchroniser(nc, m, { dossier: "Cave/Densitron 2027", appareil: "téléphone", aujourdhui: "2026-12-03" });
  assert.equal(r.envoyees, 0);
  assert.equal(r.conflits, 0);
  assert.ok(!nc.journal.some((l) => l.startsWith("PUT")));
});

test("changer de dossier : une destination qui contient déjà des fichiers Densitron, ou dans l'ancien dossier, ne bouge rien", async () => {
  const nc = nextcloudRempli();
  nc.ecrireAilleurs("Cave/reglages-densitron.json", "{}");
  const avant = [...nc.fichiers.keys()].sort();
  await assert.rejects(deplacerDensitron(nc, "Brassage", "Cave"), /contient déjà des fichiers Densitron \(reglages-densitron\.json\) : rien n’a été déplacé/);
  await assert.rejects(deplacerDensitron(nc, "Brassage", "Brassage"), /déjà le dossier/);
  await assert.rejects(deplacerDensitron(nc, "Brassage", "Brassage/recettes/essais"), /à l’intérieur/);
  assert.deepEqual([...nc.fichiers.keys()].sort(), avant);
  // Un sous-dossier ordinaire de l'ancien dossier convient.
  await deplacerDensitron(nc, "Brassage", "Brassage/Anciennes");
  assert.ok(nc.fichiers.has("Brassage/Anciennes/reglages-densitron.json"));
});

test("changer de dossier : une coupure au milieu remet en place ce qui avait été déplacé", async () => {
  const nc = nextcloudRempli();
  const avant = [...nc.fichiers.keys()].sort();
  let moves = 0;
  const coupe = { requete: async (r: Parameters<FauxNextcloud["requete"]>[0]) => {
    if (r.methode === "MOVE" && ++moves === 2) throw new Error("coupure");
    return nc.requete(r);
  } };
  await assert.rejects(deplacerDensitron(coupe, "Brassage", "Cave"), /coupure/);
  assert.deepEqual([...nc.fichiers.keys()].sort(), avant, "les recettes déjà déplacées sont revenues");
  const refus = { requete: async (r: Parameters<FauxNextcloud["requete"]>[0]) => (r.methode === "MOVE" && r.chemin.startsWith("Brassage/materiel") ? { statut: 403, enTetes: [], corps: "" } : nc.requete(r)) };
  await assert.rejects(deplacerDensitron(refus, "Brassage", "Cave"), /refusé de déplacer « materiel » \(403\) : rien n’a changé/);
  assert.deepEqual([...nc.fichiers.keys()].sort(), avant);
});

test("chemin d'un dossier : coupé après chaque « / », et recollé il ne change pas", () => {
  assert.deepEqual(morceauxDuChemin("Brassage/40 Production et qualité/46 Recettes"), ["Brassage/", "40 Production et qualité/", "46 Recettes"]);
  assert.deepEqual(morceauxDuChemin("Brassage"), ["Brassage"]);
  assert.deepEqual(morceauxDuChemin("racine du Nextcloud"), ["racine du Nextcloud"]);
  for (const c of ["a/b/c", "a//b", "/a/", ""]) assert.equal(morceauxDuChemin(c).join(""), c);
});
