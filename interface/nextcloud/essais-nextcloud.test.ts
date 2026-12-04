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
