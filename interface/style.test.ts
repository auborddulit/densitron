// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Aucun texte sous 13 px (liste de relecture, 3 décembre 2026) : la règle se vérifie ici, dans la feuille de style, les
// jetons du kit et les écrans. Le prototype (docs/prototype.html) garde ses tailles : il n'est pas l'appli.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const MINIMUM = 13;
const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const style = lire("./style.css");
const jetons = lire("../docs/densitron-logo-kit/tokens/tokens.css");

/** Les règles d'une feuille de style qui fixent une taille de texte en pixels : le sélecteur et la taille. */
function taillesEnDur(css: string): { selecteur: string; px: number }[] {
  const sansCommentaires = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...sansCommentaires.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selecteur, corps]) =>
    [...corps!.matchAll(/font(?:-size)?:[^;]*?(\d+(?:\.\d+)?)px/g)].map((m) => ({ selecteur: selecteur!.trim(), px: Number(m[1]) })));
}

test("style : aucune taille de texte écrite en pixels ne descend sous 13 px", () => {
  const petites = taillesEnDur(style).filter((t) => t.px < MINIMUM);
  assert.deepEqual(petites, []);
});

test("style : les tailles de texte du kit (--dn-text-…) valent 13 px au moins", () => {
  const tailles = [...jetons.matchAll(/(--dn-text-[\w-]+):\s*(\d+(?:\.\d+)?)px/g)].map((m) => ({ jeton: m[1]!, px: Number(m[2]) }));
  assert.ok(tailles.length >= 5, "les jetons de taille sont lus");
  assert.deepEqual(tailles.filter((t) => t.px < MINIMUM), []);
});

test("style : le texte de la roue des minéraux fait 13 px au moins sur un écran de 360 px", () => {
  // Le dessin est un carré de 300 (viewBox) qui prend la largeur de sa carte : ses tailles se comptent dans ce carré.
  // Sur l'écran le plus étroit (360 px, la largeur minimale de la fenêtre), la carte laisse 360 − 2 × 20 (marges de
  // l'écran) − 2 × 16 (marges de la carte) − 2 (bordure) = 286 px au dessin.
  const espace = (n: number) => Number(new RegExp(`--dn-space-${n}:\\s*(\\d+)px`).exec(jetons)![1]);
  const largeur = 360 - 2 * espace(8) - 2 * espace(7) - 2;
  assert.equal(largeur, 286);
  const roue = taillesEnDur(style).filter((t) => t.selecteur.startsWith(".radar "));
  assert.deepEqual(roue.map((t) => t.selecteur), [".radar .graduation", ".radar .axe-radar"]);
  for (const t of roue) assert.ok((t.px * largeur) / 300 >= MINIMUM, `${t.selecteur} : ${t.px} dans le carré font ${((t.px * largeur) / 300).toFixed(1)} px à l'écran`);
});

test("style : aucun écran ne fixe lui-même une taille de texte sous 13 px", () => {
  const dossier = new URL("./pages/", import.meta.url);
  const ecrans = [...readdirSync(dossier).map((f) => new URL(f, dossier)), new URL("./composants.tsx", import.meta.url), new URL("./Application.tsx", import.meta.url)];
  for (const ecran of ecrans) {
    const texte = readFileSync(ecran, "utf8");
    const tailles = [...texte.matchAll(/font-?[sS]ize["']?\s*[:=]\s*["'{]*\s*(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
    assert.deepEqual(tailles.filter((px) => px < MINIMUM), [], ecran.pathname);
  }
});

test("style : le trait d'un titre souligné n'est écrit que par h2.souligne (une flèche s'y perdrait)", () => {
  // Le ::after d'un titre souligné est son trait, un bloc de 2 px de haut : un texte qu'on y écrirait ne se verrait pas
  // (essais du 4 décembre 2026, la flèche de Réglages › Avancé).
  const sansCommentaires = style.replace(/\/\*[\s\S]*?\*\//g, "");
  const regles = [...sansCommentaires.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selecteur]) => selecteur!.trim());
  assert.deepEqual(regles.filter((r) => /h2[^,{]*::after/.test(r)), ["h2.souligne::after"]);
});

test("style : dans Réglages, un long texte laisse son choix passer dessous quand la place manque", () => {
  // Ticket n° 17 : dans un onglet étroit, le texte de « Densitron s’ouvre » était comprimé en colonne à côté du choix
  // « Navigateur / Fenêtre » ; de même « Thème » et les lignes d'Avancé, sur téléphone. Une base de largeur nulle
  // (flex: 1) ne laisse jamais la ligne se replier : le texte demande ici une largeur où il se lit, et le choix passe
  // dessous quand il ne tient plus à côté. La mesure à l'écran (390 et 1280 px) se fait dans le navigateur ; cet
  // essai garde la règle, et les lignes qui la portent.
  const sansCommentaires = style.replace(/\/\*[\s\S]*?\*\//g, "");
  const regles = new Map([...sansCommentaires.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, s, corps]) => [s!.trim(), corps!.trim()] as const));
  assert.match(regles.get(".lignes li.reglage") ?? "", /flex-wrap:\s*wrap/, "la ligne peut se replier");
  const base = /flex:\s*1\s+1\s+(\d+)em/.exec(regles.get(".lignes li.reglage.texte-large .grand") ?? "");
  assert.ok(base, "le texte grandit (toute la largeur une fois seul) à partir d'une largeur comptée en lettres");
  // À 390 px, la ligne laisse 390 − 2 × 20 (marges de l'écran) − 2 (bordure) − 2 × 16 (marges de la ligne) = 316 px.
  // Le plus étroit des choix (un champ de nombre) en prend une centaine, plus l'écart : le texte doit en demander
  // davantage que le reste, à la taille de texte de base, pour que la ligne se replie.
  const px = (jeton: string) => Number(new RegExp(`${jeton}:\\s*(\\d+)px`).exec(jetons)![1]);
  const ligne = 390 - 2 * px("--dn-space-8") - 2 - 2 * px("--dn-space-7");
  assert.equal(ligne, 316);
  assert.ok(Number(base[1]) * px("--dn-text-base") > ligne - 100, `${base[1]}em ne tiennent pas à côté d'un choix à 390 px`);
  // Les boutons d'un choix gardent leur zone tactile de 44 px sur un écran étroit.
  const etroit = /@media \(max-width: 700px\) \{\s*\.segment button::before[^{]*\{([^}]*)\}/.exec(sansCommentaires);
  assert.match(etroit?.[1] ?? "", /width: max\(100%, 44px\); height: max\(100%, 44px\)/);
  // Toute ligne de réglage qui explique son choix par un texte porte la règle.
  const expliquees = [...lire("./pages/Reglages.tsx").matchAll(/<li className="([^"]*)">\s*<span className="grand"><span>([^<]*)<\/span><span className="petit">/g)].map((m) => ({ titre: m[2], classes: m[1] }));
  assert.deepEqual(expliquees.map((l) => l.titre), ["Densitron s’ouvre", "Thème", "Formule de l’amertume", "Formule de la couleur", "Houblon à l’empâtage", "Houblon de premier moût"]);
  assert.deepEqual(expliquees.filter((l) => l.classes !== "reglage texte-large"), []);
});
