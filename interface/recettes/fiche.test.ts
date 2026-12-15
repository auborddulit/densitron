// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { exemple, CONTEXTE_ESSAI, EAU_ESSAI, MATERIELS_ESSAI, PILOTE } from "./essais.ts";
import { filtrerEtTrier, formaterGrammes, formaterNombre, formaterPlato, libelleMoment, preparerCarte, preparerFiche, pourAjouterDepuisLaFiche, pourEcrireLaProposition, pourReprendreMonEau, MESSAGES_SANS_EAU, comparerMoments } from "./fiche.ts";
import { choisirMateriel } from "./reference.ts";
import { REGLAGES_PAR_DEFAUT, contexteDesReglages } from "./reglages.ts";
import { EAUX_DE_DEPART, lireTraitement } from "./traitement.ts";
import { analyserRecette } from "./analyse.ts";
import { finaliserEau } from "./reglages-eau.ts";

const NOMS = ["brewdog-punk-ipa-2007", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"];
// Les notes sont le texte libre de l’auteur de la recette : elles ne passent pas par nos formats.
const textes = (o: unknown): string => JSON.stringify(o, (k, v) => (k === "calcul" || k === "notes" ? undefined : v));

test("chaque fiche d'exemple se prépare sans valeur manquante ni nombre à l'anglaise", () => {
  for (const nom of NOMS) {
    const f = preparerFiche(exemple(nom), CONTEXTE_ESSAI);
    const t = textes(f);
    assert.ok(!/NaN|undefined|Infinity/.test(t), `${nom} : ${t.match(/.{40}(NaN|undefined|Infinity).{20}/)?.[0]}`);
    assert.ok(!/\d\.\d+[ \u00a0](°P|%|L|kg|g|mL|EBC|IBU)/.test(t), `${nom} : un nombre écrit avec un point`);
    // Le nom du matériel est, comme les notes, un texte libre.
    const nosFormats = MATERIELS_ESSAI.reduce((x, m) => x.replaceAll(m.name, ""), t);
    assert.ok(!/\d (°P|°C|%|L|kg|g|mL|min|EBC|IBU|mg\/L)\b/.test(nosFormats), `${nom} : une unité séparée de son nombre par une espace sécable`);
    assert.equal(f.tuiles.length, 5);
  }
});

test("la fiche de l'Oatmeal Stout : en-tête, chiffres en °P, parts des grains, houblons et leur amertume", () => {
  const f = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI);
  assert.match(f.meta, /BJCP 16B/);
  assert.match(f.meta, /Pilote 25 L/);
  assert.match(f.tuiles[0]!.valeur, /^\d+,\d\u00a0°P$/);
  const parts = f.recette.fermentescibles.reduce((s, l) => s + Number(l.part!.replace("\u00a0%", "").replace(",", ".")), 0);
  assert.ok(Math.abs(parts - 100) <= 3, `parts : ${parts}`);
  assert.match(f.recette.houblons[0]!.detail, /^Ébullition, 60\u00a0min · \d+\u00a0IBU$/);
  assert.ok(f.empatage.volumes.length === 8 && f.empatage.cuves.length === 1 && !f.empatage.cuves[0]!.includes("déborde"));
  assert.ok(f.eau && f.eau.verification.length === 6 && f.eau.aAjouter.length === 2);
  assert.equal(f.eau.verification.find((v) => v.ion === "Bicarbonates")!.plage, "selon le pH");
  // Eau d'exemple dure (calcium 92 mg/L, au-dessus du style) : sulfates et chlorures montent à 50 sans sel de calcium,
  // par le sel d'Epsom et le sel de table (décidé le 3 décembre 2026).
  for (const ion of ["Sulfates", "Chlorures"]) assert.equal(f.eau.verification.find((v) => v.ion === ion)!.etat, "ok", ion);
  assert.ok(!f.eau.aAjouter[0]!.lignes.some((l) => /Gypse|Chlorure de calcium/.test(l.nom)));
  assert.equal(f.eau.style.rangee, "Ale moyenne et foncée");
});

test("le matériel est le plus petit dont le fermenteur contient le lot", () => {
  const petite = exemple("oatmeal-stout"), grande = exemple("west-coast-ipa");
  grande.batch_size = { unit: "l", value: 1000 };
  assert.equal(choisirMateriel(petite, MATERIELS_ESSAI)!.name, "Pilote 25 L");
  assert.equal(choisirMateriel(grande, MATERIELS_ESSAI)!.name, "Salle de brassage 10 hL");
  // trop grand pour tout : le plus grand, et la fiche dit que les cuves débordent
  grande.batch_size = { unit: "l", value: 5000 };
  assert.ok(preparerFiche(grande, CONTEXTE_ESSAI).empatage.cuves.every((c) => c.includes("déborde")));
});

test("chaque moment d'ajout se dit en mots", () => {
  assert.equal(libelleMoment({ etape: "ebullition", minutesAvantFin: 60 }), "Ébullition, 60\u00a0min");
  assert.equal(libelleMoment({ etape: "ebullition", minutesAvantFin: 0 }), "Fin d’ébullition");
  assert.equal(libelleMoment({ etape: "hopstand", minutes: 20, temperature: 80 }), "Hopstand, 20\u00a0min à 80\u00a0°C");
  assert.equal(libelleMoment({ etape: "premier-mout" }), "Premier moût");
  assert.equal(libelleMoment({ etape: "fermentation", jours: 4, declencheur: { type: "densite", plato: 4.6 } }), "À cru, 4\u00a0jours, à 4,6\u00a0°P");
  assert.equal(libelleMoment({ etape: "fermentation", declencheur: { type: "jour", jour: 3 } }, "fermentescible"), "Fermentation, jour 3");
  assert.equal(libelleMoment({ etape: "infusion", minutes: 30 }, "fermentescible"), "Infusé 30\u00a0min avant l’ébullition");
  assert.equal(formaterPlato(13.66), "13,7\u00a0°P");
  assert.equal(formaterGrammes(0.4), "0,4\u00a0g");
  // une recette vide : le moteur rend -0,00003 °P ; l'écran dit « 0,0 », pas « -0,0 »
  assert.equal(formaterPlato(-0.00003), "0,0\u00a0°P");
  assert.equal(formaterNombre(-0, 0), "0");
  assert.equal(formaterNombre(-1.26, 1), "-1,3");
});

test("la liste se cherche par nom, style ou ingrédient, sans accents, et se trie par nom ou par style", () => {
  const liste = NOMS.map((fichier) => ({ fichier, recette: exemple(fichier) }));
  const noms = (l: typeof liste) => l.map((x) => x.fichier);
  assert.deepEqual(noms(filtrerEtTrier(liste, "OATMEAL", "nom")), ["oatmeal-stout"]);
  assert.ok(filtrerEtTrier(liste, "mosaic", "nom").length >= 1);
  const parStyle = filtrerEtTrier(liste, "", "style").map((x) => x.recette.style?.name ?? "");
  assert.deepEqual(parStyle, [...parStyle].sort((a, b) => a.localeCompare(b, "fr")));
  const c = preparerCarte(exemple("west-coast-ipa"));
  assert.match(c.chiffres, /^\d+,\d\u00a0°P · \d+,\d\u00a0% · \d+\u00a0IBU$/);
  assert.match(c.teinte, /^#[0-9a-f]{6}$/i);
});

test("sans matériel ni eau choisis, rien n'est inventé : la fiche dit ce qui manque (décidé le 3 décembre 2026)", () => {
  const r = exemple("oatmeal-stout");
  delete r.ingredients.water_additions;
  const vide = contexteDesReglages(REGLAGES_PAR_DEFAUT, []);
  const sans = preparerFiche(r, vide);
  assert.equal(sans.empatage.sansMateriel, true);
  assert.deepEqual(sans.empatage.volumes, []);
  assert.deepEqual(sans.empatage.cuves, []);
  assert.equal(sans.eau, null);
  assert.equal(sans.sansEau, MESSAGES_SANS_EAU.materiel);
  assert.doesNotMatch(sans.meta, /Pilote|Salle de brassage/);
  // Avec votre matériel mais sans eau : les volumes se calculent, l'eau non, et l'écran dit où la choisir.
  const sansEau = preparerFiche(r, contexteDesReglages(REGLAGES_PAR_DEFAUT, [PILOTE]));
  assert.equal(sansEau.empatage.sansMateriel, false);
  assert.equal(sansEau.eau, null);
  assert.equal(sansEau.sansEau, MESSAGES_SANS_EAU.eau);
  assert.match(sansEau.sansEau!, /Réglages › Votre eau/);
  // Avec votre eau : tout se calcule, et plus aucun message.
  const complet = preparerFiche(r, contexteDesReglages({ ...REGLAGES_PAR_DEFAUT, eau: EAU_ESSAI }, [PILOTE]));
  assert.notEqual(complet.eau, null);
  assert.equal(complet.sansEau, null);
});

test("les eaux toujours proposées n'ont plus d'eau d'exemple : l'osmosée seule, générique", () => {
  assert.deepEqual(EAUX_DE_DEPART.map((e) => e.nom), ["Eau osmosée"]);
  assert.equal(choisirMateriel(exemple("oatmeal-stout")), null, "sans matériel passé, aucun n'est choisi");
});

test("eau : les sels écrits dans la recette se disent comme tels, et Densitron propose les siens quand ils ne vont pas à votre eau", () => {
  // La West Coast IPA d'exemple écrit 4 g de gypse et 2 g de chlorure de calcium, prévus pour une autre eau.
  const r = exemple("west-coast-ipa");
  const f = preparerFiche(r, CONTEXTE_ESSAI);
  assert.equal(f.eau!.origine, "recette");
  assert.deepEqual(f.eau!.aAjouter[0]!.lignes.map((l) => l.nom), ["Gypse", "Chlorure de calcium"]);
  assert.ok(f.eau!.verification.some((x) => x.etat === "hors") || !f.eau!.phJuste, "avec l'eau d'essai, ces sels ne conviennent pas");
  const p = f.eau!.proposition!;
  assert.ok(p, "une proposition calculée pour votre eau");
  assert.ok(p.aAjouter[0]!.lignes.some((l) => /Acide/.test(l.nom)), "l'acide coché dans les produits est proposé");
  const ph = Number(p.ph.replace(",", "."));
  assert.ok(ph >= 5.2 && ph <= 5.6, `pH proposé ${p.ph}`);
  // Une recette sans sels écrits : c'est le calcul, sans proposition à côté.
  const calcule = preparerFiche(exemple("cascade-pale-ale"), CONTEXTE_ESSAI);
  assert.equal(calcule.eau!.origine, "calcul");
  assert.equal(calcule.eau!.proposition, null);
});

test("eau : un ion déjà trop haut dans votre eau se signale, aucun sel ne le faisant baisser ; le tableau écrit les symboles", () => {
  const f = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI);
  assert.equal(f.eau!.remarques.length, 1);
  assert.match(f.eau!.remarques[0]!, /^Calcium : votre eau en contient déjà 92 mg\/L.*eau osmosée/);
  assert.deepEqual(f.eau!.verification.map((v) => v.symbole), ["Ca", "Mg", "Na", "SO₄", "Cl", "HCO₃"]);
  assert.deepEqual(preparerFiche(exemple("cascade-pale-ale"), CONTEXTE_ESSAI).eau!.remarques, []);
});

test("eau : le curseur du goût se place au rapport visé ; un autre goût change les sels proposés", () => {
  const r = exemple("cascade-pale-ale");
  const style = preparerFiche(r, CONTEXTE_ESSAI).eau!;
  assert.equal(style.rapport.suitLeStyle, true);
  const amer = preparerFiche(r, { ...CONTEXTE_ESSAI, eauAuto: true, rapport: 4 }).eau!;
  assert.equal(amer.rapport.vise, 4);
  assert.equal(amer.rapport.libelle, "Très amer");
  assert.equal(amer.rapport.suitLeStyle, false);
  assert.ok(amer.rapport.position > style.rapport.position);
  assert.notDeepEqual(amer.aAjouter, style.aAjouter, "les sels suivent le goût");
});

test("la recherche regarde aussi les levures et les divers (ticket n° 53)", () => {
  const liste = NOMS.map((fichier) => ({ fichier, recette: exemple(fichier) }));
  const noms = (l: typeof liste) => l.map((x) => x.fichier);
  assert.deepEqual(noms(filtrerEtTrier(liste, "US-05", "nom")), ["cascade-pale-ale", "west-coast-ipa"]);
  assert.deepEqual(noms(filtrerEtTrier(liste, "s-04", "nom")), ["oatmeal-stout"]);
  assert.deepEqual(noms(filtrerEtTrier(liste, "irish moss", "nom")), ["oatmeal-stout"]);
  assert.deepEqual(noms(filtrerEtTrier(liste, "Whirlfloc", "nom")), ["west-coast-ipa"]);
  // une recette sans levure ni divers se cherche comme avant
  const sans = exemple("oatmeal-stout");
  delete (sans.ingredients as { culture_additions?: unknown }).culture_additions;
  delete (sans.ingredients as { miscellaneous_additions?: unknown }).miscellaneous_additions;
  assert.equal(filtrerEtTrier([{ fichier: "x", recette: sans }], "oatmeal", "nom").length, 1);
});

test("la couleur des malts suit l'unité réglée sur la fiche (ticket n° 53)", () => {
  const ebc = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI).recette.fermentescibles;
  assert.match(ebc[0]!.detail, /^6\u00a0EBC/);
  const srm = preparerFiche(exemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, uniteCouleur: "SRM" }).recette.fermentescibles;
  // 6 EBC = 3 SRM ; 1 300 EBC = 660 SRM
  assert.match(srm[0]!.detail, /^3\u00a0SRM/);
  assert.match(srm[4]!.detail, /^660\u00a0SRM/);
  assert.ok(srm.every((l) => !l.detail.includes("EBC")), JSON.stringify(srm.map((l) => l.detail)));
});

test("le nuancier a sa légende, comme le prototype : le plus clair, la recette, le plus foncé (ticket n° 53)", () => {
  const ebc = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI).nuancier.legende;
  assert.deepEqual(ebc, { debut: "4\u00a0EBC", recette: "68\u00a0EBC", fin: "110\u00a0EBC+" });
  const srm = preparerFiche(exemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, uniteCouleur: "SRM" }).nuancier.legende;
  assert.deepEqual(srm, { debut: "2\u00a0SRM", recette: "34\u00a0SRM", fin: "56\u00a0SRM+" });
});

test("fiche : sous chaque chiffre, la plage du style, pour que la couleur ne porte pas seule l'information (décidé le 3 décembre 2026)", () => {
  const t = Object.fromEntries(preparerFiche(exemple("west-coast-ipa"), CONTEXTE_ESSAI).tuiles.map((x) => [x.titre, x]));
  assert.deepEqual(t.Amertume, { titre: "Amertume", valeur: "34 IBU", hors: true, style: "40 à 70 IBU" });
  assert.equal(t.DI!.style, "13,8 à 17,1 °P");
  assert.equal(t.Alcool!.style, "5,5 à 7,5 %");
  // La couleur suit l'unité choisie.
  const srm = Object.fromEntries(preparerFiche(exemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, uniteCouleur: "SRM" }).tuiles.map((x) => [x.titre, x]));
  assert.match(srm.Couleur!.style!, /SRM$/);
  // Sans style reconnu, pas de plage à écrire.
  const sansStyle = exemple("west-coast-ipa");
  delete (sansStyle as { style?: unknown }).style;
  assert.ok(preparerFiche(sansStyle, CONTEXTE_ESSAI).tuiles.every((x) => x.style === undefined && !x.hors));
});

test("fiche : les houblons dans l'ordre du brassage (double IPA : 30 min avant 10 min, cru du jour 3 avant le jour 13)", () => {
  const h = preparerFiche(exemple("double-ipa-mandarina"), CONTEXTE_ESSAI).recette.houblons.map((x) => x.detail.split(" · ")[0]);
  assert.deepEqual(h, ["Ébullition, 30 min", "Ébullition, 10 min", "À cru, jour 3", "À cru, jour 13"]);
  const ordre = [
    { etape: "conditionnement" }, { etape: "fermentation", declencheur: { type: "densite", plato: 4 } }, { etape: "fermentation", declencheur: { type: "jour", jour: 2 } },
    { etape: "hopstand", minutes: 20, temperature: 80 }, { etape: "ebullition", minutesAvantFin: 0 }, { etape: "ebullition", minutesAvantFin: 60 },
    { etape: "premier-mout" }, { etape: "infusion", minutes: 10 }, { etape: "empatage" },
  ] as const;
  assert.deepEqual([...ordre].sort(comparerMoments).map((m) => m.etape), ["empatage", "infusion", "premier-mout", "ebullition", "ebullition", "hopstand", "fermentation", "fermentation", "conditionnement"]);
  assert.deepEqual([...ordre].sort(comparerMoments).filter((m) => m.etape === "ebullition").map((m) => (m as { minutesAvantFin: number }).minutesAvantFin), [60, 0]);
});

test("fiche : chaque malt a sa pastille de couleur, la même teinte que celle de la liste", () => {
  const ferm = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI).recette.fermentescibles;
  assert.ok(ferm.length > 1);
  for (const l of ferm) assert.match(l.teinte ?? "", /^#[0-9a-f]{6}$/i, l.nom);
  assert.notEqual(ferm[0]!.teinte, ferm.at(-1)!.teinte, "un malt pâle et un malt torréfié n'ont pas la même teinte");
});

// ── Le calcium minimum ────────────────────────────────────────────────────────────────────────────────────────────
const EAU_DOUCE = { nom: "Douce", source: "Eau d’essai, fictive.", ions: { ca: 12, mg: 1, na: 3, so4: 6, cl: 1, hco3: 38 } };
const CONTEXTE_DOUX = { ...CONTEXTE_ESSAI, eauParDefaut: EAU_DOUCE };

test("eau : quand le calcium minimum fait sortir un ion de la plage du style, l'onglet Eau le signale, et seulement alors", () => {
  // Oatmeal stout : le style demande 50 à 75 mg/L de calcium ; un minimum de 100 l'en fait sortir.
  const a50 = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_DOUX).eau!;
  assert.deepEqual(a50.remarques, []);
  assert.doesNotMatch(a50.style.source, /minimum de/);
  // À l'arrondi des pesées près (le dixième de gramme).
  const a100 = preparerFiche(exemple("oatmeal-stout"), { ...CONTEXTE_DOUX, calciumMinimum: 100 }).eau!;
  assert.equal(a100.verification[0]!.etat, "hors");
  assert.ok(a100.remarques.some((r) => /^Calcium : (99|100|101)\smg\/L après traitement, plus que le style ne demande \(50 à 75\smg\/L\)\. Le calcium minimum de vos réglages \(100\smg\/L\) l’y amène/.test(r)), a100.remarques.join(" | "));
  assert.match(a100.style.source, /calcium minimum de 100\smg\/L/i);
  // Une plage large (pale ale : calcium 50 à 150, sulfates 100 à 400) : à 100 comme à 150, rien ne sort, rien n'est signalé.
  for (const calciumMinimum of [100, 150]) assert.deepEqual(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, calciumMinimum }).eau!.remarques, []);
  // NEIPA (calcium et chlorures de 50 à 100) : à 150, calcium et chlorures sortent et sont signalés, pas les sulfates.
  const neipa = preparerFiche(exemple("mosaic-smash-neipa"), { ...CONTEXTE_DOUX, calciumMinimum: 150 }).eau!;
  assert.deepEqual(neipa.remarques.map((r) => r.split(" :")[0]), ["Calcium", "Chlorures"]);
  assert.match(neipa.remarques[1]!, /^Chlorures : \d+\smg\/L après traitement.*calcium minimum de vos réglages \(150\smg\/L\)/);
  // Un ion déjà trop haut dans votre eau garde sa remarque à lui, sans accuser le minimum.
  const dure = preparerFiche(exemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, calciumMinimum: 100 }).eau!;
  assert.equal(dure.remarques.filter((r) => /^Calcium/.test(r)).length, 1);
  assert.match(dure.remarques.find((r) => /^Calcium/.test(r))!, /votre eau en contient déjà 92/);
});

test("eau : une recette en production garde ses quantités enregistrées, quel que soit le calcium minimum", () => {
  // Enregistrée avec un minimum de 50 : ses sels sont écrits dans le fichier.
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_DOUX);
  const a50 = preparerFiche(enregistree, CONTEXTE_DOUX).eau!;
  const a100 = preparerFiche(enregistree, { ...CONTEXTE_DOUX, calciumMinimum: 100 }).eau!;
  assert.equal(a100.origine, "recette");
  assert.deepEqual(a100.aAjouter, a50.aAjouter);
  assert.deepEqual(a100.remarques, [], "des sels écrits ne sont pas ceux du minimum : rien à lui reprocher");
  assert.deepEqual(lireTraitement(enregistree), analyserRecette(enregistree, { ...CONTEXTE_DOUX, calciumMinimum: 100 }).eau!.traitement);
});

test("eau : quand les produits cochés ne mènent pas au calcium minimum, l'onglet Eau le dit, et dit pourquoi", () => {
  // Aucun sel de calcium coché : le calcium reste celui de votre eau.
  const sans = preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, calciumMinimum: 100, produits: { epsom: true, sel: true, lactique: true } }).eau!;
  assert.equal(sans.remarques.length, 1);
  assert.match(sans.remarques[0]!, /^Calcium : 12\smg\/L après traitement, sous le minimum de vos réglages \(100\smg\/L\)\. Aucun sel de calcium n’est coché : cochez le gypse ou le chlorure de calcium dans Réglages › Produits pour l’eau\.$/);
  // Un goût très malté et un minimum de 150 : les chlorures butent sur le plafond du livre avant.
  const plafond = preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, calciumMinimum: 150, eauAuto: true, rapport: 0.25 }).eau!;
  const dit = plafond.remarques.filter((r) => /sous le minimum/.test(r));
  assert.equal(dit.length, 1, plafond.remarques.join(" | "));
  assert.match(dit[0]!, /^Calcium : 1[34]\d\smg\/L après traitement, sous le minimum de vos réglages \(150\smg\/L\)\. Le calcul s’arrête aux plafonds de « Water » \(sulfates 500\smg\/L, chlorures 200\smg\/L\), qu’il ne dépasse jamais\.$/);
  assert.ok(Number(plafond.verification[4]!.traitee) <= 201, "les chlorures restent sous le plafond");
  // Atteint à l'arrondi des pesées près, à 50, ou avec des sels écrits dans la recette : rien de tel.
  const rien = (f: ReturnType<typeof preparerFiche>) => assert.ok(!f.eau!.remarques.some((r) => /sous le minimum/.test(r)), f.eau!.remarques.join(" | "));
  for (const nom of ["cascade-pale-ale", "oatmeal-stout", "mosaic-smash-neipa"]) for (const calciumMinimum of [100, 150]) rien(preparerFiche(exemple(nom), { ...CONTEXTE_DOUX, calciumMinimum }));
  rien(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, produits: { epsom: true, sel: true, lactique: true } }));
  rien(preparerFiche(finaliserEau(exemple("oatmeal-stout"), { auto: true, rapport: null }, CONTEXTE_DOUX), { ...CONTEXTE_DOUX, calciumMinimum: 150 }));
});

// ── Bière finie (ticket n° 57) ──────────────────────────────────────────────────────────────────────────────────────
const avecPertesAuFermenteur = (pertes: number | null) => ({
  ...PILOTE,
  name: "Pilote, pertes au fermenteur",
  equipment_items: PILOTE.equipment_items.map((e) => (e.form === "Fermenter" ? { ...e, loss: { unit: "l" as const, value: pertes ?? 0 } } : e)),
});
const biereFinie = (f: ReturnType<typeof preparerFiche>) => f.fermentation.volumes.find((l) => l.nom === "Bière finie (à conditionner)");

test("bière finie : 1,5 L de pertes au fermenteur, une recette de 20 L, elle affiche 18,5 L", () => {
  const r = exemple("cascade-pale-ale");
  assert.equal(r.batch_size.value, 20);
  const ligne = biereFinie(preparerFiche(r, { ...CONTEXTE_ESSAI, materiels: [avecPertesAuFermenteur(1.5)] }));
  assert.ok(ligne, "la ligne est à l'onglet Fermentation");
  assert.equal(ligne.valeur, "18,5 L");
  assert.match(ligne.detail, /1,5 L de pertes/);
});

test("bière finie : sans pertes saisies, la ligne affiche le volume en fermenteur", () => {
  const r = exemple("cascade-pale-ale");
  assert.equal(biereFinie(preparerFiche(r, { ...CONTEXTE_ESSAI, materiels: [avecPertesAuFermenteur(0)] }))?.valeur, "20,0 L");
  assert.equal(biereFinie(preparerFiche(r, { eauParDefaut: EAU_ESSAI }))?.valeur, "20,0 L", "sans matériel non plus, aucune perte n'est comptée");
});

// Relevé sur main avant le ticket n° 57 : le matériel des essais (pertes au fermenteur de 0,5 L), votre eau d'essai.
// Depuis le ticket n° 38, la densité d'avant ébullition a sa propre ligne, avec les mêmes chiffres ; seule celle de la
// West Coast IPA a changé (12,9 °P avec son dextrose, 11,9 °P sans), c'est ce que le ticket a décidé.
// Depuis le ticket n° 105, la perte de 1 L du pilote passe du rinçage à l'empâtage (1 L de plus à empâter, une eau un
// peu moins chaude, 1 L de moins à rincer), et la cuve a deux lignes : le volume sous le faux fond (0 L, sans réglage)
// et la perte. Les densités, l'avant ébullition et le volume final ne bougent pas.
const CHIFFRES_AVANT_57: Record<string, { meta: string; tuiles: string[]; volumes: string[] }> = {
  "brewdog-punk-ipa-2007": {
    meta: "American IPA (BJCP 21A) · 20,0 L · rendement 82 % · Pilote 25 L",
    tuiles: ["16,7 °P", "4,4 °P", "6,7 %", "49 IBU", "8 EBC"],
    volumes: ["Eau d’empâtage : 16,9 L à 70,8 °C", "Absorption du grain : 5,3 L", "Volume sous le faux fond : 0,0 L", "Perte de la cuve d’empâtage : 1,0 L", "Eau de rinçage : 14,5 L à 78 °C", "Avant ébullition : 25,1 L", "Densité à viser après filtration : 13,5 °P", "Volume final : 20,0 L · 16,7 °P"],
  },
  "cascade-pale-ale": {
    meta: "American Pale Ale (BJCP 18B) · 20,0 L · rendement 72 % · Pilote 25 L",
    tuiles: ["13,3 °P", "2,6 °P", "5,7 %", "37 IBU", "15 EBC"],
    volumes: ["Eau d’empâtage : 15,6 L à 71,9 °C", "Absorption du grain : 4,9 L", "Volume sous le faux fond : 0,0 L", "Perte de la cuve d’empâtage : 1,0 L", "Eau de rinçage : 15,4 L à 78 °C", "Avant ébullition : 25,1 L", "Densité à viser après filtration : 10,7 °P", "Volume final : 20,0 L · 13,3 °P"],
  },
  "double-ipa-mandarina": {
    meta: "Double IPA (BJCP 22A) · 22,0 L · rendement 75 % · Pilote 25 L",
    tuiles: ["19,0 °P", "4,4 °P", "8,0 %", "100 IBU", "14 EBC"],
    volumes: ["Eau d’empâtage : 23,2 L à 73,1 °C", "Absorption du grain : 7,4 L", "Volume sous le faux fond : 0,0 L", "Perte de la cuve d’empâtage : 1,0 L", "Eau de rinçage : 12,4 L à 78 °C", "Avant ébullition : 27,2 L", "Densité à viser après filtration : 15,6 °P", "Volume final : 22,0 L · 19,0 °P"],
  },
  "mosaic-smash-neipa": {
    meta: "New England IPA (BJCP 21C) · 21,0 L · rendement 65 % · Pilote 25 L",
    tuiles: ["13,5 °P", "2,8 °P", "5,7 %", "44 IBU", "11 EBC"],
    volumes: ["Eau d’empâtage : 17,9 L à 73,1 °C", "Absorption du grain : 5,6 L", "Volume sous le faux fond : 0,0 L", "Perte de la cuve d’empâtage : 1,0 L", "Eau de rinçage : 14,8 L à 78 °C", "Avant ébullition : 26,1 L", "Densité à viser après filtration : 10,9 °P", "Volume final : 21,0 L · 13,5 °P"],
  },
  "oatmeal-stout": {
    meta: "Oatmeal Stout (BJCP 16B) · 20,0 L · rendement 70 % · Pilote 25 L",
    tuiles: ["13,2 °P", "3,4 °P", "5,3 %", "28 IBU", "68 EBC"],
    volumes: ["Eau d’empâtage : 16,3 L à 73,0 °C", "Absorption du grain : 5,1 L", "Volume sous le faux fond : 0,0 L", "Perte de la cuve d’empâtage : 1,0 L", "Eau de rinçage : 14,9 L à 78 °C", "Avant ébullition : 25,1 L", "Densité à viser après filtration : 10,7 °P", "Volume final : 20,0 L · 13,2 °P"],
  },
  "west-coast-ipa": {
    meta: "American IPA (BJCP 21A) · 20,0 L · rendement 72 % · Pilote 25 L",
    tuiles: ["15,9 °P", "3,2 °P", "6,9 %", "34 IBU", "16 EBC"],
    volumes: ["Eau d’empâtage : 17,3 L à 68,5 °C", "Absorption du grain : 5,4 L", "Volume sous le faux fond : 0,0 L", "Perte de la cuve d’empâtage : 1,0 L", "Eau de rinçage : 14,2 L à 78 °C", "Avant ébullition : 25,1 L", "Densité à viser après filtration : 11,9 °P", "Volume final : 20,0 L · 15,9 °P"],
  },
};

test("bière finie : les volumes, densités et amertumes des recettes existantes ne changent pas", () => {
  for (const [nom, avant] of Object.entries(CHIFFRES_AVANT_57)) {
    const f = preparerFiche(exemple(nom), CONTEXTE_ESSAI);
    assert.equal(f.meta, avant.meta, `${nom} : volume et rendement`);
    assert.deepEqual(f.tuiles.map((t) => t.valeur), avant.tuiles, `${nom} : densités, alcool, amertume, couleur`);
    assert.deepEqual(f.empatage.volumes.map((l) => `${l.nom} : ${l.valeur}`), avant.volumes, `${nom} : volumes`);
  }
});

test("eau : une recette importée sans plages de style se range d'après ses chiffres, et l'onglet Eau le dit (ticket n° 51)", () => {
  const phrase = /d’après les chiffres de la recette elle-même/;
  const maison = exemple("cascade-pale-ale");
  maison.style = { name: "Bière de la maison", category: "Maison", style_guide: "", type: "beer" };
  const f = preparerFiche(maison, CONTEXTE_ESSAI);
  assert.ok(f.eau!.remarques.some((x) => /^Le style « Bière de la maison » ne donne pas ses plages/.test(x) && phrase.test(x)), f.eau!.remarques.join("\n"));
  const sansStyle = exemple("cascade-pale-ale");
  delete sansStyle.style;
  assert.ok(preparerFiche(sansStyle, CONTEXTE_ESSAI).eau!.remarques.some((x) => /^Sans style/.test(x) && phrase.test(x)));
  // un style connu, nommé par le livre ou non : rien à dire
  for (const nom of ["cascade-pale-ale", "mosaic-smash-neipa"]) assert.ok(!preparerFiche(exemple(nom), CONTEXTE_ESSAI).eau!.remarques.some((x) => phrase.test(x)), nom);
});

// ── Densité à viser après filtration (ticket n° 38) ─────────────────────────────────────────────────────────────────
const LIGNE_FILTRATION = "Densité à viser après filtration";
const ligneFiltration = (f: ReturnType<typeof preparerFiche>) => f.empatage.volumes.find((l) => l.nom === LIGNE_FILTRATION);
const ligneAvant = (f: ReturnType<typeof preparerFiche>) => f.empatage.volumes.find((l) => l.nom === "Avant ébullition");
/** La West Coast IPA, son dextrose au début de l'ébullition, ou sans lui. */
function ipa(sucre: boolean) {
  const r = exemple("west-coast-ipa");
  r.ingredients.fermentable_additions = r.ingredients.fermentable_additions.flatMap((f) => (f.type !== "sugar" ? [f] : sucre ? [{ ...f, timing: { use: "add_to_boil" as const, time: { unit: "min" as const, value: 60 } } }] : []));
  return r;
}

test("empâtage : la densité à viser après filtration a sa ligne et sa phrase, le volume d'avant ébullition garde la sienne", () => {
  const f = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI);
  assert.deepEqual(ligneFiltration(f), { nom: LIGNE_FILTRATION, detail: "Sans les sucres ajoutés à l’ébullition", valeur: "10,7\u00a0°P" });
  assert.equal(ligneAvant(f)?.valeur, "25,1\u00a0L");
  assert.deepEqual(f.empatage.volumes.map((l) => l.nom).slice(-3), ["Avant ébullition", LIGNE_FILTRATION, "Volume final"]);
});

test("empâtage : avec un sucre au début de l'ébullition ou sans lui, la même densité après filtration ; la DI compte le sucre", () => {
  const avec = preparerFiche(ipa(true), CONTEXTE_ESSAI), sans = preparerFiche(ipa(false), CONTEXTE_ESSAI);
  assert.equal(ligneFiltration(avec)?.valeur, "11,9\u00a0°P");
  assert.deepEqual(ligneFiltration(avec), ligneFiltration(sans));
  assert.deepEqual(ligneAvant(avec), ligneAvant(sans));
  assert.equal(avec.tuiles[0]!.valeur, "15,9\u00a0°P");
  assert.notEqual(sans.tuiles[0]!.valeur, avec.tuiles[0]!.valeur);
});

test("empâtage : une recette tout en extraits, sans maische, n'affiche pas la densité à viser après filtration", () => {
  const r = exemple("west-coast-ipa");
  r.ingredients.fermentable_additions = r.ingredients.fermentable_additions.map((f) => (f.type === "grain" ? { ...f, type: "dry extract" as const, timing: { use: "add_to_boil" as const, time: { unit: "min" as const, value: 60 } } } : f));
  const f = preparerFiche(r, CONTEXTE_ESSAI);
  assert.equal(ligneFiltration(f), undefined);
  assert.ok(ligneAvant(f), "le volume d'avant ébullition reste affiché");
  assert.ok(!/NaN|undefined|Infinity/.test(textes(f.empatage)), textes(f.empatage));
  assert.match(f.tuiles[0]!.valeur, /^\d+,\d\u00a0°P$/);
});

// Relevé sur main avant le ticket n° 38, avec le matériel des essais : densité d'avant ébullition, DI et DF, en °P.
// La West Coast IPA est la seule qui porte un sucre (du dextrose, au début de l'ébullition) : sa densité d'avant
// ébullition valait 12,857899 avec lui ; le ticket la veut sans lui, celle de la même recette sans son dextrose.
const DENSITES_AVANT_38: Record<string, [avantEbullition: number, di: number, df: number]> = {
  "brewdog-punk-ipa-2007": [13.487114, 16.720181, 4.363324],
  "cascade-pale-ale": [10.721018, 13.323348, 2.624682],
  "double-ipa-mandarina": [15.565954, 18.984630, 4.395375],
  "mosaic-smash-neipa": [10.926793, 13.472082, 2.793741],
  "oatmeal-stout": [10.651460, 13.237714, 3.421975],
  "west-coast-ipa": [11.949500, 15.948960, 3.166381],
};

test("densité après filtration : les densités d'avant ébullition, DI et DF des recettes d'exemple ne changent pas", () => {
  assert.deepEqual(Object.keys(DENSITES_AVANT_38), NOMS);
  for (const [nom, [avant, di, df]] of Object.entries(DENSITES_AVANT_38)) {
    const d = preparerFiche(exemple(nom), CONTEXTE_ESSAI).calcul.densites;
    assert.ok(Math.abs(d.avantEbullition! - avant) < 1e-6, `${nom} : avant ébullition ${d.avantEbullition} contre ${avant}`);
    assert.ok(Math.abs(d.di - di) < 1e-6, `${nom} : DI ${d.di} contre ${di}`);
    assert.ok(Math.abs(d.df - df) < 1e-6, `${nom} : DF ${d.df} contre ${df}`);
  }
  // Sans son dextrose, la West Coast IPA donnait déjà cette densité d'avant ébullition sur main.
  assert.ok(Math.abs(preparerFiche(ipa(false), CONTEXTE_ESSAI).calcul.densites.avantEbullition! - 11.949500) < 1e-6);
});

// ── Les quatre phrases du prototype, et les sels d'un autre jour (ticket n° 52) ──────────────────────────────────────
const TOUT_DANS_LES_PLAGES = "Tout est dans les plages du style ✓";

test("eau : « Tout est dans les plages du style ✓ » quand chaque ion y est, et seulement alors", () => {
  // Eau dure : le calcium de l'Oatmeal Stout est déjà trop haut, la phrase ne vient pas.
  const dure = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI).eau!;
  assert.ok(dure.verification.some((v) => v.etat !== "ok"));
  assert.equal(dure.bilan, null);
  // Eau douce, sels calculés : tout est dans les plages.
  const douce = preparerFiche(exemple("cascade-pale-ale"), CONTEXTE_DOUX).eau!;
  assert.ok(douce.verification.every((v) => v.etat === "ok"), douce.verification.map((v) => `${v.symbole} ${v.etat}`).join(", "));
  assert.equal(douce.bilan, TOUT_DANS_LES_PLAGES);
  for (const nom of NOMS) for (const contexte of [CONTEXTE_ESSAI, CONTEXTE_DOUX]) {
    const w = preparerFiche(exemple(nom), contexte).eau!;
    assert.equal(w.bilan, w.verification.every((v) => v.etat === "ok") ? TOUT_DANS_LES_PLAGES : null, nom);
  }
});

test("eau : sans aucun produit coché, l'onglet Eau dit d'aller les cocher dans les Réglages", () => {
  const phrase = "Aucun produit coché : dites ce que vous avez dans Réglages › Produits pour l’eau.";
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, produits: {} }).eau!.aucunProduit, phrase);
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, produits: { gypse: false, lactique: false } }).eau!.aucunProduit, phrase);
  // Un seul produit coché, sel ou acide, suffit ; sans réglage, ceux par défaut le sont.
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, produits: { lactique: true } }).eau!.aucunProduit, null);
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, produits: { gypse: true } }).eau!.aucunProduit, null);
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), CONTEXTE_DOUX).eau!.aucunProduit, null);
});

test("eau : une eau de rinçage encore trop alcaline se signale, au-delà de 50 mg/L en CaCO₃", () => {
  // Eau dure et aucun acide coché : rien ne neutralise les bicarbonates du rinçage.
  const sansAcide = preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_ESSAI, produits: { gypse: true, chlorure: true, epsom: true, sel: true } }).eau!;
  assert.match(sansAcide.rincageAlcalin ?? "", /^eau de rinçage encore trop alcaline \(\d+\smg\/L\)$/);
  // L'acide coché la neutralise ; une eau douce n'en a pas besoin.
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), CONTEXTE_ESSAI).eau!.rincageAlcalin, null);
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_DOUX, produits: { gypse: true, chlorure: true } }).eau!.rincageAlcalin, null);
});

test("eau : « Ce que demande le style » dit pourquoi ce profil d'eau", () => {
  // Un style que le livre nomme dans une seule rangée.
  const livre = preparerFiche(exemple("oatmeal-stout"), CONTEXTE_ESSAI).eau!.style;
  assert.deepEqual([livre.pour, livre.raison, livre.deuxRangees], ["Oatmeal Stout", ", comme le classe le livre", null]);
  // Deux rangées, une claire et une foncée : une courte phrase dit que le profil suit la couleur de la recette.
  const stout = exemple("oatmeal-stout");
  stout.style = { ...stout.style!, name: "American Stout", category_number: 20, style_letter: "B" };
  const deux = preparerFiche(stout, CONTEXTE_ESSAI).eau!.style;
  assert.equal(deux.raison, ", comme le classe le livre");
  assert.match(deux.deuxRangees ?? "", /^Le livre range ce style dans deux rangées, une claire et une foncée : le profil suit la couleur de la recette \(\d+\sEBC\)\.$/);
  assert.match(preparerFiche(stout, { ...CONTEXTE_ESSAI, uniteCouleur: "SRM" }).eau!.style.deuxRangees ?? "", /\(\d+\sSRM\)\.$/);
  // Un style que le livre ne nomme pas : le milieu de ses plages.
  const neipa = preparerFiche(exemple("mosaic-smash-neipa"), CONTEXTE_ESSAI).eau!.style;
  assert.deepEqual([neipa.raison, neipa.deuxRangees], [", d’après le milieu des plages du style", null]);
  // Sans plages de style, ou sans style : les chiffres de la recette.
  const sansStyle = exemple("cascade-pale-ale");
  delete sansStyle.style;
  const s = preparerFiche(sansStyle, CONTEXTE_ESSAI).eau!.style;
  assert.equal(s.pour, "Sans style");
  assert.match(s.raison, /^, d’après sa densité, son amertume et sa couleur \(\d+\sEBC\)$/);
});

test("eau : une recette enregistrée, puis le calcium minimum monté, signale l'écart et montre la nouvelle proposition", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_DOUX);
  // Les sels conviennent encore : rien n'est signalé.
  assert.equal(preparerFiche(enregistree, CONTEXTE_DOUX).eau!.proposition, null);
  const a100 = preparerFiche(enregistree, { ...CONTEXTE_DOUX, calciumMinimum: 100 }).eau!;
  const p = a100.proposition!;
  assert.ok(p, "l'écart se signale");
  assert.equal(p.appuyee, false, "les sels d'hier restent dans les plages du style");
  assert.match(p.texte, /^Les sels de la recette ne sont plus ceux que Densitron proposerait aujourd’hui/);
  assert.notDeepEqual(p.aAjouter, a100.aAjouter, "la proposition du jour, à côté des sels écrits");
  assert.deepEqual(a100.aAjouter, preparerFiche(enregistree, CONTEXTE_DOUX).eau!.aAjouter, "la fiche garde les sels écrits");
  // Une fois enregistrée avec les réglages du jour, plus rien.
  const recalculee = finaliserEau(enregistree, { auto: true, rapport: null }, { ...CONTEXTE_DOUX, calciumMinimum: 100 });
  assert.equal(preparerFiche(recalculee, { ...CONTEXTE_DOUX, calciumMinimum: 100 }).eau!.proposition, null);
});

test("eau : chaque recette enregistrée avec les réglages du jour ne signale rien", () => {
  for (const nom of NOMS) for (const contexte of [CONTEXTE_ESSAI, CONTEXTE_DOUX, { ...CONTEXTE_DOUX, calciumMinimum: 120 }]) {
    const r = finaliserEau(exemple(nom), { auto: true, rapport: null }, contexte);
    assert.equal(preparerFiche(r, contexte).eau!.proposition, null, nom);
  }
});

test("eau : des sels réglés à la main ou écrits ailleurs se signalent dès qu'ils diffèrent à l'arrondi affiché", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_DOUX);
  const traitement = lireTraitement(enregistree)!;
  const sel = Object.keys(traitement.empatage)[0]!;
  const nom = preparerFiche(enregistree, CONTEXTE_DOUX).eau!.aAjouter[0]!.lignes[0]!.nom;
  /** Le fichier, sel d'empâtage changé de `ecart` grammes, comme l'écrirait un autre logiciel. */
  const changee = (ecart: number) => {
    const r = structuredClone(enregistree);
    const d = r.ingredients.miscellaneous_additions!.find((m) => m.name === nom)!;
    d.amount = { ...d.amount, value: (d.amount as { value: number }).value + ecart } as typeof d.amount;
    return r;
  };
  assert.ok(sel);
  // 0,04 g de plus : invisible à l'arrondi affiché (le dixième de gramme), rien ne se signale.
  assert.equal(preparerFiche(changee(0.04), CONTEXTE_DOUX).eau!.proposition, null);
  // Un gramme de plus : l'écart se voit, la proposition s'affiche.
  assert.ok(preparerFiche(changee(1), CONTEXTE_DOUX).eau!.proposition);
  // Des sels qui sortent des plages du style : la remarque est plus appuyée.
  const ipa = preparerFiche(exemple("west-coast-ipa"), CONTEXTE_ESSAI).eau!.proposition!;
  assert.equal(ipa.appuyee, true);
  assert.match(ipa.texte, /^Avec votre eau, les sels de la recette sortent des plages du style/);
});

test("eau : la fiche dit comment écrire la proposition, et une recette en production passe par une nouvelle version", () => {
  assert.equal(pourEcrireLaProposition({ libelle: "Modifier", action: "modifier" }),
    "Pour l’écrire dans la recette : Modifier, puis Enregistrer. Réglée à la main : Modifier › Eau › « Revenir au calcul automatique ».");
  assert.equal(pourEcrireLaProposition({ libelle: "Créer la version 3", action: "version" }),
    "La recette est en production, figée : le recalcul passe par une nouvelle version (Créer la version 3 › Eau).");
});

// ── Une recette calculée pour une autre eau que la vôtre (ticket n° 85) ──────────────────────────────────────────────
/** Votre eau, changée dans les Réglages après l'enregistrement : une autre analyse, fictive. */
const EAU_NOUVELLE = { nom: "Robinet · Mont-Fictif (00000)", source: "Eau d’essai, fictive.", ions: { ca: 40, mg: 5, na: 9, so4: 20, cl: 15, hco3: 110 } };

test("eau : une recette enregistrée, puis votre eau changée dans les Réglages, le dit en nommant l'eau du fichier", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_ESSAI);
  // Encore votre eau : rien.
  assert.equal(preparerFiche(enregistree, CONTEXTE_ESSAI).eau!.autreEau, null);
  // Votre eau a changé : la fiche nomme l'eau du fichier, et celle des Réglages.
  const apres = preparerFiche(enregistree, { ...CONTEXTE_ESSAI, eauParDefaut: EAU_NOUVELLE }).eau!;
  assert.equal(apres.autreEau,
    "Cette recette est calculée pour « Robinet · Val-Claire (00000) », l’eau écrite dans son fichier, et non pour votre eau des Réglages (« Robinet · Mont-Fictif (00000) »).");
  // La recette ne change pas seule : elle garde son eau et ses sels.
  assert.equal(apres.depart.nom, EAU_ESSAI.nom);
  assert.deepEqual(apres.aAjouter, preparerFiche(enregistree, CONTEXTE_ESSAI).eau!.aAjouter);
});

test("eau : une eau du même nom que la vôtre, mais d'une autre analyse, se signale : les ions comptent, pas le nom", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_ESSAI);
  const memeNom = { ...EAU_ESSAI, ions: { ...EAU_ESSAI.ions, hco3: 180 } };
  assert.equal(preparerFiche(enregistree, { ...CONTEXTE_ESSAI, eauParDefaut: memeNom }).eau!.autreEau,
    "Cette recette est calculée pour « Robinet · Val-Claire (00000) », l’analyse écrite dans son fichier, qui n’est plus celle de votre eau des Réglages.");
  // Le même profil sous un autre nom n'est pas une autre eau.
  const autreNom = { ...EAU_ESSAI, nom: "Mon robinet" };
  assert.equal(preparerFiche(enregistree, { ...CONTEXTE_ESSAI, eauParDefaut: autreNom }).eau!.autreEau, null);
});

test("eau : un écart invisible à l'arrondi affiché ne se signale pas ; sans votre eau, rien non plus", () => {
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_ESSAI);
  const presque = { ...EAU_ESSAI, ions: { ...EAU_ESSAI.ions, ca: 92.3, hco3: 267.8 } };
  assert.equal(preparerFiche(enregistree, { ...CONTEXTE_ESSAI, eauParDefaut: presque }).eau!.autreEau, null);
  const visible = { ...EAU_ESSAI, ions: { ...EAU_ESSAI.ions, ca: 93 } };
  assert.ok(preparerFiche(enregistree, { ...CONTEXTE_ESSAI, eauParDefaut: visible }).eau!.autreEau);
  // Sans votre eau dans les Réglages : la recette calcule avec la sienne, sans remarque.
  const sans = preparerFiche(enregistree, { ...CONTEXTE_ESSAI, eauParDefaut: null }).eau!;
  assert.equal(sans.depart.nom, EAU_ESSAI.nom);
  assert.equal(sans.autreEau, null);
  // Une recette sans eau écrite prend la vôtre : rien à dire.
  assert.equal(preparerFiche(exemple("cascade-pale-ale"), { ...CONTEXTE_ESSAI, eauParDefaut: EAU_NOUVELLE }).eau!.autreEau, null);
});

test("eau : comment reprendre votre eau, recette en production comprise", () => {
  assert.equal(pourReprendreMonEau({ libelle: "Modifier", action: "modifier" }), "Pour la reprendre : Modifier › Eau › « Reprendre mon eau ».");
  assert.equal(pourReprendreMonEau({ libelle: "Créer la version 3", action: "version" }),
    "La recette est en production, figée : reprendre votre eau passe par une nouvelle version (Créer la version 3 › Eau › « Reprendre mon eau »).");
});

test("« Ajouter » des balles de riz depuis la fiche ouvre l'éditeur, ou la version suivante en production ; rien pour une archive (ticket n° 104)", () => {
  assert.equal(pourAjouterDepuisLaFiche({ statut: "brouillon", modifier: { libelle: "Modifier", action: "modifier" } }),
    "« Ajouter » ouvre l’éditeur avec les balles de riz : rien n’est enregistré avant « Enregistrer ».");
  assert.equal(pourAjouterDepuisLaFiche({ statut: "test", modifier: { libelle: "Modifier", action: "modifier" } }),
    "« Ajouter » ouvre l’éditeur avec les balles de riz : rien n’est enregistré avant « Enregistrer ».");
  assert.equal(pourAjouterDepuisLaFiche({ statut: "production", modifier: { libelle: "Créer la version 3", action: "version" } }),
    "La recette est en production, figée : « Ajouter » les met dans une nouvelle version (Créer la version 3), qui ne s’enregistre qu’avec « Enregistrer ».");
  assert.equal(pourAjouterDepuisLaFiche({ statut: "archivee", modifier: { libelle: "Modifier", action: "modifier" } }), null);
});
