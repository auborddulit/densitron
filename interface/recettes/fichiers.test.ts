// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { validateBeerJson } from "#validate";
import { changerNom, recetteVide } from "./edition.ts";
import { exemple } from "./essais.ts";
import {
  lireCopieDeConflit, nomDeCopieDeConflit,
  carteStatut, changerStatut, cheminDe, enProductionDansLaFamille, familleEtVersion, fichierDeLaVersionSuivante, lireChemin, modifiable,
  familleDuNom, nouveauFichier, PASSAGES, renommage, prochaineVersion, texteDuFichier, verifierAvantEnregistrement, type FichierRecette,
} from "./fichiers.ts";
import { lireRecettes } from "./lecture.ts";

const f = (fichier: string, statut: FichierRecette["statut"]): FichierRecette => ({ fichier, statut, recette: recetteVide(fichier) });

test("chaque statut a son dossier sous recettes/, et un chemin se relit en statut et fichier", () => {
  assert.equal(cheminDe({ fichier: "stout-91bc.beerjson", statut: "brouillon" }), "recettes/brouillons/stout-91bc.beerjson");
  assert.equal(cheminDe({ fichier: "stout-91bc-v2.beerjson", statut: "test" }), "recettes/essais/stout-91bc-v2.beerjson");
  assert.equal(cheminDe({ fichier: "ipa-4f20-v3.beerjson", statut: "production" }), "recettes/production/ipa-4f20-v3.beerjson");
  assert.equal(cheminDe({ fichier: "punk-5b33.beerjson", statut: "archivee" }), "recettes/archives/punk-5b33.beerjson");
  assert.deepEqual(lireChemin("recettes/essais/stout-91bc-v2.beerjson"), { statut: "test", fichier: "stout-91bc-v2.beerjson" });
  for (const faux of ["recettes/autres/a.beerjson", "recettes/essais/a.json", "ailleurs/essais/a.beerjson", "recettes/essais/x/a.beerjson", "recettes/essais/.beerjson", "recettes/essais/a\u0000b.beerjson"]) {
    assert.equal(lireChemin(faux), null, faux);
  }
  // Un fichier déposé à la main sur le Nextcloud, ou une copie de conflit, garde son nom.
  assert.deepEqual(lireChemin("recettes/essais/Ma Blonde.beerjson"), { statut: "test", fichier: "Ma Blonde.beerjson" });
  assert.deepEqual(lireChemin("recettes/essais/stout-91bc (conflit téléphone 2026-12-03).beerjson"), { statut: "test", fichier: "stout-91bc (conflit téléphone 2026-12-03).beerjson" });
});

test("le nom d'une nouvelle recette : celui de la recette, sans accents ni majuscules ; -2, -3 s'il est déjà pris", () => {
  assert.equal(nouveauFichier("Stout d’Été", []), "stout-d-ete.beerjson");
  assert.equal(nouveauFichier("Stout d’Été", ["stout-d-ete-v2.beerjson"]), "stout-d-ete-2.beerjson", "pris par une autre recette, même en version 2");
  assert.equal(nouveauFichier("Stout d’Été", ["stout-d-ete.beerjson", "stout-d-ete-2-v3.beerjson"]), "stout-d-ete-3.beerjson");
  assert.equal(nouveauFichier("Bière ?", []), "biere.beerjson");
  assert.equal(nouveauFichier("   ", []), "recette.beerjson");
  assert.equal(nouveauFichier("IPA v2", []), "ipa.beerjson", "« v2 » dans le nom ne se lit pas comme une version");
  assert.equal(familleDuNom("PUNK IPA 2007 - 2010"), "punk-ipa-2007-2010");
});

test("le fichier suit le nom de la recette : renommer renomme toute la famille, versions figées comprises", () => {
  const tous = ["stout-v2.beerjson", "stout-v3.beerjson", "stout.beerjson", "ipa.beerjson"];
  assert.equal(renommage("stout-v3.beerjson", "Stout", tous), null, "même nom : rien à faire");
  assert.equal(renommage("stout-v3.beerjson", "STOUT !", tous), null, "même famille : rien à faire");
  assert.deepEqual([...renommage("stout-v3.beerjson", "Stout du dimanche", tous)!], [
    ["stout-v2.beerjson", "stout-du-dimanche-v2.beerjson"],
    ["stout-v3.beerjson", "stout-du-dimanche-v3.beerjson"],
    ["stout.beerjson", "stout-du-dimanche.beerjson"],
  ]);
  assert.deepEqual([...renommage("stout-v3.beerjson", "IPA", tous)!].map(([, n]) => n), ["ipa-2-v2.beerjson", "ipa-2-v3.beerjson", "ipa-2.beerjson"], "le nom d'une autre recette prend -2");
  // Un fichier déposé à la main, ou nommé à l'ancienne avec 4 caractères, rejoint le nom de sa recette au premier enregistrement.
  assert.deepEqual([...renommage("Ma Blonde.beerjson", "Ma blonde", ["Ma Blonde.beerjson"])!], [["Ma Blonde.beerjson", "ma-blonde.beerjson"]]);
  assert.deepEqual([...renommage("oatmeal-stout-91bc-v2.beerjson", "Oatmeal Stout", ["oatmeal-stout-91bc-v2.beerjson"])!], [["oatmeal-stout-91bc-v2.beerjson", "oatmeal-stout-v2.beerjson"]]);
  // Une recette nouvelle, pas encore dans la liste, se renomme seule.
  assert.deepEqual([...renommage("nouvelle-recette.beerjson", "Blonde", ["ipa.beerjson"])!], [["nouvelle-recette.beerjson", "blonde.beerjson"]]);
});

test("la version termine le nom du fichier : sans suffixe pour la première, -v2, -v3 ensuite", () => {
  assert.deepEqual(familleEtVersion("stout-91bc.beerjson"), { famille: "stout-91bc", version: 1 });
  assert.deepEqual(familleEtVersion("stout-91bc-v12.beerjson"), { famille: "stout-91bc", version: 12 });
  const tous = [f("stout-91bc.beerjson", "archivee"), f("stout-91bc-v3.beerjson", "production"), f("ipa-4f20-v7.beerjson", "test")];
  assert.equal(prochaineVersion("stout-91bc.beerjson", tous), 4);
  assert.equal(fichierDeLaVersionSuivante("stout-91bc-v3.beerjson", tous), "stout-91bc-v4.beerjson");
  assert.equal(fichierDeLaVersionSuivante("blonde-0a7d.beerjson", [f("blonde-0a7d.beerjson", "production")]), "blonde-0a7d-v2.beerjson");
});

test("une recette se modifie en brouillon et en test ; en production et archivée, elle est figée", () => {
  assert.deepEqual([modifiable("brouillon"), modifiable("test"), modifiable("production"), modifiable("archivee")], [true, true, false, false]);
});

test("les passages permis : brouillon → test ; test → production ou brouillon ; production → archives ; archivée : aucun", () => {
  assert.deepEqual(PASSAGES, { brouillon: ["test"], test: ["production", "brouillon"], production: ["archivee"], archivee: [] });
  const tous = [f("a-0001.beerjson", "brouillon"), f("b-0002.beerjson", "archivee")];
  assert.throws(() => changerStatut(tous, "a-0001.beerjson", "production"), /ne passe pas à « En production »/);
  assert.throws(() => changerStatut(tous, "b-0002.beerjson", "test"), /ne passe pas/);
  assert.throws(() => changerStatut(tous, "c-0003.beerjson", "test"), /inconnue/);
  assert.deepEqual(changerStatut(tous, "a-0001.beerjson", "test").tous.map((x) => x.statut), ["test", "archivee"]);
});

test("passer une version en production envoie aux archives celle de la même famille qui y était, et seulement elle", () => {
  const tous = [f("stout-91bc-v2.beerjson", "production"), f("stout-91bc-v3.beerjson", "test"), f("ipa-4f20.beerjson", "production")];
  assert.equal(enProductionDansLaFamille("stout-91bc-v3.beerjson", tous)?.fichier, "stout-91bc-v2.beerjson");
  const r = changerStatut(tous, "stout-91bc-v3.beerjson", "production");
  assert.deepEqual(r.archives, ["stout-91bc-v2.beerjson"]);
  assert.deepEqual(r.tous.map((x) => [x.fichier, x.statut]), [
    ["stout-91bc-v2.beerjson", "archivee"], ["stout-91bc-v3.beerjson", "production"], ["ipa-4f20.beerjson", "production"],
  ]);
  assert.equal(tous[0]!.statut, "production", "la liste de départ n'est pas modifiée");
});

test("le fichier contient une seule recette, se relit à l'identique et passe le schéma officiel", () => {
  for (const nom of ["oatmeal-stout", "west-coast-ipa", "brewdog-punk-ipa-2007"]) {
    const r = exemple(nom);
    const texte = texteDuFichier(r);
    const contenu = JSON.parse(texte) as { beerjson: { version: number; recipes: unknown[] } };
    assert.equal(contenu.beerjson.recipes.length, 1);
    assert.equal(contenu.beerjson.version, 2.06);
    assert.deepEqual(lireRecettes(texte), [r]);
    assert.equal(validateBeerJson(contenu).valid, true, nom);
    assert.ok(texte.endsWith("}\n"));
  }
});

test("avant d'enregistrer : un nom, puis le schéma ; un fichier refusé n'est pas enregistré et le message dit pourquoi", () => {
  assert.deepEqual(verifierAvantEnregistrement(recetteVide()), { valide: true });
  assert.deepEqual(verifierAvantEnregistrement(changerNom("  ")(recetteVide())), { valide: false, message: "Donnez un nom à la recette." });
  const sansAuteur = recetteVide();
  delete (sansAuteur as Partial<typeof sansAuteur>).author;
  const v = verifierAvantEnregistrement(sansAuteur);
  assert.equal(v.valide, false);
  if (!v.valide) assert.match(v.message, /^Le fichier ne passerait pas le schéma BeerJSON, il n’est pas enregistré\. \/beerjson\/recipes\/0 : il manque « author »\.$/);
});

test("la carte de statut de la fiche : badge, version, résumé, et les actions pour chaque statut ; en production, « Créer la version N » est le bouton du haut", () => {
  const tous = [f("stout-91bc-v2.beerjson", "production"), f("stout-91bc-v3.beerjson", "test")];
  const actions = (fichier: string, statut: FichierRecette["statut"]) => carteStatut({ fichier, statut }, tous).actions.map((a) => `${a.action}:${a.libelle}${a.secondaire ? " (secondaire)" : ""}`);
  assert.deepEqual(actions("stout-91bc-v3.beerjson", "brouillon"), ["test:Passer en test"]);
  assert.deepEqual(actions("stout-91bc-v3.beerjson", "test"), ["production:Passer en production", "brouillon:Revenir en brouillon (secondaire)"]);
  // Décidé le 3 décembre 2026 : « Créer la version 4 » n'est plus en double dans la carte, il remplace « Modifier ».
  assert.deepEqual(actions("stout-91bc-v2.beerjson", "production"), ["archivee:Archiver (secondaire)"]);
  assert.deepEqual(actions("stout-91bc-v2.beerjson", "archivee"), ["version:Reprendre en version 4 (secondaire)"]);
  const c = carteStatut({ fichier: "stout-91bc-v2.beerjson", statut: "production" }, tous);
  // Décidé le 3 décembre 2026 : une phrase à la place du chemin recettes/production/.
  assert.deepEqual([c.titre, c.badge, c.version, c.resume], ["En production", "bon", 2, "Figée depuis la version 2"]);
  assert.deepEqual(c.modifier, { libelle: "Créer la version 4", action: "version" });
  assert.deepEqual(carteStatut({ fichier: "stout-91bc-v3.beerjson", statut: "test" }, tous).modifier, { libelle: "Modifier", action: "modifier" });
  assert.equal(carteStatut({ fichier: "stout-91bc-v3.beerjson", statut: "archivee" }, tous).resume, "En lecture seule");
  assert.match(c.texte, /^Figée : c’est la recette brassée\./);
});

test("une copie de conflit s'appelle « <nom> (conflit <appareil> AAAA-MM-JJ).beerjson », et se relit", () => {
  assert.equal(nomDeCopieDeConflit("stout-91bc-v2.beerjson", "téléphone", "2026-12-03"), "stout-91bc-v2 (conflit téléphone 2026-12-03).beerjson");
  assert.equal(nomDeCopieDeConflit("stout-91bc-v2.beerjson", "ordinateur", "2026-12-03", 2), "stout-91bc-v2 (conflit ordinateur 2026-12-03 2).beerjson");
  assert.deepEqual(lireCopieDeConflit("stout-91bc-v2 (conflit téléphone 2026-12-03).beerjson"), { fichier: "stout-91bc-v2.beerjson", appareil: "téléphone", date: "2026-12-03" });
  assert.deepEqual(lireCopieDeConflit("stout-91bc-v2 (conflit ordinateur 2026-12-03 2).beerjson"), { fichier: "stout-91bc-v2.beerjson", appareil: "ordinateur", date: "2026-12-03" });
  assert.equal(lireCopieDeConflit("stout-91bc-v2.beerjson"), null);
});
