// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACCENTS, appliquerAccent, appliquerTheme, garderAccent, garderTheme, iconesDesBarres, lireAccent, lireTheme, suivreLesBarres, type Icones } from "./apparence.ts";

const css = readFileSync(new URL("../docs/densitron-logo-kit/tokens/tokens.css", import.meta.url), "utf8");

/** Contraste WCAG de deux couleurs #RRGGBB. */
function contraste(a: string, b: string): number {
  const lum = (h: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

test("apparence : chaque teinte d'accent est lisible, en clair et en sombre (texte sur l'accent, accent sur la page)", () => {
  for (const [k] of ACCENTS.filter(([x]) => x !== "taupe")) {
    const blocs = [...css.matchAll(new RegExp(`\\[data-accent="${k}"\\][^{]*\\{([^}]*)\\}`, "g"))].map((m) => m[1]!);
    assert.equal(blocs.length, 3, `${k} : clair, sombre du système, sombre choisi`);
    for (const [i, b] of blocs.entries()) {
      const v = (n: string) => new RegExp(`--dn-${n}:\\s*(#[0-9A-Fa-f]{6})`).exec(b)![1]!;
      const page = i === 0 ? "#FFFFFF" : "#161616";
      assert.ok(contraste(v("accent"), v("on-accent")) >= 4.5, `${k} : texte sur l'accent`);
      assert.ok(contraste(v("accent"), page) >= 4.5, `${k} : accent sur la carte`);
      assert.ok(contraste(v("accent"), v("accent-bg")) >= 4.5, `${k} : accent sur son fond`);
    }
  }
});

test("apparence : le choix se garde sur l'appareil ; un choix inconnu revient au taupe, sans attribut", () => {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  assert.equal(lireAccent(s), "taupe");
  garderAccent(s, "prune");
  assert.equal(lireAccent(s), "prune");
  m.set("densitron.apparence.v1", "{\"accent\":\"ambre\"}");
  assert.equal(lireAccent(s), "taupe");
  const attributs = new Map<string, string>();
  const racine = { setAttribute: (n: string, v: string) => { attributs.set(n, v); }, removeAttribute: (n: string) => { attributs.delete(n); } };
  appliquerAccent(racine, "brique");
  assert.equal(attributs.get("data-accent"), "brique");
  appliquerAccent(racine, "taupe");
  assert.equal(attributs.has("data-accent"), false);
});

test("apparence : le thème se garde sur l'appareil à côté de l'accent ; Système par défaut, sans attribut", () => {
  const m = new Map<string, string>();
  const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
  assert.equal(lireTheme(s), "systeme");
  garderAccent(s, "prune");
  garderTheme(s, "sombre");
  assert.equal(lireTheme(s), "sombre");
  assert.equal(lireAccent(s), "prune", "garder le thème ne perd pas l'accent");
  garderAccent(s, "houblon");
  assert.equal(lireTheme(s), "sombre", "garder l'accent ne perd pas le thème");
  m.set("densitron.apparence.v1", "{\"theme\":\"rose\"}");
  assert.equal(lireTheme(s), "systeme");
  m.set("densitron.apparence.v1", "pas du JSON");
  assert.equal(lireTheme(s), "systeme");
  assert.equal(lireAccent(s), "taupe");
  const attributs = new Map<string, string>();
  const racine = { setAttribute: (n: string, v: string) => { attributs.set(n, v); }, removeAttribute: (n: string) => { attributs.delete(n); } };
  appliquerTheme(racine, "sombre");
  assert.equal(attributs.get("data-theme"), "dark");
  appliquerTheme(racine, "clair");
  assert.equal(attributs.get("data-theme"), "light");
  appliquerTheme(racine, "systeme");
  assert.equal(attributs.has("data-theme"), false);
});

test("apparence : les jetons connaissent les deux thèmes forcés, et le thème clair forcé passe avant le sombre du système", () => {
  assert.match(css, /:root\[data-theme="dark"\]\s*\{/);
  assert.match(css, /:root:not\(\[data-theme="light"\]\)/);
});

test("apparence : les icônes des barres du système suivent le thème affiché, foncées sur clair et claires sur sombre", () => {
  // Les trois thèmes de Densitron, les deux thèmes du téléphone.
  assert.equal(iconesDesBarres("clair", false), "foncees");
  assert.equal(iconesDesBarres("clair", true), "foncees", "Densitron en clair sur un téléphone sombre : le défaut du ticket 37");
  assert.equal(iconesDesBarres("sombre", false), "claires", "Densitron en sombre sur un téléphone clair");
  assert.equal(iconesDesBarres("sombre", true), "claires");
  assert.equal(iconesDesBarres("systeme", false), "foncees", "« Système » suit le téléphone");
  assert.equal(iconesDesBarres("systeme", true), "claires");
});

/** Le thème du téléphone, comme `matchMedia("(prefers-color-scheme: dark)")` : il se lit, et prévient quand il change. */
function fauxTelephone(sombre: boolean) {
  const ecoutes = new Set<() => void>();
  return {
    matches: sombre,
    addEventListener(_: "change", f: () => void) { ecoutes.add(f); },
    removeEventListener(_: "change", f: () => void) { ecoutes.delete(f); },
    changer(s: boolean) { this.matches = s; for (const f of [...ecoutes]) f(); },
    ecoutes,
  };
}

test("apparence : les barres se règlent tout de suite, puis à chaque changement de thème du téléphone", () => {
  const recues: Icones[] = [];
  const telephone = fauxTelephone(true);
  const arreter = suivreLesBarres("systeme", telephone, (i) => { recues.push(i); });
  assert.deepEqual(recues, ["claires"], "réglées dès l'appel, sans attendre un changement");
  telephone.changer(false);
  assert.deepEqual(recues, ["claires", "foncees"], "le téléphone passe en clair pendant que l'appli est ouverte");
  telephone.changer(true);
  assert.deepEqual(recues, ["claires", "foncees", "claires"]);
  arreter();
  assert.equal(telephone.ecoutes.size, 0, "l'écoute s'arrête : un autre thème en posera une nouvelle");
  telephone.changer(false);
  assert.equal(recues.length, 3);
});

test("apparence : un thème forcé règle les barres une fois, et ne bouge plus quand le téléphone change", () => {
  const recues: Icones[] = [];
  const telephone = fauxTelephone(true);
  const arreter = suivreLesBarres("clair", telephone, (i) => { recues.push(i); });
  assert.deepEqual(recues, ["foncees"]);
  telephone.changer(false);
  telephone.changer(true);
  assert.deepEqual(recues, ["foncees"], "Densitron reste en clair : les icônes restent foncées");
  arreter();
  assert.equal(telephone.ecoutes.size, 0);
});

test("apparence : sans thème du téléphone à lire (page ancienne), « Système » se règle comme sur un téléphone clair, sans erreur", () => {
  const recues: Icones[] = [];
  suivreLesBarres("systeme", null, (i) => { recues.push(i); })();
  suivreLesBarres("sombre", null, (i) => { recues.push(i); })();
  assert.deepEqual(recues, ["foncees", "claires"]);
});
