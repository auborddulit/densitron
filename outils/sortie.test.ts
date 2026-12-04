// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Sortir une version (ticket n° 79) : le numéro du dépôt est le même partout, et le bouton ne publie que depuis
// main, un numéro pas encore sorti, avec la clé de signature de l'APK.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deciderLaSortie, etiquettesDe, numerosDuDepot } from "./sortie.ts";

const lire = (chemin: string): string => readFileSync(new URL(`../${chemin}`, import.meta.url), "utf8");

const TROIS = { "package.json": "0.1.0", "src-tauri/tauri.conf.json": "0.1.0", "src-tauri/Cargo.toml": "0.1.0" };
const MAIN = "refs/heads/main";

test("sortie : les trois numéros du dépôt sont les mêmes, et les fichiers verrouillés les suivent", () => {
  const numeros = numerosDuDepot(lire);
  assert.deepEqual(Object.keys(numeros).sort(), [
    "package-lock.json",
    "package.json",
    "src-tauri/Cargo.lock",
    "src-tauri/Cargo.toml",
    "src-tauri/tauri.conf.json",
  ]);
  const differents = new Set(Object.values(numeros));
  assert.equal(differents.size, 1, `les numéros diffèrent : ${JSON.stringify(numeros)}`);
  assert.match([...differents][0]!, /^\d+\.\d+\.\d+$/);
});

test("sortie : le numéro de Cargo.toml est celui de [package], pas celui d'une bibliothèque", () => {
  const toml = '[dependencies]\nserde = { version = "1.0.0" }\n\n[package]\nname = "densitron"\nversion = "2.3.4"\n';
  const verrou = '[[package]]\nname = "aaa"\nversion = "9.9.9"\n\n[[package]]\nname = "densitron"\nversion = "2.3.4"\ndependencies = []\n';
  const fichiers: Record<string, string> = {
    "package.json": '{"version":"2.3.4"}',
    "package-lock.json": '{"version":"2.3.4","packages":{"":{"version":"2.3.4"}}}',
    "src-tauri/tauri.conf.json": '{"version":"2.3.4"}',
    "src-tauri/Cargo.toml": toml,
    "src-tauri/Cargo.lock": verrou,
  };
  assert.deepEqual(new Set(Object.values(numerosDuDepot((c) => fichiers[c]!))), new Set(["2.3.4"]));
});

test("sortie : depuis main, un numéro neuf avec la clé de signature sort, sous l'étiquette v<numéro>", () => {
  assert.deepEqual(deciderLaSortie({ ref: MAIN, numeros: TROIS, etiquettes: ["v0.0.9"], cle: true }), {
    sortir: true,
    numero: "0.1.0",
    etiquette: "v0.1.0",
  });
});

test("sortie : lancé depuis une autre branche que main, rien ne sort, et le message dit pourquoi", () => {
  for (const ref of ["refs/heads/claude/essai", "refs/tags/v0.1.0", "refs/heads/main-bis", ""]) {
    const d = deciderLaSortie({ ref, numeros: TROIS, etiquettes: [], cle: true });
    assert.equal(d.sortir, false, ref);
    assert.match(d.sortir ? "" : d.raison, /depuis main seulement/, ref);
  }
});

test("sortie : lancé deux fois avec le même numéro, le second ne publie rien", () => {
  const d = deciderLaSortie({ ref: MAIN, numeros: TROIS, etiquettes: ["v0.0.9", "v0.1.0"], cle: true });
  assert.equal(d.sortir, false);
  assert.match(d.sortir ? "" : d.raison, /0\.1\.0 est déjà sorti/);
});

test("sortie : si les numéros du dépôt diffèrent, rien ne sort, et le message les nomme", () => {
  const numeros = { ...TROIS, "src-tauri/Cargo.toml": "0.2.0" };
  const d = deciderLaSortie({ ref: MAIN, numeros, etiquettes: [], cle: true });
  assert.equal(d.sortir, false);
  assert.match(d.sortir ? "" : d.raison, /ne disent pas tous le même numéro/);
  assert.match(d.sortir ? "" : d.raison, /src-tauri\/Cargo\.toml : 0\.2\.0/);
});

test("sortie : un numéro qui n'en est pas un ne sort pas", () => {
  const numeros = { "package.json": "", "src-tauri/tauri.conf.json": "", "src-tauri/Cargo.toml": "" };
  assert.equal(deciderLaSortie({ ref: MAIN, numeros, etiquettes: [], cle: true }).sortir, false);
});

test("sortie : sans la clé de signature dans les secrets, rien ne sort (un APK de développement ne se publie pas)", () => {
  const d = deciderLaSortie({ ref: MAIN, numeros: TROIS, etiquettes: [], cle: false });
  assert.equal(d.sortir, false);
  assert.match(d.sortir ? "" : d.raison, /clé de signature/);
});

test("sortie : les étiquettes se lisent dans la liste de GitHub comme dans celle de git ls-remote", () => {
  const texte = [
    "refs/tags/v0.0.9",
    "0123456789abcdef0123456789abcdef01234567\trefs/tags/v0.1.0",
    "refs/tags/v0.1.0^{}",
    "",
  ].join("\n");
  assert.deepEqual(etiquettesDe(texte), ["v0.0.9", "v0.1.0"]);
});
