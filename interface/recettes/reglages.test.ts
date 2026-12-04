// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { alertesDe, REGLES, seuilsDe } from "./alertes.ts";
import { analyserRecette } from "./analyse.ts";
import { preparerCarte, preparerFiche } from "./fiche.ts";
import { exemple as recetteExemple, CONTEXTE_ESSAI, MATERIELS_ESSAI } from "./essais.ts";
import {
  changerReglage, changerRegle, contexteDesReglages, fusionnerReglages, lireReglagesDuTexte, REGLAGES_PAR_DEFAUT, texteDesReglages,
} from "./reglages.ts";

test("réglages : un fichier absent, illisible ou bizarre donne les réglages par défaut, sans tomber", () => {
  assert.deepEqual(lireReglagesDuTexte(null), REGLAGES_PAR_DEFAUT);
  assert.deepEqual(lireReglagesDuTexte("{pas du json"), REGLAGES_PAR_DEFAUT);
  assert.deepEqual(lireReglagesDuTexte("[1,2]"), REGLAGES_PAR_DEFAUT);
  const r = lireReglagesDuTexte(JSON.stringify({ couleur: "SRM", amertume: "Rager", houblonEmpatage: 400, premierMout: "x", licence: "inconnue", eau: { nom: "Eau", ions: { ca: 1 } } }));
  assert.equal(r.couleur, "SRM");
  assert.equal(r.amertume, "Rager");
  assert.equal(r.houblonEmpatage, 30, "borné à sa plage");
  assert.equal(r.premierMout, 10);
  assert.equal(r.licence, "cc-by");
  assert.equal(r.eau, null, "une analyse incomplète n'est pas reprise");
});

test("réglages : le fichier écrit se relit à l'identique", () => {
  const { reglages } = changerReglage(REGLAGES_PAR_DEFAUT, "eau", { nom: "Robinet · Val-Claire (00000)", source: "Hub’eau", ions: { ca: 90, mg: 8, na: 12, so4: 40, cl: 25, hco3: 260 } });
  const avecRegle = changerRegle(reglages, "torrefies", () => ({ actif: false, seuils: { max: 12 } })).reglages;
  assert.deepEqual(lireReglagesDuTexte(texteDesReglages(avecRegle)), avecRegle);
});

test("réglages : deux appareils qui changent des réglages différents gardent chacun les leurs", () => {
  const telephone = changerReglage(REGLAGES_PAR_DEFAUT, "couleur", "SRM");
  const ordinateur = changerRegle(REGLAGES_PAR_DEFAUT, "crystal", () => ({ seuils: { max: 20 } }));
  // Le téléphone a envoyé le premier ; l'ordinateur fusionne sa clé dans la version du Nextcloud.
  const fusion = fusionnerReglages(telephone.reglages, ordinateur.reglages, [ordinateur.cle]);
  assert.equal(fusion.couleur, "SRM");
  assert.deepEqual(fusion.alertes.crystal, { seuils: { max: 20 } });
});

test("alertes : une règle désactivée se tait, un seuil réglé change le verdict", () => {
  const r = recetteExemple("oatmeal-stout");
  const a = analyserRecette(r, CONTEXTE_ESSAI);
  const torrefies = REGLES.find((x) => x.id === "torrefies")!;
  assert.deepEqual(seuilsDe(torrefies), { max: 10 });
  assert.deepEqual(seuilsDe(torrefies, { torrefies: { seuils: { max: 500 } } }), { max: 100 }, "borné");
  const avant = alertesDe(r, a).map((x) => x.regle);
  // Un seuil très bas fait parler la règle des malts torréfiés ; la désactiver la fait taire.
  const bas = alertesDe(r, a, { torrefies: { seuils: { max: 0 } } }).map((x) => x.regle);
  assert.ok(bas.includes("torrefies"));
  const tue = alertesDe(r, a, { torrefies: { actif: false, seuils: { max: 0 } } }).map((x) => x.regle);
  assert.ok(!tue.includes("torrefies"));
  assert.deepEqual(alertesDe(r, analyserRecette(r, { ...CONTEXTE_ESSAI, alertes: { torrefies: { seuils: { max: 0 } } } })).map((x) => x.regle), bas, "les réglages passent par le contexte");
  assert.ok(avant.length <= bas.length);
});

test("alertes : chaque règle déclare ses seuils, avec une valeur dans ses bornes", () => {
  assert.equal(REGLES.length, 17);
  for (const regle of REGLES) for (const s of regle.seuils) assert.ok(s.min <= s.valeur && s.valeur <= s.max, `${regle.id}.${s.cle}`);
});

test("réglages : la couleur s'affiche en SRM quand on le choisit, et votre eau sert aux recettes qui n'en ont pas", () => {
  const r = recetteExemple("cascade-pale-ale");
  const srm = { ...REGLAGES_PAR_DEFAUT, couleur: "SRM" as const };
  assert.match(preparerCarte(r, contexteDesReglages(srm, [])).ebc, /^\d+ SRM$/);
  assert.match(preparerCarte(r, contexteDesReglages(REGLAGES_PAR_DEFAUT, [])).ebc, /^\d+ EBC$/);
  const { water_additions: _eau, ...ingredients } = r.ingredients;
  const sansEau = { ...r, ingredients };
  const monEau = { nom: "Mon puits", source: "Analyse saisie.", ions: { ca: 10, mg: 2, na: 5, so4: 10, cl: 10, hco3: 30 } };
  const f = preparerFiche(sansEau, contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau: monEau }, MATERIELS_ESSAI));
  assert.equal(f.eau?.depart.nom, "Mon puits");
});

test("réglages : votre eau Hub'eau garde son historique et ce qui en a été repris ; une ligne bizarre est laissée", () => {
  const ions = { ca: 88, mg: 9, na: 12, so4: 41, cl: 26, hco3: 262 };
  const eau = {
    nom: "Robinet · Val-Claire (00000)", source: "Hub’eau, prélèvement du 14 octobre 2026, réseau « VAL-CLAIRE CENTRE »", ions, base: "dernier" as const,
    historique: [{ date: "2026-03-02", ions: { ca: 95, so4: 41 } }, { date: "2026-10-14", ions: { ca: 88, mg: 9 } }],
  };
  const relu = lireReglagesDuTexte(texteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau }));
  assert.deepEqual(relu.eau, eau);
  const bizarre = lireReglagesDuTexte(JSON.stringify({ eau: { ...eau, base: "autre", historique: [{ date: "hier", ions: { ca: 1 } }, { date: "2026-01-01", ions: { ca: -4, mg: 3 } }, "x"] } }));
  assert.deepEqual(bizarre.eau, { nom: eau.nom, source: eau.source, ions, historique: [{ date: "2026-01-01", ions: { mg: 3 } }] });
});

test("réglages : la concentration des acides se règle, reste dans sa plage, et arrive aux calculs", () => {
  assert.deepEqual(REGLAGES_PAR_DEFAUT.acides, { lactique: 80, phosphorique: 75 });
  // Un fichier d'avant ce réglage, ou abîmé : les concentrations par défaut.
  assert.deepEqual(lireReglagesDuTexte(JSON.stringify({ couleur: "SRM" })).acides, { lactique: 80, phosphorique: 75 });
  assert.deepEqual(lireReglagesDuTexte(JSON.stringify({ acides: { lactique: 400, phosphorique: "x" } })).acides, { lactique: 90, phosphorique: 75 });
  assert.deepEqual(lireReglagesDuTexte(JSON.stringify({ acides: [88] })).acides, { lactique: 80, phosphorique: 75 });
  const { reglages, cle } = changerReglage(REGLAGES_PAR_DEFAUT, "acides", { lactique: 88, phosphorique: 85 });
  assert.equal(cle, "acides");
  assert.deepEqual(lireReglagesDuTexte(texteDesReglages(reglages)), reglages, "le fichier écrit se relit à l'identique");
  assert.deepEqual(contexteDesReglages(reglages, MATERIELS_ESSAI).acides, { lactique: 88, phosphorique: 85 });
  // Deux appareils : l'un change les acides, l'autre la couleur ; chacun garde le sien.
  const ailleurs = changerReglage(REGLAGES_PAR_DEFAUT, "couleur", "SRM").reglages;
  const fusion = fusionnerReglages(ailleurs, reglages, ["acides"]);
  assert.deepEqual([fusion.couleur, fusion.acides.lactique], ["SRM", 88]);
  // La dose proposée suit le réglage : moins de millilitres d'un acide plus fort.
  const dose = (lactique: number) => analyserRecette(recetteExemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, acides: { lactique, phosphorique: 75 } }).eau!.traitement.acideEmpatage;
  assert.ok(dose(88) < dose(80) && dose(88) > 0, `${dose(80)} mL à 80 %, ${dose(88)} mL à 88 %`);
});

test("réglages : le calcium minimum manque dans un fichier ancien et se lit 50 ; hors bornes, il y revient ; il se synchronise et arrive aux calculs", () => {
  assert.equal(REGLAGES_PAR_DEFAUT.calciumMinimum, 50);
  assert.equal(lireReglagesDuTexte(JSON.stringify({ couleur: "SRM" })).calciumMinimum, 50, "un fichier d'avant ce réglage");
  assert.deepEqual([20, 400, "100", null, 100].map((x) => lireReglagesDuTexte(JSON.stringify({ calciumMinimum: x })).calciumMinimum), [50, 150, 50, 50, 100]);
  const { reglages, cle } = changerReglage(REGLAGES_PAR_DEFAUT, "calciumMinimum", 100);
  assert.equal(cle, "calciumMinimum");
  assert.match(texteDesReglages(reglages), /"calciumMinimum": 100/);
  assert.deepEqual(lireReglagesDuTexte(texteDesReglages(reglages)), reglages, "le fichier écrit se relit à l'identique");
  assert.equal(contexteDesReglages(reglages, MATERIELS_ESSAI).calciumMinimum, 100);
  assert.equal(contexteDesReglages(REGLAGES_PAR_DEFAUT, MATERIELS_ESSAI).calciumMinimum, 50);
  // Deux appareils : l'un change le calcium minimum, l'autre la couleur ; chacun garde le sien.
  const ailleurs = changerReglage(REGLAGES_PAR_DEFAUT, "couleur", "SRM").reglages;
  const fusion = fusionnerReglages(ailleurs, reglages, ["calciumMinimum"]);
  assert.deepEqual([fusion.couleur, fusion.calciumMinimum], ["SRM", 100]);
  // Le calcul suit le réglage : sur une eau douce, plus de sels à 100 qu'à 50.
  const douce = { nom: "Douce", source: "Eau d’essai, fictive.", ions: { ca: 12, mg: 1, na: 3, so4: 6, cl: 1, hco3: 38 } };
  const gypse = (r: typeof reglages) => analyserRecette(recetteExemple("cascade-pale-ale"), { ...contexteDesReglages(r, MATERIELS_ESSAI), eauParDefaut: douce }).eau!.traitement.empatage.gypse!;
  assert.ok(gypse(reglages) > gypse(REGLAGES_PAR_DEFAUT), `${gypse(REGLAGES_PAR_DEFAUT)} g à 50, ${gypse(reglages)} g à 100`);
});

test("le cahier des charges (section Eau) et CLAUDE.md décrivent le calcium minimum", () => {
  const lire = (chemin: string) => readFileSync(new URL(`../../${chemin}`, import.meta.url), "utf8");
  const cahier = lire("docs/cahier-des-charges.md");
  const eau = cahier.slice(cahier.indexOf("## Fonction 3 : eau de brassage"), cahier.indexOf("## ", cahier.indexOf("## Fonction 3 : eau de brassage") + 5));
  assert.match(eau, /calcium minimum/i);
  assert.match(eau, /50 (à|et) 150/);
  assert.match(lire("CLAUDE.md"), /calcium minimum.*calciumMinimum/is);
});
