// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Construction Android (ticket n° 89) : un téléchargement refusé se réessaie une fois ; tout autre échec, jamais.

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { lancerAvecUnSecondEssai, telechargementRefuse } from "./reessayer.ts";

/**
 * Une fausse construction : compte ses lancements dans un fichier, écrit `messages[n]` sur la sortie d'erreur au
 * n-ième lancement et sort avec `codes[n]`. Rend le code de sortie final et le nombre de lancements.
 */
async function construire(codes: number[], messages: string[]): Promise<{ code: number; lancements: number }> {
  const dossier = mkdtempSync(join(tmpdir(), "reessayer-"));
  const compteur = join(dossier, "lancements");
  writeFileSync(compteur, "0");
  const script = `
    const fs = require("node:fs");
    const n = Number(fs.readFileSync(${JSON.stringify(compteur)}, "utf8"));
    fs.writeFileSync(${JSON.stringify(compteur)}, String(n + 1));
    process.stderr.write(${JSON.stringify(messages)}[n] ?? "");
    process.exit(${JSON.stringify(codes)}[n] ?? 99);
  `;
  try {
    const code = await lancerAvecUnSecondEssai(process.execPath, ["-e", script], 0);
    return { code, lancements: Number(readFileSync(compteur, "utf8")) };
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const REFUSE_429 =
  "> Could not GET 'https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/kotlin-gradle-plugin-api/2.4.21/kotlin-gradle-plugin-api-2.4.21.pom'. Received status code 429 from server: Too Many Requests\n";

test("réessayer : le journal du 4 décembre 2026 est un téléchargement refusé", () => {
  assert.equal(telechargementRefuse(REFUSE_429), true);
  assert.equal(telechargementRefuse("Received status code 429 from server: Too Many Requests"), true);
  assert.equal(telechargementRefuse("> Could not GET 'https://dl.google.com/…'."), true);
});

test("réessayer : une erreur de compilation n'est pas un téléchargement refusé", () => {
  assert.equal(telechargementRefuse("e: file:///…/FichiersPlugin.kt:12:5 Unresolved reference: foo\nBUILD FAILED"), false);
  assert.equal(telechargementRefuse("error[E0425]: cannot find value `x` in this scope"), false);
  assert.equal(telechargementRefuse(""), false);
});

test("réessayer : une construction réussie ne se lance qu'une fois", async () => {
  assert.deepEqual(await construire([0], [""]), { code: 0, lancements: 1 });
});

test("réessayer : un téléchargement refusé se relance une fois, et la seconde réussite compte", async () => {
  assert.deepEqual(await construire([1, 0], [REFUSE_429, ""]), { code: 0, lancements: 2 });
});

test("réessayer : refusé deux fois, la construction échoue avec le code du second essai, sans troisième", async () => {
  assert.deepEqual(await construire([1, 3, 0], [REFUSE_429, REFUSE_429, ""]), { code: 3, lancements: 2 });
});

test("réessayer : tout autre échec est immédiat, avec son code, sans second essai", async () => {
  assert.deepEqual(await construire([4, 0], ["BUILD FAILED : Unresolved reference\n", ""]), { code: 4, lancements: 1 });
});

test("réessayer : une commande introuvable échoue sans second essai", async () => {
  assert.notEqual(await lancerAvecUnSecondEssai("/chemin/qui/n/existe/pas", [], 0), 0);
});
