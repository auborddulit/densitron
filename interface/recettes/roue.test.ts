// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { roueDeLEau } from "./roue.ts";

const plages = { ca: [50, 150], mg: [0, 30], na: [0, 100], so4: [100, 400], cl: [0, 100], hco3: [0, 50] } as const;
const avant = { ca: 92, mg: 8, na: 12, so4: 38, cl: 24, hco3: 268 };

test("roue : six axes dans l'ordre du prototype, échelle en racine carrée, chaque point jugé contre la plage du style", () => {
  const r = roueDeLEau(avant, { ca: 182, mg: 8, na: 12, so4: 174, cl: 83, hco3: 268 }, plages);
  assert.deepEqual(r.axes.map((a) => a.nom), ["Cl", "SO₄", "Ca", "Mg", "Na", "HCO₃"]);
  assert.deepEqual(r.graduations.map((g) => [g.valeur, g.r]), [[25, "32.3"], [100, "64.7"], [200, "91.4"], [300, "112.0"]]);
  assert.deepEqual(Object.fromEntries(r.points.map((p) => [p.ion, p.etat])), { cl: "ok", so4: "ok", ca: "hors", mg: "ok", na: "ok", hco3: "hors" });
  // Le chlore est en haut (−90°) : son point a l'abscisse du centre.
  assert.equal(r.points[0]!.x, "150.0");
  assert.equal(r.monEau.split(" ").length, 6);
});

test("roue : les bicarbonates réglés par le pH ne se jugent pas ; une valeur au-delà de 300 reste dans le cadre", () => {
  const r = roueDeLEau(avant, { ...avant, hco3: 900 }, plages, ["hco3"]);
  assert.equal(r.points.find((p) => p.ion === "hco3")!.etat, "ok");
  for (const p of r.points) for (const v of [Number(p.x), Number(p.y)]) assert.ok(v >= 0 && v <= 300);
  assert.equal(roueDeLEau(avant, { ...avant, ca: 47 }, plages).points.find((p) => p.ion === "ca")!.etat, "limite", "à moins de 10 % de la plage");
});
