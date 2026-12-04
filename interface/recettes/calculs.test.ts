// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { calculerRecette, REGLAGES_CALCUL } from "./calculs.ts";
import { exemple, PILOTE } from "./essais.ts";
import { lireMateriel } from "./materiel.ts";

test("les six recettes d'exemple du moteur se calculent en entier, avec et sans matériel", () => {
  for (const nom of ["brewdog-punk-ipa-2007", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"]) {
    const r = exemple(nom);
    const x = calculerRecette(r, lireMateriel(PILOTE));
    const { densites: d, amertume: a, couleur: c } = x;
    assert.ok(d.di > 8 && d.di < 25 && d.df > 0 && d.df < d.di && d.alcool > 3 && d.alcool < 12, `${nom} : ${JSON.stringify(d)}`);
    assert.ok(d.avantEbullition! > 0 && d.avantEbullition! <= d.di, `${nom} : avant ébullition ${d.avantEbullition}, DI ${d.di}`);
    assert.ok(a.ibu > 5 && a.ibu < 150 && c.ebc > 2, `${nom} : ${a.ibu} IBU, ${c.ebc} EBC`);
    const seul = calculerRecette(r, null);
    assert.equal(seul.volumes, null);
    assert.equal(seul.densites.avantEbullition, null);
    assert.ok(Math.abs(seul.densites.di - d.di) < 1e-9);
  }
});

test("les réglages changent la méthode d'amertume et de couleur", () => {
  const r = exemple("west-coast-ipa");
  const t = calculerRecette(r, null), g = calculerRecette(r, null, { ...REGLAGES_CALCUL, methode: "Rager", couleur: "Daniels" });
  assert.notEqual(Math.round(t.amertume.ibu), Math.round(g.amertume.ibu));
  assert.notEqual(Math.round(t.couleur.ebc), Math.round(g.couleur.ebc));
});

test("les chiffres rejoignent ceux que déclarent les recettes d'exemple (DI à 0,002 près, couleur à 2 EBC près)", () => {
  for (const nom of ["cascade-pale-ale", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"]) {
    const r = exemple(nom);
    const x = calculerRecette(r, null);
    const diDeclaree = r.original_gravity?.value, ebcDeclare = r.color_estimate?.value;
    assert.ok(diDeclaree && ebcDeclare, `${nom} déclare sa DI et sa couleur`);
    assert.ok(Math.abs(x.densites.sg.di - diDeclaree) <= 0.002, `${nom} : DI ${x.densites.sg.di} contre ${diDeclaree}`);
    assert.ok(Math.abs(x.couleur.ebc - ebcDeclare) <= 2, `${nom} : ${x.couleur.ebc} EBC contre ${ebcDeclare}`);
  }
});
