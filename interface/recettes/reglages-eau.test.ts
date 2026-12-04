// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import { analyserRecette } from "./analyse.ts";
import { FERMENTESCIBLES } from "./catalogue.ts";
import { ajouterFermentescible } from "./edition.ts";
import { exemple, fichier, CONTEXTE_ESSAI, EAU_ESSAI } from "./essais.ts";
import { contexteEau, finaliserEau, libelleRapport, modifierTraitement, passerALaMain, positionDuRapport, rapportDeLaPosition, reglagesParDefaut, reprendreMonEau, revenirAuCalcul } from "./reglages-eau.ts";
import { preparerFiche } from "./fiche.ts";
import { eauDepart } from "./reference.ts";
import { lireTraitement } from "./traitement.ts";

test("le curseur malté ↔ amer va de 0,25 à 9, et se relit à sa place", () => {
  assert.equal(rapportDeLaPosition(0), 0.3);
  assert.equal(rapportDeLaPosition(100), 9);
  assert.equal(rapportDeLaPosition(50), 1.5);
  assert.ok(Math.abs(positionDuRapport(1.5) - 50) < 0.1);
  assert.deepEqual([0.4, 0.7, 1, 2, 5].map(libelleRapport), ["Très malté", "Malté", "Équilibré", "Amer", "Très amer"]);
});

test("à la main : le traitement calculé s'écrit, puis un sel se règle seul ; revenir au calcul l'efface", () => {
  const r = exemple("oatmeal-stout");
  const g = reglagesParDefaut(r);
  assert.deepEqual(g, { auto: true, rapport: null });
  const main = passerALaMain(g, CONTEXTE_ESSAI)(r);
  const t = lireTraitement(main)!;
  assert.ok(t !== null && t.acideEmpatage > 0);
  const plus = modifierTraitement((x) => ({ ...x, empatage: { ...x.empatage, gypse: 3 } }), CONTEXTE_ESSAI)(main);
  assert.equal(lireTraitement(plus)!.empatage.gypse, 3);
  assert.equal(lireTraitement(plus)!.acideEmpatage, t.acideEmpatage, "le reste ne bouge pas");
  // en mode manuel, l'analyse lit ce qui est écrit
  assert.equal(analyserRecette(plus, contexteEau({ auto: false, rapport: null }, CONTEXTE_ESSAI)).eau!.traitement.empatage.gypse, 3);
  assert.equal(lireTraitement(revenirAuCalcul()(plus)), null);
  assert.deepEqual(reglagesParDefaut(plus), { auto: false, rapport: null });
});

test("à l'enregistrement, le traitement suit les volumes définitifs de la recette, et le fichier reste valide", () => {
  const r = exemple("oatmeal-stout");
  const avant = finaliserEau(r, { auto: true, rapport: null }, CONTEXTE_ESSAI);
  const plusGrand = finaliserEau(ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Maris Otter")!, 1)(r), { auto: true, rapport: null }, CONTEXTE_ESSAI);
  for (const x of [avant, plusGrand]) {
    const v = validateBeerJson(fichier(x));
    assert.ok(v.valid, v.valid ? "" : describeErrors(fichier(x), v.errors));
  }
  const eau = (x: typeof r) => x.ingredients.water_additions![0]!.amount!.value;
  assert.ok(eau(plusGrand) > eau(avant), "plus de grain, plus d'eau");
  assert.ok(lireTraitement(plusGrand)!.acideEmpatage > lireTraitement(avant)!.acideEmpatage, "plus de grain, plus d'acide");
});

// ── « Reprendre mon eau » (ticket n° 85) ──────────────────────────────────────────────────────────────────────────
const EAU_NOUVELLE = { nom: "Robinet · Mont-Fictif (00000)", source: "Eau d’essai, fictive.", ions: { ca: 40, mg: 5, na: 9, so4: 20, cl: 15, hco3: 110 } };
const NOUVEAU = { ...CONTEXTE_ESSAI, eauParDefaut: EAU_NOUVELLE };
const AUTO = { auto: true, rapport: null };

test("« Reprendre mon eau » écrit votre eau et les sels recalculés ; la remarque disparaît", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), AUTO, CONTEXTE_ESSAI);
  const reprise = reprendreMonEau(enregistree, AUTO, EAU_NOUVELLE, NOUVEAU);
  assert.equal(reprise.annonce, "Votre eau reprise, sels recalculés");
  assert.deepEqual(reprise.reglages, AUTO, "le calcul reste automatique");
  const modifiee = reprise.modifier(enregistree);
  assert.deepEqual(eauDepart(modifiee)!.ions, EAU_NOUVELLE.ions);
  assert.equal(eauDepart(modifiee)!.nom, EAU_NOUVELLE.nom);
  // À l'enregistrement, le fichier porte votre eau et les sels calculés pour elle.
  const ecrite = finaliserEau(modifiee, reprise.reglages, NOUVEAU);
  assert.deepEqual(eauDepart(ecrite)!.ions, EAU_NOUVELLE.ions);
  assert.deepEqual(lireTraitement(ecrite), analyserRecette(exemple("cascade-pale-ale"), contexteEau(AUTO, NOUVEAU)).eau!.traitement);
  assert.notDeepEqual(lireTraitement(ecrite), lireTraitement(enregistree), "les sels ont changé avec l'eau");
  // Plus de remarque, ni dans l'éditeur, ni dans la fiche ; ni de proposition d'autres sels.
  assert.equal(analyserRecette(modifiee, contexteEau(AUTO, NOUVEAU)).eau!.depart.nom, EAU_NOUVELLE.nom);
  assert.equal(preparerFiche(modifiee, contexteEau(AUTO, NOUVEAU)).eau!.autreEau, null);
  const fiche = preparerFiche(ecrite, NOUVEAU).eau!;
  assert.equal(fiche.autreEau, null);
  assert.equal(fiche.proposition, null);
});

test("« Reprendre mon eau » sur une recette réglée à la main donne les sels du calcul et le mode automatique ; « Annuler » rend l'eau et les sels d'avant", () => {
  const MAIN = { auto: false, rapport: null };
  // Un sel réglé à la main pour l'ancienne eau.
  const calculee = finaliserEau(exemple("cascade-pale-ale"), AUTO, CONTEXTE_ESSAI);
  const aLaMain = modifierTraitement((t) => ({ ...t, empatage: { ...t.empatage, gypse: (t.empatage.gypse ?? 0) + 2 } }), CONTEXTE_ESSAI)(calculee);
  const avant = lireTraitement(aLaMain)!;
  const reprise = reprendreMonEau(aLaMain, MAIN, EAU_NOUVELLE, NOUVEAU);
  assert.deepEqual(reprise.reglages, AUTO, "repasse en calcul automatique");
  const modifiee = reprise.modifier(aLaMain);
  assert.deepEqual(eauDepart(modifiee)!.ions, EAU_NOUVELLE.ions);
  const analyse = analyserRecette(modifiee, contexteEau(reprise.reglages, NOUVEAU)).eau!;
  assert.equal(analyse.auto, true);
  assert.deepEqual(analyse.traitement, analyserRecette(exemple("cascade-pale-ale"), contexteEau(AUTO, NOUVEAU)).eau!.traitement, "les sels du calcul, pour votre eau");
  assert.deepEqual(lireTraitement(finaliserEau(modifiee, reprise.reglages, NOUVEAU)), analyse.traitement);
  // « Annuler » : l'eau et les sels d'avant, réglés à la main.
  assert.deepEqual(reprise.reglagesAvant, MAIN);
  assert.equal(reprise.remis, "Eau et sels d’avant remis");
  const annulee = reprise.annuler(modifiee);
  assert.deepEqual(eauDepart(annulee), eauDepart(aLaMain));
  assert.deepEqual(lireTraitement(annulee), avant);
  assert.deepEqual(analyserRecette(annulee, contexteEau(MAIN, NOUVEAU)).eau!.traitement, analyserRecette(aLaMain, contexteEau(MAIN, NOUVEAU)).eau!.traitement);
  assert.ok(preparerFiche(annulee, contexteEau(MAIN, NOUVEAU)).eau!.autreEau, "la remarque revient");
  // Le fichier reste du BeerJSON valide.
  for (const r of [modifiee, annulee]) {
    const v = validateBeerJson(fichier(r));
    assert.ok(v.valid, v.valid ? "" : describeErrors(fichier(r), v.errors));
  }
});

test("« Annuler » en calcul automatique remet l'eau d'avant, et ses sels calculés", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), AUTO, CONTEXTE_ESSAI);
  const reprise = reprendreMonEau(enregistree, AUTO, EAU_NOUVELLE, NOUVEAU);
  const annulee = reprise.annuler(reprise.modifier(enregistree));
  assert.deepEqual(reprise.reglagesAvant, AUTO);
  assert.deepEqual(eauDepart(annulee), eauDepart(enregistree));
  assert.equal(eauDepart(annulee)!.nom, EAU_ESSAI.nom);
  assert.deepEqual(lireTraitement(finaliserEau(annulee, AUTO, NOUVEAU)), lireTraitement(enregistree));
});
