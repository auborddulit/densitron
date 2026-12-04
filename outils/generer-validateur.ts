// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Fabrique le validateur BeerJSON de l'interface : `interface/recettes/schema/valider-beerjson.genere.js`.
//
// Le validateur du moteur (`#validate`, ajv) compile les schémas au lancement : il fabrique du code à la volée, ce que
// la politique de sécurité de l'appli interdit (`csp` dans tauri.conf.json). Ici, ajv compile les vingt schémas
// officiels une fois pour toutes, et écrit le code obtenu dans un fichier ordinaire : l'appli le charge comme le reste,
// sans rien fabriquer (décidé le 3 décembre 2026). Les options sont celles du moteur, pour que les deux jugent pareil.
//
// Lancer : `npm run validateur`. Un test vérifie que le fichier rangé dans le dépôt est à jour.

import AjvModule from "ajv";
import standaloneModule from "ajv/dist/standalone/index.js";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const FICHIER_VALIDATEUR = fileURLToPath(new URL("../interface/recettes/schema/valider-beerjson.genere.js", import.meta.url));
const DOSSIER_SCHEMAS = fileURLToPath(new URL("../moteur/validate/schemas/", import.meta.url));

// ajv est un module CommonJS : sous Node, son import par défaut est l'objet du module.
const Ajv = AjvModule.default;
const standalone = (standaloneModule as unknown as { default: (ajv: unknown, fn: unknown) => string }).default;

// Le code d'ajv appelle sa fonction ucs2length (longueur d'un texte en caractères Unicode) par un `require`, qui
// n'existe pas dans un module ES. On la remplace par une copie (ajv, licence MIT).
const UCS2LENGTH = `function ucs2length(str) { const len = str.length; let length = 0, pos = 0, value; while (pos < len) { length++; value = str.charCodeAt(pos++); if (value >= 0xd800 && value <= 0xdbff && pos < len) { value = str.charCodeAt(pos); if ((value & 0xfc00) === 0xdc00) pos++; } } return length; }`;

export function genererValidateur(): string {
  const ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true, code: { source: true, esm: true } });
  for (const f of readdirSync(DOSSIER_SCHEMAS).filter((f) => f.endsWith(".json")).sort()) {
    ajv.addSchema(JSON.parse(readFileSync(DOSSIER_SCHEMAS + f, "utf8")) as object, f);
  }
  const racine = ajv.getSchema("beer.json#");
  if (!racine) throw new Error("Le schéma racine (beer.json) ne se charge pas.");
  const code = standalone(ajv, racine);
  const appel = 'require("ajv/dist/runtime/ucs2length").default';
  const sansRequire = code.split(appel).join("ucs2length");
  if (/require\(/.test(sansRequire)) throw new Error("Le code d'ajv appelle un module que ce script ne sait pas remplacer.");
  return [
    "// SPDX-License-Identifier: AGPL-3.0-or-later",
    "//",
    "// Fichier fabriqué par outils/generer-validateur.ts (npm run validateur) : ne pas le modifier à la main.",
    "// Il contient les schémas officiels BeerJSON 1.0.2 (licence MIT, moteur/validate/schemas/LICENCE-BEERJSON),",
    "// compilés par ajv 8 (licence MIT).",
    UCS2LENGTH,
    sansRequire,
    "",
  ].join("\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(FICHIER_VALIDATEUR, genererValidateur());
  console.log(`Écrit : ${FICHIER_VALIDATEUR}`);
}
