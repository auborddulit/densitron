// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { toGrams, toKilograms, toLiters } from "#adapters";
import { analyserRecette } from "./analyse.ts";
import type { RecetteBeerJson } from "./beerjson.ts";
import { exemple, PILOTE, CONTEXTE_ESSAI, EAU_ESSAI } from "./essais.ts";
import { verifierSchema } from "./schema.ts";
import { beerjsonDePartage, markdownDePartage, mettreALEchelle, NOM_PROFIL_VISE, sansProfilVise } from "./partage.ts";
import { REGLAGES_PAR_DEFAUT, contexteDesReglages } from "./reglages.ts";

const contexte = { ...contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI }, [PILOTE]) };

test("partage : le Markdown se lit, avec la licence choisie, sans matériel, sans commune, sans notes sauf demande", () => {
  const r = { ...exemple("oatmeal-stout"), notes: "Note privée : acheter l’avoine chez Camille." };
  const md = markdownDePartage(r, contexte, { licence: "cc-by", notes: false });
  assert.match(md, /^# Oatmeal Stout/);
  assert.match(md, /## Fermentescibles\n\n\| Ingrédient \| Détail \| Part \|/);
  assert.match(md, /CC BY 4\.0\]\(https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/deed\.fr\)/);
  assert.doesNotMatch(md, /Note privée/);
  assert.doesNotMatch(md, /Pilote|Val-Claire|00000/);
  assert.match(markdownDePartage(r, contexte, { licence: "aucune", notes: true }), /## Notes\n\nNote privée/);
});

test("partage : le BeerJSON passe le schéma, porte le profil visé au lieu de l'eau de la commune, et pas les notes", () => {
  const r = { ...exemple("cascade-pale-ale"), notes: "privé" };
  const texte = beerjsonDePartage(r, contexte, { licence: "cc0", notes: false });
  const o = JSON.parse(texte) as { beerjson: { recipes: { notes?: string; ingredients: { water_additions?: { name: string }[] } }[] } };
  assert.deepEqual(verifierSchema(o), { valide: true });
  const p = o.beerjson.recipes[0]!;
  assert.equal(p.notes, undefined);
  assert.deepEqual(p.ingredients.water_additions?.map((w) => w.name), ["Profil visé"]);
  assert.doesNotMatch(texte, /Val-Claire|00000/);
});

test("mettre à l'échelle : une copie au volume voulu, mêmes chiffres, quantités proportionnelles", () => {
  const r = exemple("cascade-pale-ale");
  const V0 = toLiters(r.batch_size);
  const c = mettreALEchelle(r, V0 * 2);
  assert.equal(c.name, `${r.name} · ${String(V0 * 2).replace(".", ",")} L`);
  assert.equal(toLiters(c.batch_size), V0 * 2);
  const kg = (x: typeof r) => x.ingredients.fermentable_additions.reduce((s, f) => s + toKilograms(f.amount as never), 0);
  assert.ok(Math.abs(kg(c) / kg(r) - 2) < 0.01);
  const g = (x: typeof r) => (x.ingredients.hop_additions ?? []).reduce((s, h) => s + toGrams(h.amount as never), 0);
  assert.ok(Math.abs(g(c) / g(r) - 2) < 0.01);
  const a = analyserRecette(r, CONTEXTE_ESSAI), b = analyserRecette(c, CONTEXTE_ESSAI);
  assert.ok(Math.abs(a.calcul.densites.di - b.calcul.densites.di) < 0.1, "même DI");
  assert.ok(Math.abs(a.calcul.amertume.ibu - b.calcul.amertume.ibu) < 1, "mêmes IBU");
  assert.deepEqual(verifierSchema({ beerjson: { version: 2.06, recipes: [c] } }), { valide: true });
});

test("partage puis import : le profil visé du fichier partagé ne devient pas l'eau de départ ; votre eau la remplace", () => {
  const partage = JSON.parse(beerjsonDePartage(exemple("oatmeal-stout"), contexte, { licence: "cc0", notes: false })) as { beerjson: { recipes: RecetteBeerJson[] } };
  const recue = partage.beerjson.recipes[0]!;
  assert.deepEqual(recue.ingredients.water_additions!.map((w) => w.name), [NOM_PROFIL_VISE]);
  const { recette, retire } = sansProfilVise(recue);
  assert.equal(retire, true);
  assert.equal(recette.ingredients.water_additions, undefined);
  assert.ok(recue.ingredients.water_additions, "l'original n'est pas touché");
  assert.deepEqual(verifierSchema({ beerjson: { version: 2.06, recipes: [recette] } }), { valide: true });
  assert.equal(analyserRecette(recette, CONTEXTE_ESSAI).eau!.depart.nom, EAU_ESSAI.nom, "la recette prend votre eau");
  // Une autre eau écrite dans la recette (une analyse à elle) reste.
  const autre = { ...recue, ingredients: { ...recue.ingredients, water_additions: [{ ...recue.ingredients.water_additions![0]!, name: "Eau de source" }] } };
  assert.deepEqual(sansProfilVise(autre), { recette: autre, retire: false });
});
