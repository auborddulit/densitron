// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Sortir une version (ticket n° 79) : le workflow « Sortie » demande ici s'il peut publier, avant de construire,
// puis de nouveau juste avant de publier. Rien ne sort hors de main, si les numéros du dépôt diffèrent, si ce
// numéro est déjà sorti, ou sans la clé de signature de l'APK ; le message dit pourquoi.
//
// Lancer : `node outils/sortie.ts <fichier des étiquettes du dépôt>`, avec GITHUB_REF et CLE_DE_SIGNATURE
// (« true » si les trois secrets ANDROID_CLE_… sont remplis). Écrit `numero` et `etiquette` dans GITHUB_OUTPUT.

import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Le numéro de chaque fichier qui en porte un ; les fichiers verrouillés doivent suivre les trois autres. */
export function numerosDuDepot(lire: (chemin: string) => string): Record<string, string> {
  const json = (chemin: string) => JSON.parse(lire(chemin)) as { version?: string; packages?: Record<string, { version?: string }> };
  const verrouNpm = json("package-lock.json");
  return {
    "package.json": json("package.json").version ?? "",
    "src-tauri/tauri.conf.json": json("src-tauri/tauri.conf.json").version ?? "",
    "src-tauri/Cargo.toml": versionDuToml(lire("src-tauri/Cargo.toml")),
    "package-lock.json": verrouNpm.version === verrouNpm.packages?.[""]?.version ? (verrouNpm.version ?? "") : "",
    "src-tauri/Cargo.lock": versionDuVerrouCargo(lire("src-tauri/Cargo.lock")),
  };
}

/** Le `version` de la partie [package] d'un Cargo.toml. */
function versionDuToml(texte: string): string {
  const partie = texte.split(/^\[/m).find((p) => p.startsWith("package]"));
  return partie?.match(/^version\s*=\s*"([^"]*)"/m)?.[1] ?? "";
}

/** Le numéro de la coquille (`densitron`) dans Cargo.lock. */
function versionDuVerrouCargo(texte: string): string {
  const bloc = texte.split("[[package]]").find((b) => /^name = "densitron"$/m.test(b));
  return bloc?.match(/^version = "([^"]*)"/m)?.[1] ?? "";
}

/** Les étiquettes d'une liste de références (`refs/tags/…`, une par ligne, précédée ou non de son commit). */
export function etiquettesDe(texte: string): string[] {
  const noms = texte
    .split("\n")
    .map((ligne) => ligne.trim().split(/\s+/).at(-1) ?? "")
    .filter((ref) => ref.startsWith("refs/tags/") && !ref.endsWith("^{}"))
    .map((ref) => ref.slice("refs/tags/".length));
  return [...new Set(noms)];
}

export type Decision = { sortir: true; numero: string; etiquette: string } | { sortir: false; raison: string };

export function deciderLaSortie(o: { ref: string; numeros: Record<string, string>; etiquettes: string[]; cle: boolean }): Decision {
  if (o.ref !== "refs/heads/main") {
    return { sortir: false, raison: `Une version se sort depuis main seulement (lancé depuis « ${o.ref || "?"} ») : rien ne sort.` };
  }
  const differents = new Set(Object.values(o.numeros));
  if (differents.size !== 1) {
    const liste = Object.entries(o.numeros).map(([f, n]) => `${f} : ${n || "aucun"}`).join(", ");
    return { sortir: false, raison: `Les fichiers du dépôt ne disent pas tous le même numéro (${liste}) : rien ne sort. Voir le README, « Changer de numéro ».` };
  }
  const numero = [...differents][0]!;
  if (!/^\d+\.\d+\.\d+$/.test(numero)) {
    return { sortir: false, raison: `« ${numero} » n'est pas un numéro de version (comme 0.1.0) : rien ne sort.` };
  }
  const etiquette = `v${numero}`;
  if (o.etiquettes.includes(etiquette)) {
    return { sortir: false, raison: `La version ${numero} est déjà sortie (étiquette ${etiquette}) : rien ne sort. Changez d'abord le numéro du dépôt (README, « Changer de numéro »).` };
  }
  if (!o.cle) {
    return { sortir: false, raison: "La clé de signature de l'APK n'est pas dans les secrets du dépôt (ANDROID_CLE_…) : un APK de développement ne se publie pas, rien ne sort." };
  }
  return { sortir: true, numero, etiquette };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const racine = new URL("../", import.meta.url);
  const fichier = process.argv[2];
  if (!fichier) {
    console.error("Usage : node outils/sortie.ts <fichier des étiquettes du dépôt>");
    process.exit(2);
  }
  const decision = deciderLaSortie({
    ref: process.env.GITHUB_REF ?? "",
    numeros: numerosDuDepot((chemin) => readFileSync(new URL(chemin, racine), "utf8")),
    etiquettes: etiquettesDe(readFileSync(fichier, "utf8")),
    cle: process.env.CLE_DE_SIGNATURE === "true",
  });
  if (!decision.sortir) {
    console.log(`::error::${decision.raison}`);
    process.exit(1);
  }
  console.log(`La version ${decision.numero} peut sortir (étiquette ${decision.etiquette}).`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `numero=${decision.numero}\netiquette=${decision.etiquette}\n`);
  }
}
