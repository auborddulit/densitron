// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { DIVERS, FERMENTESCIBLES, HOUBLONS } from "./catalogue.ts";
import { ajouterDivers, ajouterFermentescible, ajouterHoublon, changerGenreFermentescible, changerMomentDivers, changerMomentFermentescible, changerMomentHoublon, changerNom, changerQuantiteDivers, changerQuantiteFermentescible, changerRendement, changerStyle, changerVolume, recetteVide } from "./edition.ts";
import { GENRES_FERMENTESCIBLE, LIBELLES_GENRE, ajoutDeBallesDeRiz, choixMoments, decrireEntree, effetAjout, fleche, generalDeplieALOuverture, momentChoisi, preparerEditeur, retrait } from "./editeur.ts";
import { exemple, stoutTropFonce, CONTEXTE_ESSAI } from "./essais.ts";
import { contexteEau, finaliserEau, passerALaMain, reglagesParDefaut } from "./reglages-eau.ts";
import { formaterNombre, preparerFiche } from "./fiche.ts";
import { verifierAvantEnregistrement } from "./fichiers.ts";
import { analyserRecette } from "./analyse.ts";
import type { RecetteBeerJson } from "./beerjson.ts";
import { lireTraitement } from "./traitement.ts";

test("l'éditeur de l'Oatmeal Stout : chiffres, général, lignes et levure", () => {
  const ed = preparerEditeur(exemple("oatmeal-stout"), CONTEXTE_ESSAI);
  assert.deepEqual(ed.tuiles.map((t) => t.titre), ["DI\u00a0°P", "DF\u00a0°P", "Alcool\u00a0%", "IBU", "EBC"]);
  // les cinq chiffres de l'Oatmeal Stout sont dans son style ; les valeurs sont des nombres seuls, pour tenir sur un téléphone
  assert.deepEqual(ed.tuiles.map((t) => [t.valeur.match(/^-?\d+(,\d)?$/) !== null, t.hors]), [[true, false], [true, false], [true, false], [true, false], [true, false]]);
  assert.equal(ed.tuiles[4]!.valeur, "68");
  // avec plus d'orge torréfiée (82 EBC), la couleur passe au-dessus du style, et elle seule
  assert.deepEqual(preparerEditeur(stoutTropFonce(), CONTEXTE_ESSAI).tuiles.map((t) => t.hors), [false, false, false, false, true]);
  assert.deepEqual(ed.general, { nom: "Oatmeal Stout", style: "16B", volume: 20, rendement: 70, ebullition: 60, materiel: "Pilote 25 L, choisi d’après le volume", resume: "Oatmeal Stout · 16B · 20\u00a0L · 70\u00a0% · 60\u00a0min" });
  assert.equal(ed.fermentescibles.length, 5);
  assert.deepEqual(ed.fermentescibles[0], { nom: "Maris Otter Pale", detail: "6 EBC · 75 %", texte: "6 EBC · 75 % · Empâté", ouvrable: true, genre: "grain", quantite: 3.8, unite: "kg", moment: { etape: "empatage" }, choix: ["empatage"] });
  // le crystal et les torréfiés peuvent s'infuser
  assert.deepEqual(ed.fermentescibles[2]!.choix, ["empatage", "infusion"]);
  assert.match(ed.houblons[0]!.ibu, /^\d+ IBU$/);
  assert.equal(ed.levure?.nom, "SafAle S-04 · Fermentis");
  assert.match(ed.levure!.detail, /15 à 20 °C/);
  // plus rien à signaler sur l'exemple ; le stout trop foncé garde son signalement « Hors style »
  assert.deepEqual(ed.resume, []);
  assert.deepEqual(preparerEditeur(stoutTropFonce(), CONTEXTE_ESSAI).resume.filter((x) => x.niveau === "info"), [{ niveau: "info", texte: "1 signalement" }]);
});

test("changer de moment garde ce qui vaut encore, et prend des valeurs habituelles sinon", () => {
  const eb = { etape: "ebullition" as const, minutesAvantFin: 15 };
  assert.equal(momentChoisi("ebullition", eb, "houblon"), eb);
  assert.deepEqual(momentChoisi("hopstand", eb, "houblon"), { etape: "hopstand", minutes: 20, temperature: 80 });
  assert.deepEqual(momentChoisi("fermentation", eb, "houblon"), { etape: "fermentation", jours: 4 });
  assert.deepEqual(momentChoisi("fermentation", eb, "fermentescible"), { etape: "fermentation", declencheur: { type: "jour", jour: 3 } });
  assert.deepEqual(choixMoments("fermentescible", { name: "Sucre blanc", type: "sugar", amount: { unit: "kg", value: 1 } } as never), ["ebullition", "fermentation", "conditionnement"]);
});

test("un sucre passé en fermentation puis ramené à « Ébullition » est à 15 minutes ; un houblon ou un divers reste à 10", () => {
  const fermentation = momentChoisi("fermentation", { etape: "ebullition", minutesAvantFin: 15 }, "fermentescible", "sugar");
  assert.deepEqual(momentChoisi("ebullition", fermentation, "fermentescible", "sugar"), { etape: "ebullition", minutesAvantFin: 15 });
  // depuis le conditionnement aussi
  assert.deepEqual(momentChoisi("ebullition", { etape: "conditionnement" }, "fermentescible", "sugar"), { etape: "ebullition", minutesAvantFin: 15 });
  // les autres ingrédients gardent 10, les autres fermentescibles aussi
  assert.deepEqual(momentChoisi("ebullition", { etape: "fermentation", jours: 4 }, "houblon"), { etape: "ebullition", minutesAvantFin: 10 });
  assert.deepEqual(momentChoisi("ebullition", { etape: "fermentation" }, "divers"), { etape: "ebullition", minutesAvantFin: 10 });
  for (const genre of ["honey", "extract", "dry extract", "fruit", "juice", "other"] as const) {
    assert.deepEqual(momentChoisi("ebullition", fermentation, "fermentescible", genre), { etape: "ebullition", minutesAvantFin: 10 }, genre);
  }
  // le même moment ne change rien : un sucre à 10 minutes y reste
  const dix = { etape: "ebullition" as const, minutesAvantFin: 10 };
  assert.equal(momentChoisi("ebullition", dix, "fermentescible", "sugar"), dix);
  // dans la recette : le sucre du catalogue, passé en fermentation puis ramené à l'ébullition
  const r = ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Sucre blanc")!, 0.3)(exemple("oatmeal-stout"));
  let x = r;
  const ligne = () => preparerEditeur(x, CONTEXTE_ESSAI).fermentescibles.at(-1)!;
  const i = x.ingredients.fermentable_additions.length - 1;
  x = changerMomentFermentescible(i, momentChoisi("fermentation", ligne().moment, "fermentescible", ligne().genre))(x);
  assert.equal(ligne().moment.etape, "fermentation");
  x = changerMomentFermentescible(i, momentChoisi("ebullition", ligne().moment, "fermentescible", ligne().genre))(x);
  assert.deepEqual(ligne().moment, { etape: "ebullition", minutesAvantFin: 15 });
});

test("avant d'ajouter, l'éditeur dit ce que l'ajout change et les alertes qu'il ferait apparaître", () => {
  const r = exemple("oatmeal-stout");
  const effet = effetAjout(r, ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Crystal 60L")!, 1));
  assert.ok(effet.changements.some((c) => c.startsWith("DI ")), effet.changements.join(" | "));
  assert.ok(effet.changements.some((c) => c.startsWith("couleur ")));
  // 1 kg de crystal : trop de crystal au total, et au-dessus de son propre taux conseillé (15 %) ; la couleur, déjà hors style, n'est pas nouvelle
  assert.ok(["crystal", "malt-max"].every((x) => effet.nouvelles.some((a) => a.regle === x)));
  assert.ok(!effet.nouvelles.some((a) => a.sujet === "Couleur"));
  const rien = effetAjout(recetteVide(), ajouterHoublon(HOUBLONS[0]!, 0.0001));
  assert.deepEqual(rien.changements, []);
});

test("le catalogue se décrit en une ligne", () => {
  assert.equal(decrireEntree({ quoi: "fermentescible", entree: FERMENTESCIBLES.find((f) => f.name === "Malt de blé")! }), "4 EBC · rendement 83 % · 70 % au plus");
  assert.equal(decrireEntree({ quoi: "houblon", entree: HOUBLONS.find((h) => h.name === "Saaz")! }), "3,5 % d’acides alpha · Tchéquie");
});

test("un malt au rendement estimé le dit dans le choix, et rien ne s'en ajoute à la recette (ticket n° 8)", () => {
  const estime = FERMENTESCIBLES.find((f) => f.rendementEstime)!;
  assert.ok(estime, "le catalogue en a");
  const texte = decrireEntree({ quoi: "fermentescible", entree: estime });
  assert.match(texte, new RegExp(`· rendement estimé ${String(Math.round(estime.yield.fine_grind.value))}\u00a0% ·`));
  const sans = FERMENTESCIBLES.find((f) => f.name === "Malt de blé")!;
  assert.doesNotMatch(decrireEntree({ quoi: "fermentescible", entree: sans }), /estimé/);
  const r = ajouterFermentescible(estime, 1)(recetteVide());
  const ajout = r.ingredients.fermentable_additions.at(-1)!;
  assert.equal(ajout.name, estime.name);
  assert.ok(!JSON.stringify(r).includes("stim"), "aucune mention dans le fichier recette");
  assert.ok(!("rendementEstime" in ajout));
  assert.deepEqual(Object.keys(ajout).filter((k) => !["amount", "color", "grain_group", "name", "timing", "type", "yield"].includes(k)), [], "rien que des champs de BeerJSON");
});

test("la couleur des malts suit l'unité réglée dans l'éditeur et le catalogue (ticket n° 53)", () => {
  const ed = preparerEditeur(exemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, uniteCouleur: "SRM" });
  assert.equal(ed.fermentescibles[0]!.detail, "3\u00a0SRM · 75\u00a0%");
  assert.ok(ed.fermentescibles.every((f) => !f.texte.includes("EBC")));
  const ble = { quoi: "fermentescible", entree: FERMENTESCIBLES.find((f) => f.name === "Malt de blé")! } as const;
  assert.equal(decrireEntree(ble, "SRM"), "2\u00a0SRM · rendement 83\u00a0% · 70\u00a0% au plus");
  assert.equal(decrireEntree(ble, "EBC"), "4\u00a0EBC · rendement 83\u00a0% · 70\u00a0% au plus");
});

test("premier moût et houblon à l'empâtage : l'explication donne les parts des réglages (ticket n° 53)", () => {
  // les parts par défaut
  assert.deepEqual(preparerEditeur(exemple("oatmeal-stout"), CONTEXTE_ESSAI).explications, {
    premierMout: "Dans la chaudière dès le rinçage : il bout toute l’ébullition, amertume majorée de 10\u00a0%.",
    houblonEmpatage: "Dans la maische : amertume réduite à 20\u00a0% de celle d’une ébullition entière.",
  });
  // des parts réglées autrement
  const reglages = { methode: "Tinseth" as const, couleur: "Morey" as const, premierMout: 5, houblonEmpatage: 15 };
  const ed = preparerEditeur(exemple("oatmeal-stout"), { ...CONTEXTE_ESSAI, reglages });
  assert.match(ed.explications.premierMout, /majorée de 5\u00a0%\.$/);
  assert.match(ed.explications.houblonEmpatage, /réduite à 15\u00a0% de celle/);
});

test("l'éditeur prépare l'empâtage et l'eau à modifier ; les sels écrits ne s'affichent pas parmi les divers", () => {
  const r = exemple("oatmeal-stout");
  const ed = preparerEditeur(r, CONTEXTE_ESSAI);
  assert.deepEqual(ed.empatage!.paliers.map((p) => [p.nom, p.type, p.temperature, p.duree]), [["Saccharification", "infusion", 67, 60], ["Mash-out", "temperature", 76, 10]]);
  assert.match(ed.empatage!.paliers[0]!.consigne, /^Empâter avec /);
  assert.equal(ed.eau!.auto, true);
  assert.equal(ed.eau!.depart.choix, "Robinet · Val-Claire (00000)");
  assert.deepEqual(ed.eau!.manuel.map((m) => m.ou), ["empatage", "rincage"]);
  assert.ok(ed.eau!.manuel[0]!.sels.some((s) => s.sel === "gypse"));
  // à la main : le traitement est écrit dans la recette, mais l'onglet Recette ne le montre pas en divers
  const main = passerALaMain(reglagesParDefaut(r), CONTEXTE_ESSAI)(r);
  const ed2 = preparerEditeur(main, contexteEau({ auto: false, rapport: null }, CONTEXTE_ESSAI));
  assert.equal(ed2.eau!.auto, false);
  assert.deepEqual(ed2.divers.map((d) => d.nom), ed.divers.map((d) => d.nom));
  assert.ok(ed2.eau!.manuel[0]!.acide > 0);
});

// ── « Général » replié, lignes d'un bord à l'autre, croix (ticket n° 31, décidé le 4 décembre 2026) ───────────────────
test("« Général » se résume en une ligne : nom, code du style, volume, rendement, ébullition, au format français", () => {
  const stout = exemple("oatmeal-stout");
  const resume = (...m: ((r: typeof stout) => typeof stout)[]) => preparerEditeur(m.reduce((r, f) => f(r), stout), CONTEXTE_ESSAI).general.resume;
  assert.equal(resume(), "Oatmeal Stout · 16B · 20\u00a0L · 70\u00a0% · 60\u00a0min");
  // la virgule française, et les décimales seulement quand il y en a
  assert.equal(resume(changerVolume(20.5), changerRendement(72.5)), "Oatmeal Stout · 16B · 20,5\u00a0L · 72,5\u00a0% · 60\u00a0min");
  // sans style, sans nom : la ligne ne garde que ce qui existe
  assert.equal(resume(changerStyle(null)), "Oatmeal Stout · 20\u00a0L · 70\u00a0% · 60\u00a0min");
  assert.equal(resume(changerNom("  ")), "16B · 20\u00a0L · 70\u00a0% · 60\u00a0min");
});

test("« Général » s'ouvre replié, sauf pour une recette nouvelle ou sans nom", () => {
  assert.equal(generalDeplieALOuverture("Oatmeal Stout", false), false);
  assert.equal(generalDeplieALOuverture("Nouvelle recette", true), true);
  assert.equal(generalDeplieALOuverture("", false), true);
  assert.equal(generalDeplieALOuverture("   ", false), true);
});

test("le petit texte d'une ligne : ce qu'est l'ingrédient, puis son moment quand la ligne peut s'ouvrir", () => {
  const stout = exemple("oatmeal-stout");
  const ed = preparerEditeur(stout, CONTEXTE_ESSAI);
  // un malt de base n'a pas le choix du moment, mais sa ligne s'ouvre sur son genre (ticket n° 39) : elle dit « Empâté »
  assert.deepEqual([ed.fermentescibles[0]!.texte, ed.fermentescibles[0]!.ouvrable, ed.fermentescibles[0]!.choix], ["6\u00a0EBC · 75\u00a0% · Empâté", true, ["empatage"]]);
  // un crystal peut s'infuser : sa ligne dit son moment et s'ouvre
  const crystal = ed.fermentescibles[2]!;
  assert.equal(crystal.ouvrable, true);
  assert.equal(crystal.texte, `${crystal.detail} · Empâté`);
  assert.match(crystal.texte, /^\d+\u00a0EBC · \d+\u00a0% · Empâté$/);
  const infuse = preparerEditeur(changerMomentFermentescible(2, { etape: "infusion", minutes: 30 })(stout), CONTEXTE_ESSAI).fermentescibles[2]!;
  assert.match(infuse.texte, / · Infusé 30\u00a0min$/);
  // un houblon s'ouvre toujours : moment, puis amertume
  const h = ed.houblons[0]!;
  assert.equal(h.ouvrable, true);
  assert.equal(h.texte, `Ébullition, 60\u00a0min · ${h.ibu}`);
  const cru = preparerEditeur(changerMomentHoublon(0, { etape: "fermentation", jours: 4 })(stout), CONTEXTE_ESSAI).houblons[0]!;
  assert.equal(cru.texte, "À cru, 4\u00a0jours");
  // la flèche qui termine le petit texte d'une ligne qui s'ouvre
  assert.deepEqual([fleche(false), fleche(true)], ["▾", "▴"]);
});

test("retirer un malt puis « Annuler » : il revient à sa place, avec sa quantité et son moment", () => {
  const stout = changerMomentFermentescible(2, { etape: "infusion", minutes: 25 })(exemple("oatmeal-stout"));
  const avant = preparerEditeur(stout, CONTEXTE_ESSAI).fermentescibles;
  const r = retrait(stout, "fermentescible", 2)!;
  assert.equal(r.annonce, `${avant[2]!.nom} retiré`);
  assert.equal(r.remis, `${avant[2]!.nom} remis`);
  const sans = r.retirer(stout);
  assert.deepEqual(preparerEditeur(sans, CONTEXTE_ESSAI).fermentescibles.map((f) => f.nom), avant.filter((_, i) => i !== 2).map((f) => f.nom));
  // l'annulation rend la recette telle qu'elle était, au fichier près
  assert.deepEqual(r.annuler(sans), stout);
  // une autre saisie faite entre-temps se garde
  const apres = preparerEditeur(r.annuler(changerQuantiteFermentescible(0, 4.2)(sans)), CONTEXTE_ESSAI).fermentescibles;
  assert.deepEqual(apres.map((f) => f.nom), avant.map((f) => f.nom));
  assert.equal(apres[0]!.quantite, 4.2);
  assert.deepEqual([apres[2]!.quantite, apres[2]!.moment], [avant[2]!.quantite, { etape: "infusion", minutes: 25 }]);
});

test("retirer un houblon puis « Annuler » : il revient à sa place, avec ses grammes, ses acides alpha et son hopstand", () => {
  const depart = ajouterHoublon(HOUBLONS.find((h) => h.name === "Cascade")!, 30)(exemple("oatmeal-stout"));
  const stout = changerMomentHoublon(0, { etape: "hopstand", minutes: 20, temperature: 80 })(depart);
  const avant = preparerEditeur(stout, CONTEXTE_ESSAI).houblons;
  assert.ok(avant.length >= 2);
  const r = retrait(stout, "houblon", 0)!;
  assert.equal(r.annonce, `${avant[0]!.nom} retiré`);
  const sans = r.retirer(stout);
  // l'étape de hopstand part avec son seul houblon
  assert.equal(sans.boil?.boil_steps?.some((s) => /hopstand/i.test(s.name)), false);
  assert.deepEqual(r.annuler(sans), stout);
  const apres = preparerEditeur(r.annuler(sans), CONTEXTE_ESSAI).houblons;
  assert.deepEqual(apres.map((h) => [h.nom, h.grammes, h.alpha, h.moment]), avant.map((h) => [h.nom, h.grammes, h.alpha, h.moment]));
  // rien à retirer hors de la liste
  assert.equal(retrait(stout, "houblon", 12), null);
});

// ── Un divers tient en une ligne, comme un malt (ticket n° 32, décidé le 4 décembre 2026) ─────────────────────────────
/** Le même divers, sans moment d'ajout. */
const sansMoment = (i: number) => (r: ReturnType<typeof exemple>): ReturnType<typeof exemple> => {
  const x = structuredClone(r);
  delete x.ingredients.miscellaneous_additions![i]!.timing;
  return x;
};

test("le petit texte d'un divers : son moment, puis son genre ; un divers sans moment le dit", () => {
  const stout = exemple("oatmeal-stout");
  const [mousse] = preparerEditeur(stout, CONTEXTE_ESSAI).divers;
  assert.deepEqual(
    { nom: mousse!.nom, texte: mousse!.texte, ouvrable: mousse!.ouvrable, quantite: mousse!.quantite, unite: mousse!.unite, moment: mousse!.moment },
    { nom: "Irish Moss", texte: "Ébullition, 15 min · clarifiant", ouvrable: true, quantite: 5, unite: "g", moment: { etape: "ebullition", minutesAvantFin: 15 } },
  );
  // en fermentation, le jour de l'ajout ; au conditionnement, le moment seul
  const ferm = changerMomentDivers(0, { etape: "fermentation", declencheur: { type: "jour", jour: 3 } })(stout);
  assert.equal(preparerEditeur(ferm, CONTEXTE_ESSAI).divers[0]!.texte, "Fermentation, jour 3 · clarifiant");
  assert.equal(preparerEditeur(changerMomentDivers(0, { etape: "conditionnement" })(stout), CONTEXTE_ESSAI).divers[0]!.texte, "Conditionnement · clarifiant");
  // sans moment : la ligne s'ouvre quand même, sur « Donner un moment »
  const sans = preparerEditeur(sansMoment(0)(stout), CONTEXTE_ESSAI).divers[0]!;
  assert.deepEqual([sans.texte, sans.ouvrable, sans.moment], ["Sans moment · clarifiant", true, null]);
  // le genre suit le type du divers
  const vanille = ajouterDivers({ ...DIVERS.find((d) => d.type === "flavor")!, moment: "conditionnement" }, 10)(stout);
  const v = preparerEditeur(vanille, CONTEXTE_ESSAI).divers.at(-1)!;
  assert.equal(v.texte, "Conditionnement · arôme");
});

test("retirer un divers puis « Annuler » : il revient à sa place, avec sa quantité et son moment", () => {
  const stout = ajouterDivers({ ...DIVERS.find((d) => d.type === "spice")!, moment: "fermentation" }, 12)(changerQuantiteDivers(0, 7.5)(exemple("oatmeal-stout")));
  const avant = preparerEditeur(stout, CONTEXTE_ESSAI).divers;
  assert.equal(avant.length, 2);
  const r = retrait(stout, "divers", avant[0]!.indice)!;
  assert.equal(r.annonce, "Irish Moss retiré");
  assert.equal(r.remis, "Irish Moss remis");
  const sans = r.retirer(stout);
  assert.deepEqual(preparerEditeur(sans, CONTEXTE_ESSAI).divers.map((d) => d.nom), [avant[1]!.nom]);
  assert.deepEqual(r.annuler(sans), stout);
  const apres = preparerEditeur(r.annuler(sans), CONTEXTE_ESSAI).divers;
  assert.deepEqual(apres.map((d) => [d.nom, d.quantite, d.unite, d.moment]), avant.map((d) => [d.nom, d.quantite, d.unite, d.moment]));
  assert.deepEqual(apres[0]!.moment, { etape: "ebullition", minutesAvantFin: 15 });
  assert.equal(apres[0]!.quantite, 7.5);
  // le second divers, retiré puis remis, reprend son jour de fermentation
  const r2 = retrait(stout, "divers", avant[1]!.indice)!;
  assert.deepEqual(r2.annuler(r2.retirer(stout)), stout);
  // rien à retirer hors de la liste
  assert.equal(retrait(stout, "divers", 12), null);
});

test("à la main, retirer puis « Annuler » laisse les sels du rinçage au rinçage (ticket n° 45)", () => {
  const brut = exemple("oatmeal-stout");
  const main = passerALaMain(reglagesParDefaut(brut), CONTEXTE_ESSAI)(brut);
  const eau = lireTraitement(main)!;
  assert.ok(Object.values(eau.rincage).some((g) => g! > 0) && eau.acideRincage > 0, "des sels et de l'acide au rinçage");
  const irish = main.ingredients.miscellaneous_additions!.findIndex((d) => d.name === "Irish Moss");
  const selDuRincage = main.ingredients.miscellaneous_additions!.findIndex((d) => d.timing?.use === "add_to_mash" && d.timing.step !== undefined);
  assert.ok(selDuRincage >= 0);
  for (const [quoi, i, nom] of [["fermentescible", 2, "un malt"], ["houblon", 1, "un houblon"], ["divers", irish, "un divers"], ["divers", selDuRincage, "un sel du rinçage"]] as const) {
    const r = retrait(main, quoi, i)!;
    const sans = r.retirer(main);
    if (i !== selDuRincage) assert.deepEqual(lireTraitement(sans), eau, `retirer ${nom} : les sels restent où ils étaient`);
    const remis = r.annuler(sans);
    assert.deepEqual(lireTraitement(remis), eau, `retirer ${nom} puis « Annuler » : les sels restent où ils étaient`);
    const sels = (x: typeof main) => x.ingredients.miscellaneous_additions!.map((d) => (d.type === "water agent" ? d : d.name));
    assert.deepEqual(sels(remis), sels(main), `retirer ${nom} puis « Annuler » : chaque sel revient à son rang, avec son renvoi`);
  }
});

test("« Annuler » remet aussi un divers sans moment, et suit les sels écrits de l'eau, absents de la liste", () => {
  const stout = sansMoment(0)(exemple("oatmeal-stout"));
  const r = retrait(stout, "divers", 0)!;
  const remis = r.annuler(r.retirer(stout));
  // retirer réécrit les étapes d'ébullition (comme toute modification) : le divers, lui, revient tel quel
  assert.deepEqual(remis.ingredients.miscellaneous_additions, stout.ingredients.miscellaneous_additions);
  assert.equal(remis.ingredients.miscellaneous_additions![0]!.timing, undefined);
  assert.deepEqual(preparerEditeur(remis, CONTEXTE_ESSAI).divers, preparerEditeur(stout, CONTEXTE_ESSAI).divers);
  // à la main, les sels sont des divers de la recette, absents de la liste : une ligne retire le divers de son rang dans le fichier
  const brut = exemple("oatmeal-stout");
  const ctx = contexteEau({ auto: false, rapport: null }, CONTEXTE_ESSAI);
  const main = ajouterDivers({ ...DIVERS.find((d) => d.type === "spice")!, moment: "ebullition" }, 12)(passerALaMain(reglagesParDefaut(brut), CONTEXTE_ESSAI)(brut));
  const lignes = preparerEditeur(main, ctx).divers;
  assert.equal(lignes.length, 2);
  const epice = lignes[1]!;
  assert.ok(epice.indice > 1, "des sels sont écrits entre les deux divers");
  const r2 = retrait(main, "divers", epice.indice)!;
  assert.equal(r2.annonce, `${epice.nom} retiré`);
  const sans = r2.retirer(main);
  assert.deepEqual(preparerEditeur(sans, ctx).divers.map((d) => d.nom), ["Irish Moss"]);
  assert.deepEqual(r2.annuler(sans).ingredients.miscellaneous_additions!.map((d) => d.name), main.ingredients.miscellaneous_additions!.map((d) => d.name));
  assert.deepEqual(preparerEditeur(r2.annuler(sans), ctx).divers, lignes);
});

test("changer la quantité d'un divers mesuré en cuillères écrit des millilitres, avec le chiffre saisi (ticket n° 55)", () => {
  const stout = exemple("oatmeal-stout");
  stout.ingredients.miscellaneous_additions![0]!.amount = { unit: "tsp", value: 2 };
  // même sans conversion à l'ouverture, la ligne dit des millilitres, et le chiffre saisi s'écrit tel quel
  const avant = preparerEditeur(stout, CONTEXTE_ESSAI).divers[0]!;
  assert.deepEqual([Math.round(avant.quantite * 10) / 10, avant.unite], [9.9, "mL"]);
  const apres = changerQuantiteDivers(0, 15)(stout);
  assert.deepEqual(apres.ingredients.miscellaneous_additions![0]!.amount, { unit: "ml", value: 15 });
  const ligne = preparerEditeur(apres, CONTEXTE_ESSAI).divers[0]!;
  assert.deepEqual([ligne.quantite, ligne.unite], [15, "mL"]);
  // une masse en onces s'écrit en grammes, avec le chiffre saisi
  stout.ingredients.miscellaneous_additions![0]!.amount = { unit: "oz", value: 1 };
  assert.deepEqual(changerQuantiteDivers(0, 30)(stout).ingredients.miscellaneous_additions![0]!.amount, { unit: "g", value: 30 });
});

test("la ligne ouverte d'un fermentescible montre son genre, et les genres qu'on peut lui donner (ticket n° 39)", () => {
  const stout = exemple("oatmeal-stout");
  const ed = preparerEditeur(stout, CONTEXTE_ESSAI);
  assert.deepEqual(GENRES_FERMENTESCIBLE.map((g) => LIBELLES_GENRE[g]), ["Grain", "Flocons et autres", "Sucre", "Extrait liquide", "Extrait sec", "Miel", "Fruit", "Jus"]);
  // toute ligne s'ouvre, même celle d'un malt de base : c'est là que le genre se change
  assert.deepEqual(ed.fermentescibles.map((f) => [f.ouvrable, f.genre]), stout.ingredients.fermentable_additions.map(() => [true, "grain"]));
  // un grain devenu sucre : les moments d'un sucre, et son moment dans le petit texte
  const sucre = preparerEditeur(changerGenreFermentescible(0, "sugar")(stout), CONTEXTE_ESSAI).fermentescibles[0]!;
  assert.equal(sucre.genre, "sugar");
  assert.deepEqual(sucre.choix, ["ebullition", "fermentation", "conditionnement"]);
  assert.deepEqual(sucre.moment, { etape: "ebullition", minutesAvantFin: 15 });
  assert.match(sucre.texte, / · Ébullition, 15 min$/);
});

// ── Les sels recalculés à l'ouverture (ticket n° 52) ──────────────────────────────────────────────────────────────
test("l'éditeur dit quand il a recalculé les sels pour l'eau du jour, avec ceux d'avant, jusqu'à l'enregistrement", () => {
  const douce = { ...CONTEXTE_ESSAI, eauParDefaut: { nom: "Douce", source: "Eau d’essai, fictive.", ions: { ca: 12, mg: 1, na: 3, so4: 6, cl: 1, hco3: 38 } } };
  const auto = { auto: true, rapport: null };
  const enregistree = finaliserEau(exemple("cascade-pale-ale"), auto, douce);
  const a100 = { ...douce, calciumMinimum: 100 };
  // Les réglages n'ont pas changé : rien à dire.
  assert.equal(preparerEditeur(enregistree, contexteEau(auto, douce), enregistree).eau!.recalcul, null);
  // Le calcium minimum a monté : la phrase, et les sels d'avant (ceux du fichier).
  const ed = preparerEditeur(enregistree, contexteEau(auto, a100), enregistree);
  const r = ed.eau!.recalcul!;
  assert.ok(r, "la phrase s'affiche");
  assert.match(r.texte, /^Sels recalculés pour votre eau d’aujourd’hui/);
  assert.deepEqual(r.avant, preparerFiche(enregistree, douce).eau!.aAjouter);
  assert.notDeepEqual(r.avant, ed.fiche.eau!.aAjouter, "à côté des sels recalculés");
  // Elle reste tant que la recette n'est pas enregistrée, même après un autre changement.
  assert.ok(preparerEditeur(changerNom("Autre nom")(enregistree), contexteEau(auto, a100), enregistree).eau!.recalcul);
  // Enregistrer écrit les nouveaux sels : la fiche ne signale plus rien, l'éditeur non plus.
  const apres = finaliserEau(enregistree, auto, a100);
  assert.equal(preparerFiche(apres, a100).eau!.proposition, null);
  assert.equal(preparerEditeur(apres, contexteEau(auto, a100), apres).eau!.recalcul, null);
  // Réglée à la main, rien n'est recalculé ; une recette sans sels écrits non plus.
  assert.equal(preparerEditeur(enregistree, contexteEau({ auto: false, rapport: null }, a100), enregistree).eau!.recalcul, null);
  const neuve = exemple("cascade-pale-ale");
  assert.equal(preparerEditeur(neuve, contexteEau(auto, a100), neuve).eau!.recalcul, null);
});

// ── Une recette calculée pour une autre eau que la vôtre (ticket n° 85) ──────────────────────────────────────────────
test("l'éditeur dit quand la recette est calculée pour une autre eau que la vôtre, et seulement alors", () => {
  const nouvelle = { ...CONTEXTE_ESSAI, eauParDefaut: { nom: "Robinet · Mont-Fictif (00000)", source: "Eau d’essai, fictive.", ions: { ca: 40, mg: 5, na: 9, so4: 20, cl: 15, hco3: 110 } } };
  for (const g of [{ auto: true, rapport: null }, { auto: false, rapport: null }]) {
    const enregistree = finaliserEau(exemple("cascade-pale-ale"), { auto: true, rapport: null }, CONTEXTE_ESSAI);
    const ed = preparerEditeur(enregistree, contexteEau(g, nouvelle), enregistree);
    assert.match(ed.fiche.eau!.autreEau ?? "", /^Cette recette est calculée pour « Robinet · Val-Claire \(00000\) »/);
    // La recette garde son eau tant qu'on ne la reprend pas.
    assert.equal(ed.eau!.depart.nom, "Robinet · Val-Claire (00000)");
    assert.equal(preparerEditeur(enregistree, contexteEau(g, CONTEXTE_ESSAI), enregistree).fiche.eau!.autreEau, null);
    assert.equal(preparerEditeur(enregistree, contexteEau(g, { ...CONTEXTE_ESSAI, eauParDefaut: null }), enregistree).fiche.eau!.autreEau, null);
  }
});

// ── Les balles de riz proposées par l'alerte (ticket n° 104) ─────────────────────────────────────────────────────────
/** L'Oatmeal Stout, avec assez de blé pour l'alerte « Grain sans enveloppe ». */
const stoutAuBle = () => ajouterFermentescible(FERMENTESCIBLES.find((f) => f.name === "Malt de blé")!, 2.5)(exemple("oatmeal-stout"));
const proposition = (r: RecetteBeerJson) => preparerEditeur(r, CONTEXTE_ESSAI).alertes.find((a) => a.regle === "sans-enveloppe");

test("« Ajouter » met les balles de riz proposées à l'empâtage ; « Annuler » les retire ; l'alerte n'en propose alors plus", () => {
  const depart = stoutAuBle();
  const kg = proposition(depart)!.ajout!.kg;
  const x = ajoutDeBallesDeRiz(kg);
  assert.equal(x.annonce, `Balles de riz ajoutées : ${formaterNombre(kg * 1000, 0)} g`);
  assert.equal(x.retire, "Balles de riz retirées");
  const avec = x.ajouter(depart);
  // un fermentescible comme les autres, au catalogue, à l'empâtage, avec la quantité proposée
  const ajout = avec.ingredients.fermentable_additions.at(-1)!;
  assert.deepEqual([ajout.name, ajout.type, ajout.amount, ajout.timing?.use], ["Balles de riz", "other", { unit: "kg", value: kg }, "add_to_mash"]);
  const ligne = preparerEditeur(avec, CONTEXTE_ESSAI).fermentescibles.at(-1)!;
  assert.deepEqual([ligne.nom, ligne.quantite, ligne.moment], ["Balles de riz", kg, { etape: "empatage" }]);
  // le fichier reste du BeerJSON valide, sans rien de propre à Densitron
  assert.deepEqual(verifierAvantEnregistrement(avec), { valide: true });
  // l'alerte reste (la filtration est lente), mais ne propose plus d'en ajouter
  const apres = proposition(avec)!;
  assert.equal(apres.ajout, undefined);
  assert.doesNotMatch(apres.conseil!, /Ajouter/);
  // « Annuler » rend la recette telle qu'elle était, et l'alerte propose de nouveau
  assert.deepEqual(x.annuler(avec), depart);
  assert.equal(proposition(x.annuler(avec))!.ajout?.kg, kg);
  // une autre saisie faite entre-temps se garde
  const touche = x.annuler(changerQuantiteFermentescible(0, 4.2)(avec));
  assert.equal(touche.ingredients.fermentable_additions.length, depart.ingredients.fermentable_additions.length);
  assert.equal(touche.ingredients.fermentable_additions[0]!.amount.value, 4.2);
});

test("ajouter des balles de riz ne change ni la densité ni la couleur calculées", () => {
  const depart = stoutAuBle();
  const avec = ajoutDeBallesDeRiz(proposition(depart)!.ajout!.kg).ajouter(depart);
  const chiffres = (r: RecetteBeerJson) => {
    const c = analyserRecette(r, CONTEXTE_ESSAI).calcul;
    return [c.densites.di, c.densites.df, c.densites.avantEbullition, c.couleur.ebc];
  };
  assert.deepEqual(chiffres(avec), chiffres(depart));
  assert.deepEqual(preparerEditeur(avec, CONTEXTE_ESSAI).tuiles, preparerEditeur(depart, CONTEXTE_ESSAI).tuiles);
});
