// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le logo dans l'appli (ticket n° 56) : les dessins viennent des fichiers du kit, tels quels ; sous 48 px, jamais le
// symbole détaillé ; le logo garde sa couleur, quelle que soit la couleur d'accent.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CADRES, ENDROITS, TAILLE_MIN_DETAILLE, TAILLE_MIN_PETIT, lireDessin, tailleDuSymbole, versionA, versionDuSymbole, type Dessins } from "./logo.ts";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const KIT = "../docs/densitron-logo-kit/";
const dessins: Dessins = {
  detaille: lireDessin(lire(`${KIT}symbole/densitron-symbol-light.svg`)),
  petit: lireDessin(lire(`${KIT}symbole/densitron-symbol-small-light.svg`)),
  vertical: lireDessin(lire(`${KIT}logos/densitron-vertical-light.svg`)),
  horizontal: lireDessin(lire(`${KIT}logos/densitron-horizontal-light.svg`)),
};
const style = lire("./style.css");
const jetons = lire(`${KIT}tokens/tokens.css`);
const composants = lire("./Tourbillon.tsx");

/** Les règles d'une feuille de style, sans les commentaires : sélecteur et corps, @media compris dans le sélecteur. */
const regles = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, s, c]) => ({ selecteur: s!.trim(), corps: c!.trim() }));

test("logo : les dessins se lisent dans les fichiers du kit, bulle pour bulle", () => {
  assert.equal(dessins.detaille.symbole.cercles.length, 64);
  assert.equal(dessins.petit.symbole.cercles.length, 19);
  assert.equal(dessins.detaille.nom, null);
  assert.deepEqual(dessins.detaille.symbole.cercles[0], { cx: 127.8, cy: 127.1, r: 12.5 });
  // Les logos reprennent le symbole détaillé, et le nom en tracés (jamais une police).
  for (const logo of [dessins.vertical, dessins.horizontal]) {
    assert.deepEqual(logo.symbole.cercles, dessins.detaille.symbole.cercles);
    assert.ok(logo.nom && logo.nom.chemins.length > 0 && logo.nom.cercles.length === 0);
  }
  assert.equal(dessins.vertical.viewBox, "0 0 328 350");
  assert.equal(dessins.vertical.symbole.transform, "translate(35.86 0.00) scale(1.0000)");
  assert.equal(dessins.horizontal.viewBox, "0 0 776 256");
  assert.equal(dessins.horizontal.nom!.transform, "translate(259.22 153.21) scale(0.11200)");
});

test("logo : un fichier sans symbole ne se lit pas", () => {
  assert.throws(() => lireDessin("<svg viewBox=\"0 0 10 10\"></svg>"), /symbole/);
});

test("logo : sous 48 px, la version petite taille du symbole", () => {
  assert.equal(TAILLE_MIN_DETAILLE, 48);
  assert.equal(versionDuSymbole(47.9), "petit");
  assert.equal(versionDuSymbole(48), "detaille");
  assert.equal(versionDuSymbole(16), "petit");
});

test("logo : aucun symbole détaillé ne s'affiche sous 48 px, à aucun endroit de l'appli", () => {
  assert.deepEqual(Object.keys(ENDROITS).sort(), ["aPropos", "chargement", "connexion", "indicateur", "invitation"]);
  for (const [nom, e] of Object.entries(ENDROITS)) {
    const px = tailleDuSymbole(e, dessins);
    const version = versionA(e);
    if (version === "detaille") assert.ok(px >= TAILLE_MIN_DETAILLE, `${nom} : symbole détaillé à ${px.toFixed(1)} px`);
    else assert.ok(px >= TAILLE_MIN_PETIT, `${nom} : symbole petite taille à ${px.toFixed(1)} px`);
  }
  // L'indicateur compact prend la version petite taille, la grande animation et le grand écran le symbole détaillé.
  assert.equal(versionA(ENDROITS.indicateur), "petit");
  assert.equal(versionA(ENDROITS.chargement), "detaille");
  assert.equal(versionA(ENDROITS.invitation), "detaille");
});

test("logo : les tailles minimales du guide tiennent (horizontal 160 px, vertical 96 px)", () => {
  assert.equal(ENDROITS.aPropos.sorte, "horizontal");
  assert.ok(ENDROITS.aPropos.px >= 160);
  assert.equal(ENDROITS.connexion.sorte, "vertical");
  assert.ok(ENDROITS.connexion.px >= 96);
});

test("logo : les cadres de l'animation sont ceux du kit", () => {
  const animation = lire(`${KIT}animation/chargement.html`);
  assert.ok(animation.includes(`viewBox="${CADRES.detaille}"`));
  assert.ok(animation.includes(`viewBox="${CADRES.petit}"`));
});

test("logo : le symbole du grand écran ne tourne pas ; seuls le chargement et l'indicateur s'animent", () => {
  assert.equal(ENDROITS.invitation.anime, false);
  assert.equal(ENDROITS.connexion.anime, false);
  assert.equal(ENDROITS.aPropos.anime, false);
  assert.equal(ENDROITS.chargement.anime, true);
  assert.equal(ENDROITS.indicateur.anime, true);
  // Le composant ne lance l'animation que pour un endroit qui s'anime.
  assert.match(composants, /ENDROITS\[endroit\]\.anime/);
});

test("logo : les composants prennent les dessins dans les fichiers du kit, sans rien retaper", () => {
  for (const f of ["symbole/densitron-symbol-light.svg", "symbole/densitron-symbol-small-light.svg", "logos/densitron-vertical-light.svg", "logos/densitron-horizontal-light.svg"]) {
    assert.ok(composants.includes(`densitron-logo-kit/${f}?raw`), f);
  }
  assert.doesNotMatch(composants, /<text\b|cx=\{?["\d]/, "ni texte ni bulle écrits à la main");
});

test("logo : sa couleur vient des jetons de la marque, jamais de l'accent ni d'une couleur en dur", () => {
  const duLogo = regles(style).filter((r) => /\.tourbillon|\.logo/.test(r.selecteur));
  assert.ok(duLogo.length >= 3, "les règles du logo sont lues");
  for (const r of duLogo) {
    assert.doesNotMatch(r.corps, /#[0-9a-f]{3,8}\b|rgb|hsl/i, r.selecteur);
    assert.doesNotMatch(r.corps, /--dn-accent|currentColor/, r.selecteur);
  }
  const couleurs = duLogo.flatMap((r) => [...r.corps.matchAll(/(?:fill|color|--logo-nom):\s*([^;]+)/g)].map((m) => m[1]!.trim()));
  assert.ok(couleurs.length > 0);
  for (const c of couleurs) assert.match(c, /^var\(--(dn-brand-symbol|dn-brand-black|dn-brand-white|logo-nom)\)$/, c);
  // Le nom : noir sur fond clair, blanc sur fond sombre, que le sombre vienne du système ou du réglage.
  assert.ok(duLogo.some((r) => /data-theme="dark"/.test(r.selecteur) && /--logo-nom:\s*var\(--dn-brand-white\)/.test(r.corps)));
  assert.match(style, /@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \.logo \{ --logo-nom: var\(--dn-brand-white\); \}/);
});

test("logo : changer la couleur d'accent ne change pas la couleur du logo", () => {
  // Les six teintes (data-accent) changent l'accent, jamais --dn-brand-symbol ni les couleurs de la marque.
  const accents = regles(jetons).filter((r) => /data-accent/.test(r.selecteur));
  assert.ok(accents.length >= 10, "les règles des accents sont lues");
  for (const r of accents) assert.doesNotMatch(r.corps, /--dn-brand-/, r.selecteur);
  // La couleur du symbole ne dépend que du thème.
  const symbole = [...jetons.matchAll(/--dn-brand-symbol:\s*(#[0-9A-Fa-f]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(symbole)].sort(), ["#6B5A4C", "#CBB8A7"]);
});
