// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ADRESSE_DU_CODE, AVIS, CODE_SOURCE, COQUILLE, MENTIONS_COQUILLE, MENTION_BJCP, REPRISES, SOURCES, SUITE_COQUILLE, TITRE_COQUILLE, VERSION, ligneDeBibliotheque, nombreDeBibliotheques, paragraphes, titreDeLicence } from "./a-propos.ts";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const cargo = lire("../src-tauri/Cargo.toml");

test("à propos : la version est la même dans package.json, la configuration de Tauri et Cargo.toml", () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal((JSON.parse(lire("../src-tauri/tauri.conf.json")) as { version: string }).version, VERSION);
  assert.equal(/^version = "(.*)"$/m.exec(cargo)?.[1], VERSION);
});

test("à propos : l'avis dit la licence, l'absence de garantie et où lire le texte", () => {
  const avis = AVIS.join(" ");
  assert.match(avis, /GNU Affero \(AGPL\), version 3 ou, à votre choix, toute version ultérieure/);
  assert.match(avis, /sans aucune garantie/);
  assert.match(avis, /www\.gnu\.org\/licenses\/agpl-3\.0\.html/);
});

test("à propos : chaque reprise porte la ligne de copyright de son fichier de licence", () => {
  const fichiers: Record<string, string> = {
    Werb: "../moteur/LICENCE-MIT",
    BeerJSON: "../moteur/validate/schemas/LICENCE-BEERJSON",
    ajv: "../node_modules/ajv/LICENSE",
    "React et React DOM": "../node_modules/react/LICENSE",
    "Schibsted Grotesk": "./polices/OFL.txt",
    BeerProto: "./recettes/LICENCE-BEERPROTO-MIT.txt",
  };
  for (const [origine, fichier] of Object.entries(fichiers)) {
    const reprise = REPRISES.find((r) => r.origine === origine);
    assert.ok(reprise, origine);
    assert.ok(lire(fichier).includes(reprise.auteur), `${origine} : « ${reprise.auteur} » se lit dans ${fichier}`);
  }
  assert.equal(lire("../node_modules/react-dom/LICENSE"), lire("../node_modules/react/LICENSE"));
  // Le catalogue : sa source, telle que le fichier fabriqué la donne.
  const catalogue = JSON.parse(lire("./recettes/catalogue-brewtarget.json")) as { source: string };
  assert.match(catalogue.source, /^Brewtarget \(GPL v3\)/);
  assert.match(REPRISES.find((r) => r.quoi === "Catalogue des ingrédients")!.licence, /^GPL v3/);
  // Les malts de BeerProto (ticket n° 8) : la source du fichier fabriqué, la reprise et le texte de sa licence.
  assert.match(catalogue.source, /BeerProto \(MIT\), https:\/\/github\.com\/beerproto\/dataset, fermentables\/malts\.csv/);
  const beerproto = REPRISES.find((r) => r.origine === "BeerProto")!;
  assert.equal(beerproto.licence, "MIT");
  assert.match(beerproto.quoi, /malts/i);
  const mitBeerProto = lire("./recettes/LICENCE-BEERPROTO-MIT.txt");
  assert.equal(paragraphes(mitBeerProto).slice(2).join(" "), paragraphes(lire("../moteur/LICENCE-MIT")).slice(2).join(" "), "le même texte MIT que Werb");
  assert.match(lire("./pages/APropos.tsx"), /titre: "MIT : Werb, BeerJSON, BeerProto, ajv, React"/);
});

test("à propos : toute bibliothèque livrée avec l'appli y est nommée", () => {
  // La page : les dépendances de package.json (pas celles du développement).
  const paquet = JSON.parse(lire("../package.json")) as { dependencies: Record<string, string> };
  const origines = REPRISES.map((r) => r.origine).join(" ");
  for (const nom of Object.keys(paquet.dependencies)) assert.ok(origines.toLowerCase().includes(nom === "react-dom" ? "react dom" : nom), nom);
  // La coquille : ce que Cargo.toml demande, sur toutes les plateformes, hors construction et hors notre module du coffre.
  const demandees = new Set<string>();
  let section = "";
  for (const ligne of cargo.split("\n")) {
    const titre = /^\[(.*)\]$/.exec(ligne.trim());
    if (titre) { section = titre[1]!; continue; }
    const nom = /^([\w-]+)\s*=/.exec(ligne)?.[1];
    if (nom && /(^|\.)dependencies$/.test(section) && nom !== "tauri-plugin-coffre") demandees.add(nom);
  }
  assert.ok(demandees.has("tauri") && demandees.has("keyring"), "les dépendances de Cargo.toml sont lues");
  const nommees = new Set(COQUILLE.map((b) => b.nom));
  assert.deepEqual([...demandees].filter((n) => !nommees.has(n)), []);
  // « ring » n'est pas demandé par son nom : c'est la cryptographie choisie pour rustls.
  assert.deepEqual([...nommees].filter((n) => !demandees.has(n)), ["ring"]);
  assert.match(cargo, /^rustls = .*"ring"/m);
});

test("à propos : la mention du BJCP dit son copyright et où trouver les lignes directrices à jour", () => {
  assert.match(MENTION_BJCP, /Copyright 2021, Beer Judge Certification Program, Inc\./);
  assert.match(MENTION_BJCP, /www\.bjcp\.org/);
  assert.ok(SOURCES.find((s) => s.quoi === "Styles de bière")!.texte.includes(MENTION_BJCP));
});

test("à propos : un texte de licence se lit en paragraphes, sans perdre un mot", () => {
  assert.deepEqual(paragraphes("MIT License\n\nCopyright (c) 2026\r\n\r\nPermission is hereby granted,\nfree of charge.\n"), ["MIT License", "Copyright (c) 2026", "Permission is hereby granted, free of charge."]);
  for (const fichier of ["../LICENSE", "../moteur/LICENCE-MIT", "./polices/OFL.txt"]) {
    const texte = lire(fichier), mots = (t: string) => t.split(/\s+/).filter(Boolean);
    assert.deepEqual(mots(paragraphes(texte).join(" ")), mots(texte), fichier);
  }
  assert.match(paragraphes(lire("../LICENSE"))[0]!, /GNU AFFERO GENERAL PUBLIC LICENSE/);
});

test("à propos : l'adresse du code est celle du dépôt, et le texte de la GPL accompagne le catalogue", () => {
  assert.equal(/^repository = "https:\/\/(.*)"$/m.exec(cargo)?.[1], ADRESSE_DU_CODE);
  assert.ok(CODE_SOURCE.includes(ADRESSE_DU_CODE));
  // Le catalogue vient de Brewtarget, sous GPL v3 : le texte de la licence est à côté de lui, et dans l'écran.
  const gpl = lire("./recettes/LICENCE-CATALOGUE-GPL-3.0.txt");
  assert.equal(paragraphes(gpl)[0], "GNU GENERAL PUBLIC LICENSE Version 3, 29 June 2007");
  assert.match(lire("./pages/APropos.tsx"), /LICENCE-CATALOGUE-GPL-3\.0\.txt\?raw/);
});

test("à propos : les bibliothèques de la coquille sont repliées, regroupées par licence, sans aucun lien", () => {
  const ecran = lire("./pages/APropos.tsx");
  // Aucun lien dans l'écran : les adresses s'écrivent en clair.
  assert.doesNotMatch(ecran, /<a[\s>]|href/);
  // Une ligne qu'on ouvre, fermée au départ.
  assert.equal(TITRE_COQUILLE, "Bibliothèques de la coquille");
  assert.match(ecran, /<details className="[^"]*"\s*>\s*<summary className="lien">\{TITRE_COQUILLE\}/);
  assert.doesNotMatch(ecran, /<details[^>]*\bopen\b/);
  assert.match(ecran, /MENTIONS_COQUILLE\.map/);
  // Ce que dit chaque groupe et chaque ligne.
  assert.equal(titreDeLicence({ id: "MIT", nom: "MIT License", texte: "", bibliotheques: [{ nom: "a", version: "1.0.0", licence: "MIT", auteurs: [] }] }), "MIT License · 1 bibliothèque");
  const mit = MENTIONS_COQUILLE.find((l) => l.id === "MIT")!;
  assert.equal(titreDeLicence(mit), `MIT License · ${mit.bibliotheques.length} bibliothèques`);
  assert.equal(ligneDeBibliotheque({ nom: "a", version: "1.0.0", licence: "MIT", auteurs: [] }, "MIT"), "");
  assert.equal(ligneDeBibliotheque({ nom: "a", version: "1.0.0", licence: "MIT OR Apache-2.0", auteurs: ["Copyright (c) 2020 A", "Copyright 2021 B."] }, "MIT"), "Copyright (c) 2020 A ; Copyright 2021 B. · licence déclarée : MIT OR Apache-2.0");
  // Le nombre annoncé compte chaque bibliothèque une fois, même sous deux licences ; la phrase le dit.
  const distinctes = new Set(MENTIONS_COQUILLE.flatMap((l) => l.bibliotheques.map((b) => `${b.nom} ${b.version}`)));
  assert.equal(nombreDeBibliotheques(), distinctes.size);
  assert.ok(distinctes.size < MENTIONS_COQUILLE.reduce((n, l) => n + l.bibliotheques.length, 0), "certaines portent deux licences");
  assert.ok(SUITE_COQUILLE.includes(`la liste figée de la coquille, ${distinctes.size}, sont ci-dessous`));
  assert.match(SUITE_COQUILLE, /certaines ne servent que sur un autre système que le vôtre/);
  // Où trouver le code source (la MPL-2.0 le demande) : toutes viennent de crates.io, sans exception.
  assert.match(SUITE_COQUILLE, /Leur code source se trouve sur crates\.io, sous le même nom et la même version\./);
  const sources = new Set([...lire("../src-tauri/Cargo.lock").matchAll(/^source = "(.*)"$/gm)].map((m) => m[1]));
  assert.deepEqual([...sources], ["registry+https://github.com/rust-lang/crates.io-index"]);
  // Un texte de licence se lit en paragraphes, sans perdre un mot.
  for (const l of MENTIONS_COQUILLE) {
    const mots = (t: string) => t.split(/\s+/).filter(Boolean);
    assert.deepEqual(mots(paragraphes(l.texte).join(" ")), mots(l.texte), l.id);
  }
});
