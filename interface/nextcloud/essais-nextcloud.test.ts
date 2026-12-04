// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La règle des chemins de la passerelle, telle que la tient le faux Nextcloud des essais : elle se vérifie contre la
// table que lit aussi l'essai Rust de la passerelle (src-tauri/essais/regles-des-chemins.json). Si l'une des deux
// règles change sans l'autre, l'un des deux essais échoue.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FauxNextcloud, permisParLaPasserelle } from "./essais-nextcloud.ts";
import { ErreurNextcloud, type Methode } from "./transport.ts";

interface Cas { pourquoi: string; methode: Methode; chemin: string; destination?: string; permis: boolean }
const table = JSON.parse(readFileSync(new URL("../../src-tauri/essais/regles-des-chemins.json", import.meta.url), "utf8")) as Cas[];

test("le faux Nextcloud tient la même règle de chemins que la passerelle : la table commune", () => {
  assert.ok(table.length >= 40);
  for (const c of table) {
    assert.equal(permisParLaPasserelle(c), c.permis, `${c.pourquoi} : ${c.methode} ${c.chemin}${c.destination === undefined ? "" : ` → ${c.destination}`}`);
  }
});

test("une requête que la passerelle refuserait n'atteint pas le faux Nextcloud", async () => {
  const nc = new FauxNextcloud();
  nc.ecrireAilleurs("Documents/contrat.pdf", "secret");
  await assert.rejects(nc.requete({ methode: "GET", chemin: "Documents/contrat.pdf" }), (e) => e instanceof ErreurNextcloud && e.message.startsWith("chemin:"));
  await assert.rejects(nc.requete({ methode: "DELETE", chemin: "" }), ErreurNextcloud);
  await assert.rejects(nc.requete({ methode: "MOVE", chemin: "Documents/", destination: "Brassage/recettes/" }), ErreurNextcloud);
  assert.deepEqual(nc.journal, [], "rien n'est parti");
  assert.ok(nc.fichiers.has("Documents/contrat.pdf"));
});

test("le faux Nextcloud tient une corbeille : un fichier supprimé s'y retrouve, avec son contenu (ticket n° 48)", async () => {
  const nc = new FauxNextcloud();
  const chemin = "Brassage/recettes/essais/stout.beerjson";
  const etag = nc.ecrireAilleurs(chemin, "première version");
  assert.equal((await nc.requete({ methode: "DELETE", chemin, enTetes: [["If-Match", '"autre"']] })).statut, 412);
  assert.deepEqual(nc.jetes, [], "refusée, la suppression ne jette rien");
  assert.equal((await nc.requete({ methode: "DELETE", chemin, enTetes: [["If-Match", `"${etag}"`]] })).statut, 204);
  assert.ok(!nc.fichiers.has(chemin));
  assert.deepEqual(nc.jetes, [{ chemin, contenu: "première version" }]);
  assert.deepEqual(nc.corbeille, [chemin]);
  // Un fichier écrasé ou déplacé n'y passe pas : seule une suppression y mène.
  nc.ecrireAilleurs(chemin, "deuxième version");
  await nc.requete({ methode: "PUT", chemin, corps: "troisième version" });
  await nc.requete({ methode: "MOVE", chemin, destination: "Brassage/recettes/archives/stout.beerjson", enTetes: [["Overwrite", "F"]] });
  assert.equal(nc.jetes.length, 1);
});

test("le faux Nextcloud peut perdre une réponse : la requête est faite là-bas, l'appareil ne l'apprend pas", async () => {
  const nc = new FauxNextcloud();
  const chemin = "Brassage/recettes/essais/stout.beerjson";
  nc.ecrireAilleurs(chemin, "version");
  nc.reponsePerdueA = 1;
  await assert.rejects(nc.requete({ methode: "DELETE", chemin }), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
  assert.deepEqual(nc.corbeille, [chemin]);
  assert.equal((await nc.requete({ methode: "GET", chemin })).statut, 404, "la suivante passe");
});
