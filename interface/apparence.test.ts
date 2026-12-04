// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACCENTS, appliquerAccent, appliquerTheme, garderAccent, garderTheme, lireAccent, lireTheme } from "./apparence.ts";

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
