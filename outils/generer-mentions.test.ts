// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les mentions des bibliothèques Rust de la coquille (ticket n° 20) : la liste rangée dans le dépôt suit
// src-tauri/Cargo.lock, chaque bibliothèque y a sa licence, et toute licence est de celles qu'on a relues.
// cargo-about n'est pas demandé ici : ces essais lisent le fichier fabriqué, et jugent l'assemblage sur de faux
// résultats de l'outil.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MENTIONS_COQUILLE } from "../interface/a-propos.ts";
import { CARGO_ABOUT, assembler, ecartsAvecLeVerrou, licencesAdmises, paquetsDuVerrou } from "./generer-mentions.ts";
import type { PaquetCargo, SortieCargoAbout } from "./generer-mentions.ts";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const verrou = lire("../src-tauri/Cargo.lock");
const admises = licencesAdmises(lire("../src-tauri/about.toml"));

test("mentions : chaque bibliothèque de Cargo.lock apparaît dans la liste, avec sa licence", () => {
  const paquets = paquetsDuVerrou(verrou).filter((p) => p.source !== null);
  assert.ok(paquets.length > 400, "les bibliothèques de Cargo.lock sont lues");
  assert.ok(paquets.some((p) => p.nom === "tauri") && paquets.some((p) => p.nom === "ring"));
  for (const p of paquets) {
    const groupes = MENTIONS_COQUILLE.filter((l) => l.bibliotheques.some((b) => b.nom === p.nom && b.version === p.version));
    assert.ok(groupes.length >= 1, `${p.nom} ${p.version} est dans la liste`);
    for (const l of groupes) {
      const b = l.bibliotheques.find((b) => b.nom === p.nom && b.version === p.version)!;
      assert.ok(b.licence.includes(l.id), `${p.nom} ${p.version} : sa licence déclarée (${b.licence}) nomme ${l.id}`);
    }
  }
  // La coquille elle-même et son module du coffre sont à Densitron (AGPL) : ils n'ont pas de mention à porter.
  const noms = MENTIONS_COQUILLE.flatMap((l) => l.bibliotheques.map((b) => b.nom));
  assert.ok(!noms.includes("densitron") && !noms.includes("tauri-plugin-coffre"));
});

test("mentions : la liste rangée dans le dépôt suit Cargo.lock (sinon, relancez npm run mentions)", () => {
  assert.deepEqual(ecartsAvecLeVerrou(MENTIONS_COQUILLE, verrou), { manquantes: [], enTrop: [] });
});

test("mentions : un Cargo.lock qui change sans que la liste soit refaite se voit", () => {
  // Une bibliothèque change de version.
  const version = /name = "serde_json"\nversion = "([^"]+)"/.exec(verrou)![1]!;
  const monte = verrou.replace(`name = "serde_json"\nversion = "${version}"`, 'name = "serde_json"\nversion = "99.0.0"');
  assert.deepEqual(ecartsAvecLeVerrou(MENTIONS_COQUILLE, monte), { manquantes: ["serde_json 99.0.0"], enTrop: [`serde_json ${version}`] });
  // Une bibliothèque arrive.
  const ajout = `${verrou}\n[[package]]\nname = "nouvelle"\nversion = "1.2.3"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "00"\n`;
  assert.deepEqual(ecartsAvecLeVerrou(MENTIONS_COQUILLE, ajout), { manquantes: ["nouvelle 1.2.3"], enTrop: [] });
  // Une bibliothèque part.
  const sans = verrou.replace(/\[\[package\]\]\nname = "untrusted"\n[\s\S]*?\n\n/, "");
  assert.notEqual(sans, verrou);
  assert.deepEqual(ecartsAvecLeVerrou(MENTIONS_COQUILLE, sans).enTrop.map((n) => n.split(" ")[0]), ["untrusted"]);
});

test("mentions : toutes les licences rencontrées sont de celles relues, compatibles avec l'AGPL", () => {
  // La liste relue le 4 décembre 2026. Une licence nouvelle dans about.toml se relit d'abord, puis s'ajoute ici.
  // AGPL-3.0-or-later est la licence de Densitron : la coquille et son module du coffre.
  assert.deepEqual(admises, ["MIT", "Apache-2.0", "Apache-2.0 WITH LLVM-exception", "BSD-3-Clause", "ISC", "Zlib", "Unicode-3.0", "MPL-2.0", "CDLA-Permissive-2.0", "AGPL-3.0-or-later"]);
  const rencontrees = MENTIONS_COQUILLE.map((l) => l.id);
  assert.ok(rencontrees.length >= 5);
  assert.deepEqual(rencontrees.filter((id) => !admises.includes(id)), []);
  assert.equal(new Set(rencontrees).size, rencontrees.length, "chaque licence une seule fois");
  for (const l of MENTIONS_COQUILLE) {
    assert.ok(l.nom && l.texte.length > 500, `${l.id} a son nom et son texte`);
    assert.ok(l.bibliotheques.length >= 1, l.id);
  }
});

// De faux résultats de cargo-about et de cargo metadata, pour juger l'assemblage.
const REGISTRE = "registry+https://github.com/rust-lang/crates.io-index";
const paquet = (name: string, license: string | null, authors: string[] = []): PaquetCargo => ({ name, version: "1.0.0", source: REGISTRE, license, authors });
const MIT = (copyright: string) => `${copyright}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software.\n`;
function sortie(...licences: [id: string, texte: string, chemin: string | null, ...paquets: PaquetCargo[]][]): SortieCargoAbout {
  return { licenses: licences.map(([id, text, source_path, ...paquets]) => ({ id, name: `${id} License`, text, source_path, used_by: paquets.map((crate) => ({ crate })) })) };
}

test("mentions : une licence inconnue fait échouer la fabrication", () => {
  const a = paquet("a", "MIT"), b = paquet("b", "SSPL-1.0");
  const resultat = sortie(["MIT", MIT("Copyright (c) 2020 A"), "/x/a-1.0.0/LICENSE", a], ["SSPL-1.0", "Server Side Public License", "/x/b-1.0.0/LICENSE", b]);
  assert.throws(() => assembler(resultat, [a, b], ["MIT"]), /SSPL-1\.0.*\bb 1\.0\.0/s);
  // Une bibliothèque que cargo-about n'a pas jugée, et dont aucune licence n'est admise.
  const c = paquet("c", "GPL-2.0-only OR SSPL-1.0");
  assert.throws(() => assembler(sortie(["MIT", MIT("Copyright (c) 2020 A"), "/x/a-1.0.0/LICENSE", a]), [a, c], ["MIT"]), /c 1\.0\.0.*GPL-2\.0-only OR SSPL-1\.0/s);
  // Sans licence déclarée, ou avec une expression que le script ne sait pas lire : pas de passage en silence.
  assert.throws(() => assembler(sortie(["MIT", MIT("Copyright (c) 2020 A"), "/x/a-1.0.0/LICENSE", a]), [a, paquet("d", null)], ["MIT"]), /d 1\.0\.0/);
  assert.throws(() => assembler(sortie(["MIT", MIT("Copyright (c) 2020 A"), "/x/a-1.0.0/LICENSE", a]), [a, paquet("e", "MIT AND SSPL-1.0")], ["MIT"]), /e 1\.0\.0/);
});

test("mentions : une bibliothèque de Cargo.lock que cargo-about n'a pas jugée prend la première licence admise qu'elle propose", () => {
  const a = paquet("a", "MIT"), z = paquet("z", "Zlib"), b = paquet("b", "Unlicense OR MIT", ["Bea <bea@exemple.org>"]), c = paquet("c", "Zlib/Apache-2.0");
  const resultat = sortie(["MIT", MIT("Copyright (c) 2020 A"), "/x/a-1.0.0/LICENSE", a], ["Zlib", "zlib License", "/x/z-1.0.0/LICENSE", z]);
  const mentions = assembler(resultat, [a, b, c, z], ["MIT", "Zlib", "Apache-2.0"]);
  assert.deepEqual(mentions.map((l) => [l.id, l.bibliotheques.map((x) => x.nom)]), [["MIT", ["a", "b"]], ["Zlib", ["c", "z"]]]);
  // Sans fichier de licence lu, l'auteur est celui que la bibliothèque déclare, sans son adresse.
  assert.deepEqual(mentions[0]!.bibliotheques[1], { nom: "b", version: "1.0.0", licence: "Unlicense OR MIT", auteurs: ["Bea"] });
});

test("mentions : le texte de chaque licence une seule fois, chaque bibliothèque sous sa ligne de copyright", () => {
  const a = paquet("a", "MIT"), b = paquet("b", "MIT OR Apache-2.0"), c = paquet("c", "MIT"), nous = { ...paquet("densitron", "AGPL-3.0-or-later"), source: null };
  const resultat = sortie(
    ["MIT", MIT("Copyright (c) 2020 A"), "/x/a-1.0.0/LICENSE", a],
    ["MIT", MIT("// Copyright 2021 B.\n// Copyright (c) 2022 B2"), "/x/b-1.0.0/LICENSE-MIT", b],
    ["MIT", "MIT License\n\nCopyright (c) <year> <copyright holders>\n\nPermission is hereby granted.\n", null, c],
    ["AGPL-3.0-or-later", "GNU AFFERO GENERAL PUBLIC LICENSE", null, nous],
  );
  const mentions = assembler(resultat, [a, b, c, nous], ["MIT", "AGPL-3.0-or-later"]);
  assert.equal(mentions.length, 1, "la coquille elle-même n'est pas dans la liste");
  const mit = mentions[0]!;
  assert.equal(mit.nom, "MIT License");
  // Le texte vient d'un fichier de licence, sans les lignes de copyright : elles sont à côté de chaque nom.
  assert.equal(mit.texte, "Permission is hereby granted, free of charge, to any person obtaining a copy\nof this software.");
  assert.deepEqual(mit.bibliotheques, [
    { nom: "a", version: "1.0.0", licence: "MIT", auteurs: ["Copyright (c) 2020 A"] },
    { nom: "b", version: "1.0.0", licence: "MIT OR Apache-2.0", auteurs: ["Copyright 2021 B.", "Copyright (c) 2022 B2"] },
    { nom: "c", version: "1.0.0", licence: "MIT", auteurs: [] },
  ]);
});

test("mentions : l'outil est figé, et nommé dans le README", () => {
  assert.match(CARGO_ABOUT, /^\d+\.\d+\.\d+$/);
  assert.ok(lire("../README.md").includes(`\`cargo-about\` ${CARGO_ABOUT}`));
  assert.equal((JSON.parse(lire("../package.json")) as { scripts: Record<string, string> }).scripts.mentions, "node outils/generer-mentions.ts");
});
