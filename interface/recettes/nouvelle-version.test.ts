// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { ajouterHoublon, changerNom, changerQuantiteFermentescible, copierRecette, retirerDivers } from "./edition.ts";
import { CONTEXTE_ESSAI, exemple } from "./essais.ts";
import type { Contexte } from "./fiche.ts";
import { creeUneVersion, preparerNouvelleVersion, type FenetreVersion } from "./nouvelle-version.ts";
import { contexteEau, finaliserEau, reglagesParDefaut } from "./reglages-eau.ts";

const stout = () => exemple("oatmeal-stout");
const fenetre = (apres = stout(), contexteApres: Contexte = CONTEXTE_ESSAI): FenetreVersion =>
  preparerNouvelleVersion({ recette: stout(), version: 3, contexte: CONTEXTE_ESSAI }, { recette: apres, version: 4, contexte: contexteApres });
const lignes = (f: FenetreVersion, partie: string) => f.parties.find((p) => p.titre === partie)?.lignes ?? [];

test("la fenêtre demande « Enregistrer la version 4 ? », par rapport à la version 3, avec ses deux boutons", () => {
  const f = fenetre(changerQuantiteFermentescible(0, 4.5)(stout()));
  assert.equal(f.titre, "Enregistrer la version 4 ?");
  assert.equal(f.sousTitre, "Par rapport à la version 3");
  assert.equal(f.rien, null);
  assert.equal(f.retour, "Revenir à l’éditeur");
  assert.equal(f.enregistrer, "Enregistrer la v4");
});

test("les changements viennent par partie, dans l'ordre de la fiche ; une partie sans changement ne s'affiche pas", () => {
  const apres = retirerDivers(0)(ajouterHoublon({ name: "Fuggle", alpha_acid: { unit: "%", value: 4.5 } }, 30)(changerQuantiteFermentescible(0, 4.5)(stout())));
  const f = fenetre(apres);
  // Plus de malt change aussi les sels calculés : l'eau en fait partie. La recette, la levure, l'empâtage et les notes, non.
  assert.deepEqual(f.parties.map((p) => p.titre), ["Chiffres", "Malts", "Houblons", "Divers", "Eau"]);
  // Dans une partie montrée, seules les lignes qui changent : l'avoine, restée à 500 g, n'y est pas.
  assert.deepEqual(lignes(f, "Malts").map((l) => l.libelle), ["Maris Otter Pale"]);
});

test("les trois marques : + ajouté, − retiré, ancienne valeur → nouvelle valeur", () => {
  const apres = retirerDivers(0)(ajouterHoublon({ name: "Fuggle", alpha_acid: { unit: "%", value: 4.5 } }, 30)(changerQuantiteFermentescible(0, 4.5)(stout())));
  const f = fenetre(apres);
  assert.deepEqual(lignes(f, "Malts"), [{ marque: "→", libelle: "Maris Otter Pale", avant: "3,80 kg · 6 EBC", apres: "4,50 kg · 6 EBC", lu: "changé" }]);
  const fuggle = lignes(f, "Houblons").find((l) => l.libelle === "Fuggle")!;
  assert.equal(fuggle.marque, "+");
  assert.equal(fuggle.avant, "");
  assert.match(fuggle.apres, /^30 g · 4,5 %/);
  assert.equal(fuggle.lu, "ajouté");
  assert.deepEqual(lignes(f, "Divers"), [{ marque: "−", libelle: "Irish Moss", avant: "5 g · Ébullition, 15 min", apres: "", lu: "retiré" }]);
});

test("sans aucun changement, la fenêtre le dit et ne propose pas d'enregistrer une version identique", () => {
  const f = fenetre();
  assert.equal(f.titre, "Rien n’a changé depuis la version 3");
  assert.equal(f.sousTitre, null);
  assert.equal(f.rien, "Rien n’a changé depuis la version 3 : la version 4 serait identique, elle n’est pas créée.");
  assert.deepEqual(f.parties, []);
  assert.equal(f.enregistrer, null);
  assert.equal(f.retour, "Revenir à l’éditeur");
});

test("une nouvelle version ouverte puis enregistrée sans y toucher n'a aucun changement, pour chaque recette d'exemple", () => {
  // Le chemin de l'appli : une copie de la version figée, puis l'eau écrite aux volumes définitifs à l'enregistrement.
  for (const nom of ["brewdog-punk-ipa-2007", "cascade-pale-ale", "double-ipa-mandarina", "mosaic-smash-neipa", "oatmeal-stout", "west-coast-ipa"]) {
    const avant = exemple(nom);
    const g = reglagesParDefaut(avant);
    const contexte = contexteEau(g, CONTEXTE_ESSAI);
    const apres = finaliserEau(copierRecette(avant, avant.name), g, CONTEXTE_ESSAI);
    const f = preparerNouvelleVersion({ recette: avant, version: 1, contexte }, { recette: apres, version: 2, contexte });
    assert.deepEqual(f.parties, [], nom);
    assert.equal(f.enregistrer, null, nom);
  }
});

test("le goût visé, gardé à côté du fichier, compte comme un changement", () => {
  const f = fenetre(stout(), { ...CONTEXTE_ESSAI, rapport: 2 });
  assert.equal(f.enregistrer, "Enregistrer la v4");
  assert.deepEqual(lignes(f, "Eau").find((l) => l.libelle === "Goût visé"), { marque: "→", libelle: "Goût visé", avant: "Équilibré · sulfates / chlorures 1,0", apres: "Amer · sulfates / chlorures 2,0", lu: "changé" });
});

test("un nouveau nom se voit dans la partie Recette", () => {
  const f = fenetre(changerNom("Stout d’hiver")(stout()));
  assert.deepEqual(f.parties.map((p) => p.titre), ["Recette"]);
  assert.deepEqual(lignes(f, "Recette"), [{ marque: "→", libelle: "Nom", avant: "Oatmeal Stout", apres: "Stout d’hiver", lu: "changé" }]);
});

test("la fenêtre ne s'ouvre que quand l'enregistrement crée une nouvelle version", () => {
  // Une nouvelle version : le brouillon sait de quel fichier figé il part.
  assert.equal(creeUneVersion({ nouvelle: true, origine: "oatmeal-stout-v3.beerjson" }), true);
  // Un brouillon ou un essai existant s'enregistre d'un geste, comme une recette neuve.
  assert.equal(creeUneVersion({ nouvelle: false }), false);
  assert.equal(creeUneVersion({ nouvelle: true }), false);
});
