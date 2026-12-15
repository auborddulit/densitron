// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le volume sous le faux fond (ticket n° 105) : un réglage du matériel, gardé dans les réglages (une valeur par
// matériel, rattachée au nom de son fichier), qui entre dans l'eau d'empâtage avec la perte de la cuve. La perte garde
// son sens BeerJSON (`loss`) : ce qui reste dans la cuve, sous la sortie.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { computeStrikeTemp, computeWater } from "#calc";
import { analyserRecette } from "./analyse.ts";
import { FERMENTESCIBLES } from "./catalogue.ts";
import { ajouterFermentescible, recetteVide } from "./edition.ts";
import { EAU_ESSAI, fichier, MATERIELS_ESSAI } from "./essais.ts";
import { ionsApres } from "./eau.ts";
import { preparerFiche } from "./fiche.ts";
import { ecrireMateriel, lireFichierMateriel, lireMateriel, MATERIEL_NEUF, REMARQUE_FAUX_FOND, remarqueDuFauxFond, texteDuMateriel, type ParametresMateriel } from "./materiel.ts";
import { finaliserEau, reglagesParDefaut } from "./reglages-eau.ts";
import {
  changerReglage, changerSousFauxFond, contexteDesReglages, fichierDuMateriel, fusionnerReglages, lireReglagesDuTexte, REGLAGES_PAR_DEFAUT,
  texteDesReglages, volumeSousFauxFondDe,
} from "./reglages.ts";
import { verifierSchema } from "./schema.ts";
import { calculerVolumes, ecrireEauDesPaliers, paliersDe } from "./volumes.ts";
import { releveSansFauxFond } from "./essais/releve-sans-faux-fond.ts";

test("faux fond et perte nuls : toutes les recettes d'exemple gardent leurs volumes et leur température d'avant le ticket", () => {
  const avant = JSON.parse(readFileSync(new URL("./essais/volumes-sans-faux-fond.json", import.meta.url), "utf8")) as Record<string, unknown>;
  assert.equal(Object.keys(avant).length, 32, "huit recettes, deux matériels, deux points d'ébullition");
  assert.deepEqual(releveSansFauxFond(), avant);
});

// L'exemple du ticket : 100 L sous le faux fond, 25 L de perte, 115 kg de malt, 3 L/kg.
const SALLE: ParametresMateriel = { ...lireMateriel(MATERIELS_ESSAI[1]!), pertesCuveEmpatage: 25, volumeSousFauxFond: 100 };
function brassin() {
  const r = ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Malt Pale Ale")!, 115)({ ...recetteVide("Grand brassin"), batch_size: { unit: "l", value: 800 } });
  r.mash!.mash_steps = [{ name: "Saccharification", type: "infusion", step_temperature: { unit: "C", value: 66 }, step_time: { unit: "min", value: 60 }, water_grain_ratio: { unit: "l/kg", value: 3 } }];
  return r;
}

test("faux fond : 345 L sur le grain + 100 L sous le faux fond + 25 L de perte = 470 L d'eau d'empâtage ; le rinçage perd 125 L, le total ne change pas", () => {
  const r = brassin();
  const v = calculerVolumes(r, SALLE);
  assert.equal(v.grainKg, 115);
  assert.ok(Math.abs(v.eauEmpatage - 470) < 1e-9, `${v.eauEmpatage}`);
  // Aujourd'hui (avant le ticket), un réglage de 25 L allait tout entier au rinçage : le calcul de Werb, sans le champ.
  const aujourdhui = computeWater({
    batch_size_l: 800, total_grain_kg: 115, boil_time_min: 60, mash_thickness_l_per_kg: 3, grain_absorption_l_per_kg: SALLE.absorptionGrain,
    mash_dead_space_l: 25, kettle_dead_space_l: SALLE.pertesChaudiere, evaporation_rate_l_per_hour: SALLE.evaporation, kettle_to_fermenter_loss_l: 0,
  });
  assert.equal(aujourdhui.mash_water_l, 345);
  assert.ok(Math.abs(v.eauRincage - (aujourdhui.sparge_water_l - 125)) < 1e-9);
  assert.ok(Math.abs(v.eauEmpatage + v.eauRincage - aujourdhui.total_water_l) < 1e-9, "l'eau totale est identique");
  assert.ok(Math.abs(v.eauEmpatage + v.eauRincage - (v.avantEbullition + v.absorption + 25)) < 1e-9, "avant ébullition + absorption + perte");
});

test("faux fond : la température de l'eau d'empâtage se calcule avec toute l'eau d'empâtage", () => {
  const v = calculerVolumes(brassin(), SALLE);
  const attendue = computeStrikeTemp({ mash_target_c: 66, grain_temp_c: 18, thickness_l_per_kg: 470 / 115 }).strike_temp_c;
  assert.ok(Math.abs(v.temperatureEau! - attendue) < 1e-9, `${v.temperatureEau} au lieu de ${attendue}`);
  const sansFauxFond = calculerVolumes(brassin(), { ...SALLE, pertesCuveEmpatage: 0, volumeSousFauxFond: 0 });
  assert.ok(v.temperatureEau! < sansFauxFond.temperatureEau!, "plus d'eau à chauffer avec le grain : une eau moins chaude");
});

test("faux fond : la contenance de la cuve d'empâtage se vérifie avec toute l'eau d'empâtage", () => {
  const r = brassin();
  const v = calculerVolumes(r, SALLE);
  assert.ok(Math.abs(v.maische - (470 + 115 * 0.67)) < 1e-9);
  const juste = calculerVolumes(r, { ...SALLE, volumeCuveEmpatage: 500 });
  assert.deepEqual(juste.depassements.filter((d) => d.cuve === "empatage").map((d) => Math.round(d.volume * 10) / 10), [547.1]);
  assert.deepEqual(calculerVolumes(r, { ...SALLE, volumeCuveEmpatage: 500, volumeSousFauxFond: 0, pertesCuveEmpatage: 0 }).depassements, [], "sans faux fond, la maische (422 L) y tenait");
});

test("faux fond : les sels de l'empâtage se dosent sur toute l'eau d'empâtage", () => {
  const r = brassin();
  const reglages = { ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI, sousFauxFond: { "salle.beerjson": 100 } };
  const salle = { ...MATERIELS_ESSAI[1]!, equipment_items: MATERIELS_ESSAI[1]!.equipment_items.map((e) => (e.form === "Mash Tun" ? { ...e, loss: { unit: "l" as const, value: 25 } } : e)) };
  const avec = analyserRecette(r, contexteDesReglages(reglages, [salle], ["materiel/salle.beerjson"]));
  const sans = analyserRecette(r, contexteDesReglages({ ...reglages, sousFauxFond: {} }, [salle], ["materiel/salle.beerjson"]));
  assert.ok(Math.abs(avec.calcul.volumes!.eauEmpatage - 470) < 1e-9, "le contexte des calculs porte le volume sous le faux fond");
  assert.ok(Math.abs(sans.calcul.volumes!.eauEmpatage - 370) < 1e-9);
  // Le traitement calculé : la même concentration, sur plus d'eau.
  const gAvec = avec.eau!.traitement.empatage.gypse!, gSans = sans.eau!.traitement.empatage.gypse!;
  assert.ok(gAvec > gSans);
  assert.ok(Math.abs(gAvec - (gSans * 470) / 370) <= 1, `${gAvec} g pour ${gSans} g : la même concentration, au gramme près`);
  // Ce que l'eau d'empâtage devient : les sels dissous dans les 470 L.
  assert.deepEqual(avec.eau!.resultat.empatage, ionsApres(EAU_ESSAI.ions, avec.eau!.traitement.empatage, 470));
});

test("faux fond : le fichier porte toute l'eau d'empâtage sur son premier palier, garde le rapport du grain, et reste valide au schéma", () => {
  const r = brassin();
  const reglages = { ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI, sousFauxFond: { "salle.beerjson": 100 } };
  const salle = { ...MATERIELS_ESSAI[1]!, equipment_items: MATERIELS_ESSAI[1]!.equipment_items.map((e) => (e.form === "Mash Tun" ? { ...e, loss: { unit: "l" as const, value: 25 } } : e)) };
  const contexte = contexteDesReglages(reglages, [salle], ["materiel/salle.beerjson"]);
  const ecrite = finaliserEau(r, reglagesParDefaut(r), contexte);
  const [premier] = paliersDe(ecrite).map((x) => x.palier);
  assert.deepEqual(premier!.amount, { unit: "l", value: 470 });
  assert.deepEqual(premier!.water_grain_ratio, { unit: "l/kg", value: 3 }, "le rapport écrit reste celui du grain");
  const v = analyserRecette(ecrite, contexte).calcul.volumes!;
  assert.deepEqual(premier!.infuse_temperature, { unit: "C", value: Math.round(v.temperatureEau! * 10) / 10 });
  assert.deepEqual(verifierSchema(fichier(ecrite)), { valide: true });
  const texte = JSON.stringify(fichier(ecrite));
  assert.doesNotMatch(texte, /faux|false_bottom|foundation|sousFauxFond/i, "le volume sous le faux fond n'entre pas dans la recette");
  // relu, le calcul ne bouge pas
  assert.deepEqual(calculerVolumes(ecrireEauDesPaliers(ecrite, v), { ...SALLE }), calculerVolumes(ecrite, { ...SALLE }));
});

test("faux fond : la perte s'écrit dans le loss de la cuve d'empâtage ; le volume sous le faux fond n'entre dans aucun fichier matériel", () => {
  const p = { ...MATERIEL_NEUF, nom: "Salle", pertesCuveEmpatage: 25, volumeSousFauxFond: 100 };
  const texte = texteDuMateriel(ecrireMateriel(p));
  const cuve = lireFichierMateriel(texte)!.equipment_items.find((e) => e.form === "Mash Tun")!;
  assert.deepEqual(cuve.loss, { unit: "l", value: 25 });
  assert.doesNotMatch(texte, /100|faux|false_bottom|foundation|sousFauxFond/i);
  assert.deepEqual(verifierSchema(JSON.parse(texte)), { valide: true });
  assert.equal(lireMateriel(lireFichierMateriel(texte)!).volumeSousFauxFond, 0, "un fichier matériel ne le donne jamais");
  assert.equal(MATERIEL_NEUF.volumeSousFauxFond, 0, "0 par défaut");
});

test("faux fond : il se lit de façon tolérante dans les réglages, s'écrit et se relit à l'identique", () => {
  assert.deepEqual(REGLAGES_PAR_DEFAUT.sousFauxFond, {});
  assert.deepEqual(lireReglagesDuTexte(JSON.stringify({ couleur: "SRM" })).sousFauxFond, {}, "un fichier ancien, sans la clé");
  assert.deepEqual(lireReglagesDuTexte(JSON.stringify({ sousFauxFond: [1, 2] })).sousFauxFond, {});
  assert.deepEqual(lireReglagesDuTexte(JSON.stringify({ sousFauxFond: "100" })).sousFauxFond, {});
  const lu = lireReglagesDuTexte(JSON.stringify({ sousFauxFond: {
    "salle.beerjson": 100, "pilote.beerjson": 0, "vide.beerjson": -3, "enorme.beerjson": 1e9, "texte.beerjson": "12",
    "../evasion.beerjson": 5, "materiel/salle.beerjson": 7, "notes.txt": 4, "infini.beerjson": null,
  } })).sousFauxFond;
  assert.deepEqual(lu, { "enorme.beerjson": 100000, "pilote.beerjson": 0, "salle.beerjson": 100, "vide.beerjson": 0 }, "une valeur bizarre est laissée, jamais le reste ; hors bornes, elle y revient");
  const r = { ...REGLAGES_PAR_DEFAUT, sousFauxFond: { "salle.beerjson": 100, "pilote.beerjson": 0 } };
  assert.deepEqual(lireReglagesDuTexte(texteDesReglages(r)), r);
  assert.equal(texteDesReglages(r), texteDesReglages({ ...r, sousFauxFond: { "pilote.beerjson": 0, "salle.beerjson": 100 } }), "un même réglage, un même fichier");
});

test("faux fond : une valeur par matériel, rattachée au nom de son fichier ; une entrée sans matériel s'ignore", () => {
  assert.equal(fichierDuMateriel("materiel/salle.beerjson"), "salle.beerjson");
  const { reglages, cle } = changerSousFauxFond(REGLAGES_PAR_DEFAUT, "materiel/salle.beerjson", 100);
  assert.equal(cle, "sousFauxFond.salle.beerjson");
  assert.equal(volumeSousFauxFondDe(reglages, "materiel/salle.beerjson"), 100);
  assert.equal(volumeSousFauxFondDe(reglages, "materiel/pilote.beerjson"), null, "pas d'entrée");
  assert.equal(volumeSousFauxFondDe(changerSousFauxFond(reglages, "materiel/salle.beerjson", 0).reglages, "materiel/salle.beerjson"), 0, "0 est une entrée");
  assert.deepEqual(changerSousFauxFond(reglages, "materiel/salle.beerjson", null).reglages.sousFauxFond, {}, "supprimée");
  // Une entrée sans matériel ne change aucun calcul ; un matériel sans entrée compte 0.
  const r = brassin();
  const salle = MATERIELS_ESSAI[1]!;
  const ctx = (x: typeof reglages) => analyserRecette(r, contexteDesReglages(x, [salle], ["materiel/salle-10-hl.beerjson"])).calcul.volumes;
  assert.deepEqual(ctx({ ...REGLAGES_PAR_DEFAUT, sousFauxFond: { "autre.beerjson": 300 } }), ctx(REGLAGES_PAR_DEFAUT));
  assert.deepEqual(ctx({ ...REGLAGES_PAR_DEFAUT, sousFauxFond: { "salle-10-hl.beerjson": 0 } }), ctx(REGLAGES_PAR_DEFAUT));
  // Le contexte sans les chemins (un partage, les essais) : 0 partout.
  assert.deepEqual(analyserRecette(r, contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, sousFauxFond: { "salle-10-hl.beerjson": 50 } }, [salle])).calcul.volumes, ctx(REGLAGES_PAR_DEFAUT));
});

test("faux fond : il se fusionne clé par clé entre appareils, un matériel par clé", () => {
  const depart = changerSousFauxFond(REGLAGES_PAR_DEFAUT, "materiel/salle.beerjson", 100).reglages;
  // Le téléphone règle le pilote et retire la salle ; l'ordinateur change la couleur, pendant ce temps.
  const t1 = changerSousFauxFond(depart, "materiel/pilote.beerjson", 2);
  const t2 = changerSousFauxFond(t1.reglages, "materiel/salle.beerjson", null);
  const pc = changerReglage(changerSousFauxFond(depart, "materiel/cave.beerjson", 4).reglages, "couleur", "SRM").reglages;
  const fusion = fusionnerReglages(pc, t2.reglages, [t1.cle, t2.cle]);
  assert.deepEqual(fusion.sousFauxFond, { "cave.beerjson": 4, "pilote.beerjson": 2 });
  assert.equal(fusion.couleur, "SRM");
});

test("faux fond : la remarque des matériels déjà enregistrés apparaît et disparaît comme décidé", () => {
  assert.equal(REMARQUE_FAUX_FOND, "Vérifiez ces deux volumes : la perte ne compte plus que ce qui reste sous la sortie.");
  // Un matériel d'avant le ticket : aucune entrée dans les réglages, une perte.
  assert.equal(remarqueDuFauxFond({ entree: false, modifie: false, perte: 1 }), REMARQUE_FAUX_FOND);
  // Elle disparaît dès qu'on modifie l'un des deux champs, même si le volume reste à 0.
  assert.equal(remarqueDuFauxFond({ entree: false, modifie: true, perte: 2 }), null);
  // Une entrée (0 compris, écrite à l'enregistrement) : plus jamais.
  assert.equal(remarqueDuFauxFond({ entree: true, modifie: false, perte: 1 }), null);
  // Sans perte, rien à vérifier.
  assert.equal(remarqueDuFauxFond({ entree: false, modifie: false, perte: 0 }), null);
  const ecran = readFileSync(new URL("../pages/Materiel.tsx", import.meta.url), "utf8");
  assert.match(ecran, /remarqueDuFauxFond\(/, "la fiche du matériel l'affiche");
  assert.match(ecran, /Volume sous le faux fond \(L\)/);
  assert.match(ecran, /Perte de la cuve d’empâtage \(L\)/);
  assert.doesNotMatch(ecran, /Pertes sous faux fond/);
});

test("faux fond : l'onglet Empâtage dit que l'eau de rinçage est un maximum, et montre la densité à viser après filtration", () => {
  const r = brassin();
  const reglages = { ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI, sousFauxFond: { "salle.beerjson": 100 } };
  const salle = { ...MATERIELS_ESSAI[1]!, equipment_items: MATERIELS_ESSAI[1]!.equipment_items.map((e) => (e.form === "Mash Tun" ? { ...e, loss: { unit: "l" as const, value: 25 } } : e)) };
  const f = preparerFiche(r, contexteDesReglages(reglages, [salle], ["materiel/salle.beerjson"]));
  const lignes = f.empatage.volumes.map((l) => `${l.nom} · ${l.detail} : ${l.valeur}`.replace(/\u00a0/g, " "));
  assert.match(lignes.find((l) => l.startsWith("Eau d’empâtage"))!, /^Eau d’empâtage · 3,0 L\/kg × 115 kg, plus le faux fond et la perte : 470 L à \d+,\d °C$/);
  assert.ok(lignes.includes("Volume sous le faux fond · réglage du matériel, ressort avec le moût : 100 L"), lignes.join("\n"));
  assert.ok(lignes.includes("Perte de la cuve d’empâtage · réglage du matériel, reste dans la cuve : 25,0 L"), lignes.join("\n"));
  const rincage = f.empatage.volumes.find((l) => l.nom === "Eau de rinçage")!;
  assert.equal(rincage.detail.replace(/\u00a0/g, " "), "au plus : s’arrêter à la densité à viser après filtration");
  assert.ok(f.empatage.volumes.some((l) => l.nom === "Densité à viser après filtration"));
  assert.ok(!lignes.some((l) => /Pertes sous faux fond/.test(l)));
});
