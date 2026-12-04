// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La date de modification d'une recette et le tri « Récentes » (ticket n° 72), joués contre le faux Nextcloud : la date
// de l'appareil tant que la recette attend d'être envoyée, celle du Nextcloud (`getlastmodified`) ensuite. Aucune date
// n'entre dans un fichier de recette.

import assert from "node:assert/strict";
import { test } from "node:test";
import { changerNom } from "../recettes/edition.ts";
import { exemple } from "../recettes/essais.ts";
import { filtrerEtTrier } from "../recettes/fiche.ts";
import { changerStatut, texteDuFichier, type FichierRecette } from "../recettes/fichiers.ts";
import { lireRecettes } from "../recettes/lecture.ts";
import { verifierSchema } from "../recettes/schema.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";
import { CORPS_PROPFIND } from "./propfind.ts";
import {
  dateDeLaRecette, datesGardees, noterEnregistrement, renommerDansLEtat, resoudreConflit, synchroniser,
  type EtatSynchro, type Magasin, type OptionsSynchro,
} from "./synchro.ts";

const O: OptionsSynchro = { dossier: "Brassage", appareil: "téléphone", aujourdhui: "2026-12-04" };
const ORDI: OptionsSynchro = { ...O, appareil: "ordinateur" };
const R = "Brassage/recettes";
const STOUT = "oatmeal-stout.beerjson", IPA = "west-coast-ipa.beerjson", PALE = "cascade-pale-ale.beerjson";
/** Le 4 décembre 2026 à midi : l'heure du faux Nextcloud au départ, et celle des appareils dans ces essais. */
const MIDI = Date.UTC(2026, 11, 4, 12, 0, 0);
const MINUTE = 60_000;

function magasin(fichiers: FichierRecette[]): Magasin & { etat: EtatSynchro } {
  const m = {
    etat: { fichiers, suivis: {}, conflits: [] } as EtatSynchro,
    lire: () => m.etat,
    modifier: (f: (e: EtatSynchro) => EtatSynchro) => { m.etat = f(m.etat); },
  };
  return m;
}
const stout = (): FichierRecette => ({ fichier: STOUT, statut: "test", recette: exemple("oatmeal-stout") });
const ipa = (): FichierRecette => ({ fichier: IPA, statut: "test", recette: exemple("west-coast-ipa") });
const pale = (): FichierRecette => ({ fichier: PALE, statut: "brouillon", recette: exemple("cascade-pale-ale") });
/** Un nouveau Nextcloud, à midi. */
const nextcloud = () => { const nc = new FauxNextcloud(); nc.maintenant = MIDI; return nc; };
/** Enregistrer dans l'éditeur : le contenu change (ici, le nom dans le fichier), et l'appareil note la date. */
const enregistrer = (m: Magasin, fichier: string, nom: string, quand: number) => m.modifier((e) => noterEnregistrement(
  { ...e, fichiers: e.fichiers.map((f) => (f.fichier === fichier ? { ...f, recette: changerNom(nom)(f.recette) } : f)) }, fichier, quand,
));
/** L'ordre de la liste triée par « Récentes ». */
const recentes = (m: Magasin) => filtrerEtTrier(m.lire().fichiers, "", "recentes", (f) => dateDeLaRecette(m.lire(), f.fichier)).map((f) => f.fichier);
const dates = (m: Magasin) => Object.fromEntries(m.lire().fichiers.map((f) => [f.fichier, dateDeLaRecette(m.lire(), f.fichier)]));

test("sans Nextcloud : une recette enregistrée passe en tête de « Récentes », avec la date de l'appareil", () => {
  const m = magasin([stout(), ipa(), pale()]);
  assert.deepEqual(recentes(m), [PALE, STOUT, IPA], "aucune date connue : par nom");
  enregistrer(m, IPA, "West Coast IPA, moins amère", MIDI);
  assert.deepEqual(recentes(m), [IPA, PALE, STOUT], "l'enregistrée d'abord, les autres après, par nom");
  assert.equal(dateDeLaRecette(m.etat, IPA), MIDI);
  enregistrer(m, STOUT, "Stout du dimanche", MIDI + MINUTE);
  assert.deepEqual(recentes(m), [STOUT, IPA, PALE]);
  enregistrer(m, IPA, "West Coast IPA, plus sèche", MIDI + 2 * MINUTE);
  assert.deepEqual(recentes(m), [IPA, STOUT, PALE], "enregistrée de nouveau, elle repasse en tête");
});

test("la synchronisation demande la date de chaque fichier (getlastmodified) et la garde dans le suivi", async () => {
  assert.match(CORPS_PROPFIND, /<d:getlastmodified\/>/);
  const nc = nextcloud();
  nc.ecrireAilleurs(`${R}/essais/${STOUT}`, texteDuFichier(exemple("oatmeal-stout")));
  const m = magasin([]);
  await synchroniser(nc, m, O);
  assert.equal(m.etat.suivis[STOUT]?.distant?.modifie, nc.maintenant, "la date du Nextcloud, dans le suivi");
  assert.equal(dateDeLaRecette(m.etat, STOUT), nc.maintenant);
  // Un Nextcloud à qui l'on ne demande pas la date ne la donne pas : le faux tient la règle.
  const sans = await nc.requete({ methode: "PROPFIND", chemin: `${R}/essais/`, enTetes: [["Depth", "1"]], corps: CORPS_PROPFIND.replace("<d:getlastmodified/>", "") });
  assert.ok(!sans.corps.includes("getlastmodified"));
});

test("envoyée, la recette prend la date du Nextcloud : l'horloge de l'appareil ne compte plus", async () => {
  const nc = nextcloud();
  const m = magasin([stout(), ipa()]);
  // L'horloge de ce téléphone retarde de trois jours.
  const retard = 3 * 24 * 60 * MINUTE;
  enregistrer(m, STOUT, "Stout du dimanche", MIDI - retard);
  enregistrer(m, IPA, "West Coast IPA, plus sèche", MIDI - retard + MINUTE);
  assert.deepEqual(dates(m), { [STOUT]: MIDI - retard, [IPA]: MIDI - retard + MINUTE }, "en attente : la date de l'appareil");
  await synchroniser(nc, m, O);
  assert.equal(dateDeLaRecette(m.etat, STOUT), nc.fichiers.get(`${R}/essais/${STOUT}`)!.modifie);
  assert.equal(dateDeLaRecette(m.etat, IPA), nc.fichiers.get(`${R}/essais/${IPA}`)!.modifie);
  assert.ok(dateDeLaRecette(m.etat, STOUT)! >= MIDI, "la date du Nextcloud, pas celle du téléphone");
  // Modifiée de nouveau ici : la date de l'appareil revient, tant qu'elle attend.
  enregistrer(m, STOUT, "Stout du lundi", MIDI + 10 * MINUTE);
  assert.equal(dateDeLaRecette(m.etat, STOUT), MIDI + 10 * MINUTE);
});

test("deux appareils synchronisés donnent le même ordre, et les mêmes dates", async () => {
  const nc = nextcloud();
  const tel = magasin([stout(), ipa(), pale()]);
  const ordi = magasin([]);
  enregistrer(tel, PALE, "Pale ale d'été", MIDI);
  enregistrer(tel, STOUT, "Stout du dimanche", MIDI + MINUTE);
  enregistrer(tel, IPA, "West Coast IPA, plus sèche", MIDI + 2 * MINUTE);
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, ORDI);
  assert.deepEqual(dates(ordi), dates(tel));
  assert.deepEqual(recentes(ordi), recentes(tel));
  // L'ordinateur en modifie une : après synchronisation des deux, même ordre encore.
  nc.maintenant += 5 * MINUTE;
  assert.notEqual(recentes(tel)[0], STOUT);
  enregistrer(ordi, STOUT, "Stout de l'ordinateur", nc.maintenant);
  await synchroniser(nc, ordi, ORDI);
  await synchroniser(nc, tel, O);
  assert.deepEqual(dates(ordi), dates(tel));
  assert.deepEqual(recentes(tel), recentes(ordi));
  assert.equal(recentes(tel)[0], STOUT);
});

test("une recette modifiée ailleurs puis reçue remonte en tête ici", async () => {
  const nc = nextcloud();
  const tel = magasin([stout(), ipa(), pale()]);
  enregistrer(tel, PALE, "Pale ale d'été", MIDI);
  enregistrer(tel, STOUT, "Stout du dimanche", MIDI + MINUTE);
  enregistrer(tel, IPA, "West Coast IPA, plus sèche", MIDI + 2 * MINUTE);
  await synchroniser(nc, tel, O);
  assert.equal(recentes(tel).at(-1), STOUT, "la plus ancienne sur le Nextcloud, en dernier");
  nc.maintenant += 60 * MINUTE;
  nc.ecrireAilleurs(`${R}/essais/${STOUT}`, texteDuFichier(changerNom("Stout d'ailleurs")(exemple("oatmeal-stout"))));
  const r = await synchroniser(nc, tel, O);
  assert.equal(r.recues, 1);
  assert.equal(recentes(tel)[0], STOUT);
  assert.equal(dateDeLaRecette(tel.etat, STOUT), nc.maintenant);
  // Une recette créée ailleurs arrive avec sa date, en tête elle aussi.
  nc.maintenant += MINUTE;
  nc.ecrireAilleurs(`${R}/brouillons/smash.beerjson`, texteDuFichier(exemple("mosaic-smash-neipa")));
  await synchroniser(nc, tel, O);
  assert.equal(recentes(tel)[0], "smash.beerjson");
});

test("changer le statut d'une recette ne change pas sa place, ni ici ni sur l'autre appareil, même si le Nextcloud change sa date au déplacement", async () => {
  const nc = nextcloud();
  nc.dateChangeAuDeplacement = true;
  const tel = magasin([stout(), ipa(), pale()]);
  const ordi = magasin([]);
  enregistrer(tel, PALE, "Pale ale d'été", MIDI);
  enregistrer(tel, STOUT, "Stout du dimanche", MIDI + MINUTE);
  enregistrer(tel, IPA, "West Coast IPA, plus sèche", MIDI + 2 * MINUTE);
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, ORDI);
  const ordre = recentes(tel), datesAvant = dates(tel);
  assert.equal(ordre.at(-1), STOUT, "la plus ancienne, en dernier");
  // En attente du déplacement, la place ne bouge pas non plus.
  nc.maintenant += 60 * MINUTE;
  tel.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT, "production").tous }));
  assert.deepEqual(recentes(tel), ordre);
  await synchroniser(nc, tel, O);
  assert.ok(nc.fichiers.has(`${R}/production/${STOUT}`), "le fichier a changé de dossier");
  assert.ok(nc.fichiers.get(`${R}/production/${STOUT}`)!.modifie >= nc.maintenant, "ce Nextcloud-là a changé la date");
  assert.deepEqual(recentes(tel), ordre);
  assert.deepEqual(dates(tel), datesAvant, "l'appli garde la date d'avant");
  await synchroniser(nc, ordi, ORDI);
  assert.equal(ordi.etat.fichiers.find((f) => f.fichier === STOUT)?.statut, "production", "l'autre appareil suit le statut");
  assert.deepEqual(recentes(ordi), ordre);
  assert.deepEqual(dates(ordi), datesAvant);
  // Et les synchronisations suivantes ne reprennent pas la date du déplacement.
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, ORDI);
  assert.deepEqual([dates(tel), dates(ordi)], [datesAvant, datesAvant]);
});

test("renommer une recette : celle dont le nom change est enregistrée et remonte ; les autres versions de sa famille, seulement déplacées, gardent leur place", async () => {
  const nc = nextcloud();
  const v1: FichierRecette = { fichier: "stout.beerjson", statut: "archivee", recette: exemple("oatmeal-stout") };
  const v2: FichierRecette = { fichier: "stout-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") };
  const smash: FichierRecette = { fichier: "smash.beerjson", statut: "brouillon", recette: exemple("mosaic-smash-neipa") };
  const tel = magasin([v1, v2, ipa(), pale(), smash]);
  const ordi = magasin([]);
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, ORDI);
  // Sur le Nextcloud, chaque fichier a la date de son envoi : le dernier envoyé d'abord.
  assert.deepEqual(recentes(tel), ["smash.beerjson", PALE, IPA, "stout-v2.beerjson", "stout.beerjson"]);
  const avant = dates(tel);
  // Le nom change dans la version 2 : son contenu change, toute la famille change de nom de fichier.
  nc.maintenant += 60 * MINUTE;
  tel.modifier((e) => renommerDansLEtat(e, new Map([["stout.beerjson", "stout-du-dimanche.beerjson"], ["stout-v2.beerjson", "stout-du-dimanche-v2.beerjson"]])));
  assert.deepEqual(recentes(tel), ["smash.beerjson", PALE, IPA, "stout-du-dimanche-v2.beerjson", "stout-du-dimanche.beerjson"], "le nom du fichier seul ne déplace rien");
  enregistrer(tel, "stout-du-dimanche-v2.beerjson", "Stout du dimanche", nc.maintenant);
  const apres = ["stout-du-dimanche-v2.beerjson", "smash.beerjson", PALE, IPA, "stout-du-dimanche.beerjson"];
  assert.deepEqual(recentes(tel), apres, "en attente d'envoi déjà");
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, ORDI);
  for (const m of [tel, ordi]) {
    assert.deepEqual(recentes(m), apres);
    assert.equal(dateDeLaRecette(m.etat, "stout-du-dimanche.beerjson"), avant["stout.beerjson"], "la version 1, seulement déplacée, garde sa date");
    assert.equal(dateDeLaRecette(m.etat, "stout-du-dimanche-v2.beerjson"), nc.maintenant, "la version renommée prend la date de son envoi");
    assert.equal(dateDeLaRecette(m.etat, IPA), avant[IPA]);
  }
  assert.deepEqual(dates(ordi), dates(tel));
});

test("un Nextcloud qui change la date d'un fichier renommé : l'appareil qui renomme garde la date d'avant", async () => {
  const nc = nextcloud();
  nc.dateChangeAuDeplacement = true;
  const v1: FichierRecette = { fichier: "stout.beerjson", statut: "archivee", recette: exemple("oatmeal-stout") };
  const v2: FichierRecette = { fichier: "stout-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") };
  const tel = magasin([v1, v2, ipa()]);
  await synchroniser(nc, tel, O);
  const avant = dates(tel);
  nc.maintenant += 60 * MINUTE;
  tel.modifier((e) => renommerDansLEtat(e, new Map([["stout.beerjson", "stout-du-dimanche.beerjson"], ["stout-v2.beerjson", "stout-du-dimanche-v2.beerjson"]])));
  enregistrer(tel, "stout-du-dimanche-v2.beerjson", "Stout du dimanche", nc.maintenant);
  await synchroniser(nc, tel, O);
  assert.ok(nc.fichiers.get(`${R}/archives/stout-du-dimanche.beerjson`)!.modifie > avant["stout.beerjson"]!, "ce Nextcloud-là a changé la date");
  assert.equal(dateDeLaRecette(tel.etat, "stout-du-dimanche.beerjson"), avant["stout.beerjson"]);
  assert.deepEqual(recentes(tel), ["stout-du-dimanche-v2.beerjson", IPA, "stout-du-dimanche.beerjson"]);
  await synchroniser(nc, tel, O);
  assert.equal(dateDeLaRecette(tel.etat, "stout-du-dimanche.beerjson"), avant["stout.beerjson"], "la synchronisation suivante non plus");
});

test("une recette déjà synchronisée avant ce changement reçoit sa date à la synchronisation suivante, sans autre requête", async () => {
  const nc = nextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  // Le suivi d'avant : ni date de l'appareil, ni date du Nextcloud.
  m.modifier((e) => ({ ...e, suivis: Object.fromEntries(Object.entries(e.suivis).map(([f, s]) => [f, { distant: { statut: s.distant!.statut, etag: s.distant!.etag }, aEnvoyer: false }])) }));
  assert.deepEqual(dates(m), { [STOUT]: null, [IPA]: null });
  nc.journal = [];
  await synchroniser(nc, m, O);
  assert.deepEqual(nc.journal.map((l) => l.split(" ")[0]), ["PROPFIND", "PROPFIND", "PROPFIND", "PROPFIND"]);
  assert.deepEqual(dates(m), { [STOUT]: nc.fichiers.get(`${R}/essais/${STOUT}`)!.modifie, [IPA]: nc.fichiers.get(`${R}/essais/${IPA}`)!.modifie });
});

test("réseau coupé juste après l'envoi : la date de l'appareil reste, celle du Nextcloud arrive à la synchronisation suivante", async () => {
  const nc = nextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  nc.maintenant += 60 * MINUTE;
  enregistrer(m, STOUT, "Stout du dimanche", MIDI + 7 * MINUTE);
  // Quatre listes, le PUT, puis la coupure quand la date se relit.
  nc.journal = [];
  nc.coupureA = 6;
  await assert.rejects(synchroniser(nc, m, O));
  assert.equal(m.etat.suivis[STOUT]?.aEnvoyer, false, "l'envoi est noté");
  assert.equal(dateDeLaRecette(m.etat, STOUT), MIDI + 7 * MINUTE, "faute de mieux, la date de l'appareil");
  nc.coupureA = null;
  nc.horsLigne = false;
  await synchroniser(nc, m, O);
  assert.equal(dateDeLaRecette(m.etat, STOUT), nc.maintenant);
});

test("un conflit : l'appareil prend la version et la date du Nextcloud ; garder la copie est un changement de contenu, qui remonte", async () => {
  const nc = nextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  nc.maintenant += 10 * MINUTE;
  nc.ecrireAilleurs(`${R}/essais/${STOUT}`, texteDuFichier(changerNom("Stout d'ailleurs")(exemple("oatmeal-stout"))));
  const ailleurs = nc.maintenant;
  nc.maintenant += 10 * MINUTE;
  enregistrer(m, STOUT, "Stout d'ici", MIDI + 15 * MINUTE);
  await synchroniser(nc, m, O);
  assert.equal(m.etat.conflits.length, 1);
  assert.equal(dateDeLaRecette(m.etat, STOUT), ailleurs, "la version du Nextcloud, avec sa date");
  // La copie prend la place du fichier par déplacement (ticket n° 48) : sa date sur le Nextcloud est celle où elle y a
  // été écrite, plus récente que la version écartée.
  const copie = nc.fichiers.get(`${R}/essais/${m.etat.conflits[0]!.copie}`)!.modifie;
  assert.ok(copie > ailleurs);
  nc.maintenant += 10 * MINUTE;
  await resoudreConflit(nc, m, O, m.etat.conflits[0]!.copie, "copie");
  assert.equal(dateDeLaRecette(m.etat, STOUT), copie);
  assert.equal(recentes(m)[0], STOUT);
  // Un autre appareil lui donne la même date.
  const ordi = magasin([]);
  await synchroniser(nc, ordi, ORDI);
  assert.equal(dateDeLaRecette(ordi.etat, STOUT), copie);
});

test("un conflit garde la date de chaque version : celle du Nextcloud dans le suivi, celle de l'appareil dans le conflit (ticket n° 48)", async () => {
  const nc = nextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  nc.maintenant += 10 * MINUTE;
  nc.ecrireAilleurs(`${R}/essais/${STOUT}`, texteDuFichier(changerNom("Stout d'ailleurs")(exemple("oatmeal-stout"))));
  const ailleurs = nc.maintenant;
  enregistrer(m, STOUT, "Stout d'ici", MIDI + 15 * MINUTE);
  nc.maintenant += 30 * MINUTE;
  await synchroniser(nc, m, O);
  const [c] = m.etat.conflits;
  assert.equal(c?.modifie, MIDI + 15 * MINUTE, "la date du dernier enregistrement sur l'appareil, pas celle de la synchronisation");
  assert.equal(m.etat.suivis[STOUT]?.distant?.modifie, ailleurs);
  // Aucune date n'entre dans la copie : elle reste le texte de la recette.
  assert.equal(nc.fichiers.get(`${R}/essais/${c!.copie}`)!.contenu, texteDuFichier(c!.recette));
  // Un autre appareil relève la copie : il ne connaît que la date où elle a été écrite sur le Nextcloud.
  const ordi = magasin([]);
  await synchroniser(nc, ordi, ORDI);
  assert.equal(ordi.etat.conflits[0]?.modifie, nc.fichiers.get(`${R}/essais/${c!.copie}`)!.modifie);
  assert.equal(ordi.etat.suivis[STOUT]?.distant?.modifie, ailleurs);
});

test("un conflit sur une recette sans date d'enregistrement (d'avant le ticket n° 72) ne porte pas de date inventée", async () => {
  const nc = nextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  nc.ecrireAilleurs(`${R}/essais/${STOUT}`, texteDuFichier(changerNom("Stout d'ailleurs")(exemple("oatmeal-stout"))));
  m.modifier((e) => ({ ...e, fichiers: e.fichiers.map((f) => ({ ...f, recette: changerNom("Stout d'ici")(f.recette) })), suivis: { ...e.suivis, [STOUT]: { ...e.suivis[STOUT]!, aEnvoyer: true } } }));
  await synchroniser(nc, m, O);
  assert.equal(m.etat.conflits.length, 1);
  assert.ok(!("modifie" in m.etat.conflits[0]!));
});

test("à la première connexion, le suivi repart de zéro mais les dates de l'appareil restent", () => {
  const m = magasin([stout(), ipa()]);
  enregistrer(m, STOUT, "Stout du dimanche", MIDI);
  enregistrer(m, PALE, "Pale ale partie", MIDI);
  const suivis = { ...m.etat.suivis, [IPA]: { distant: { statut: "test" as const, etag: "e1", modifie: MIDI }, aEnvoyer: false } };
  assert.deepEqual(datesGardees(suivis, m.etat.fichiers), { [STOUT]: { distant: null, aEnvoyer: true, enregistree: MIDI } }, "rien de l'ancien Nextcloud ne reste, ni d'une recette qui n'est plus là");
});

test("aucun fichier de recette ne porte de date ajoutée : chacun reste le texte de sa recette, valide au schéma", async () => {
  const nc = nextcloud();
  const tel = magasin([stout(), ipa(), pale()]);
  const ordi = magasin([]);
  enregistrer(tel, STOUT, "Stout du dimanche", MIDI);
  enregistrer(tel, IPA, "West Coast IPA, plus sèche", MIDI + MINUTE);
  await synchroniser(nc, tel, O);
  tel.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, PALE, "test").tous }));
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, ORDI);
  assert.equal(nc.fichiers.size, 3);
  for (const [chemin, f] of nc.fichiers) {
    const nom = chemin.slice(chemin.lastIndexOf("/") + 1);
    const ici = tel.etat.fichiers.find((x) => x.fichier === nom)!;
    assert.equal(f.contenu, texteDuFichier(ici.recette), `${nom} : le fichier est le texte de la recette, rien de plus`);
    assert.deepEqual(verifierSchema(JSON.parse(f.contenu)), { valide: true }, nom);
    assert.equal(lireRecettes(f.contenu).length, 1);
    assert.ok(!/enregistree|modifie|getlastmodified|\d{13}/.test(f.contenu), `${nom} : aucune date`);
    // Le fichier d'avant l'enregistrement et celui d'après ont les mêmes champs : la date n'y est pas entrée.
    const recette = (JSON.parse(f.contenu) as { beerjson: { recipes: object[] } }).beerjson.recipes[0]!;
    assert.deepEqual(Object.keys(recette).sort(), Object.keys(ici.recette).sort());
  }
  assert.deepEqual(ordi.etat.fichiers.map((x) => texteDuFichier(x.recette)).sort(), tel.etat.fichiers.map((x) => texteDuFichier(x.recette)).sort());
});
