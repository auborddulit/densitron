// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La synchronisation avec le Nextcloud, jouée contre un faux Nextcloud en mémoire (essais-nextcloud.ts), qui tient les
// règles d'ETag de WebDAV. Chaque essai suit une ligne du tableau du cahier (« Stockage sur Nextcloud »).

import assert from "node:assert/strict";
import { test } from "node:test";
import { changerNom } from "../recettes/edition.ts";
import { exemple } from "../recettes/essais.ts";
import { changerStatut, texteDuFichier, type FichierRecette } from "../recettes/fichiers.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";
import { attendEnvoi, renommerDansLEtat, resoudreConflit, retraitEnMasse, supprimerDansLEtat, synchroniser, type EtatSynchro, type Magasin, type OptionsSynchro } from "./synchro.ts";
import { ErreurNextcloud, type RequeteDav, type Transport } from "./transport.ts";

const O: OptionsSynchro = { dossier: "Brassage", appareil: "téléphone", aujourdhui: "2026-12-03" };
const R = "Brassage/recettes";

function magasin(fichiers: FichierRecette[]): Magasin & { etat: EtatSynchro } {
  const m = {
    etat: { fichiers, suivis: {}, conflits: [] } as EtatSynchro,
    lire: () => m.etat,
    modifier: (f: (e: EtatSynchro) => EtatSynchro) => { m.etat = f(m.etat); },
  };
  return m;
}
const stout = (): FichierRecette => ({ fichier: "oatmeal-stout-91bc-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") });
const ipa = (): FichierRecette => ({ fichier: "west-coast-ipa-4f20-v3.beerjson", statut: "production", recette: exemple("west-coast-ipa") });
const modifierIci = (m: Magasin, nom: string, nouveauNom: string) => m.modifier((e) => ({
  ...e,
  fichiers: e.fichiers.map((f) => (f.fichier === nom ? { ...f, recette: changerNom(nouveauNom)(f.recette) } : f)),
  suivis: { ...e.suivis, [nom]: { ...e.suivis[nom]!, aEnvoyer: true } },
}));
const nomSurLeServeur = (nc: FauxNextcloud, chemin: string) => (JSON.parse(nc.fichiers.get(chemin)!.contenu) as { beerjson: { recipes: { name: string }[] } }).beerjson.recipes[0]!.name;

test("première synchronisation : les dossiers sont créés et chaque fichier part dans le dossier de son statut, sans rien écraser", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  const r = await synchroniser(nc, m, O);
  assert.equal(r.envoyees, 2);
  assert.ok(["Brassage", R, `${R}/brouillons`, `${R}/essais`, `${R}/production`, `${R}/archives`].every((d) => nc.dossiers.has(d)));
  assert.equal(nc.fichiers.get(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`)?.contenu, texteDuFichier(exemple("oatmeal-stout")));
  assert.ok(nc.fichiers.has(`${R}/production/west-coast-ipa-4f20-v3.beerjson`));
  assert.ok(nc.journal.filter((l) => l.startsWith("PUT")).length === 2);
  assert.deepEqual(m.etat.suivis["oatmeal-stout-91bc-v2.beerjson"], { distant: { statut: "test", etag: nc.fichiers.get(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`)!.etag, modifie: nc.fichiers.get(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`)!.modifie }, aEnvoyer: false });
  assert.ok(!m.etat.fichiers.some((f) => attendEnvoi(m.etat, f)), "plus rien à envoyer");
  // La suivante ne fait que lister les quatre dossiers.
  nc.journal = [];
  const r2 = await synchroniser(nc, m, O);
  assert.deepEqual([r2.envoyees, r2.recues], [0, 0]);
  assert.deepEqual(nc.journal.map((l) => l.split(" ")[0]), ["PROPFIND", "PROPFIND", "PROPFIND", "PROPFIND"]);
});

test("modification, fichier inchangé ailleurs : PUT avec If-Match, nouvel ETag gardé", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Stout du dimanche");
  assert.ok(attendEnvoi(m.etat, m.etat.fichiers[0]!));
  await synchroniser(nc, m, O);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/oatmeal-stout-91bc-v2.beerjson`), "Stout du dimanche");
  assert.equal(m.etat.suivis["oatmeal-stout-91bc-v2.beerjson"]?.distant?.etag, nc.fichiers.get(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`)!.etag);
  assert.equal(m.etat.suivis["oatmeal-stout-91bc-v2.beerjson"]?.aEnvoyer, false);
});

test("changer de statut déplace le fichier d'un dossier à l'autre sur le Nextcloud (MOVE)", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, "west-coast-ipa-4f20-v3.beerjson", "archivee").tous }));
  await synchroniser(nc, m, O);
  assert.ok(nc.journal.some((l) => l.startsWith("MOVE Brassage/recettes/production/west-coast-ipa-4f20-v3.beerjson → Brassage/recettes/archives/")));
  assert.ok(nc.fichiers.has(`${R}/archives/west-coast-ipa-4f20-v3.beerjson`));
  assert.ok(!nc.fichiers.has(`${R}/production/west-coast-ipa-4f20-v3.beerjson`));
  assert.equal(m.etat.suivis["west-coast-ipa-4f20-v3.beerjson"]?.distant?.statut, "archivee");
});

test("changé ailleurs, rien à envoyer ici : l'appareil prend la nouvelle version ; déplacé ailleurs : il suit", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  nc.ecrireAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`, texteDuFichier(changerNom("Stout de l’ordinateur")(exemple("oatmeal-stout"))));
  nc.deplacerAilleurs(`${R}/production/west-coast-ipa-4f20-v3.beerjson`, `${R}/archives/west-coast-ipa-4f20-v3.beerjson`);
  const r = await synchroniser(nc, m, O);
  assert.equal(r.recues, 2);
  assert.equal(m.etat.fichiers.find((f) => f.fichier === "oatmeal-stout-91bc-v2.beerjson")?.recette.name, "Stout de l’ordinateur");
  assert.equal(m.etat.fichiers.find((f) => f.fichier === "west-coast-ipa-4f20-v3.beerjson")?.statut, "archivee");
  assert.equal(nc.journal.filter((l) => l.startsWith("PUT") || l.startsWith("MOVE")).length, 2, "rien d'autre n'est envoyé que la première fois");
});

test("une recette créée ailleurs arrive sur l'appareil ; un fichier illisible est laissé de côté et signalé", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([]);
  nc.ecrireAilleurs(`${R}/brouillons/blonde-0a7d.beerjson`, texteDuFichier(changerNom("Blonde")(exemple("cascade-pale-ale"))));
  nc.ecrireAilleurs(`${R}/brouillons/abime.beerjson`, "pas du json");
  nc.ecrireAilleurs(`${R}/brouillons/notes.txt`, "autre chose");
  const r = await synchroniser(nc, m, O);
  assert.deepEqual(m.etat.fichiers.map((f) => [f.fichier, f.statut, f.recette.name]), [["blonde-0a7d.beerjson", "brouillon", "Blonde"]]);
  assert.deepEqual(r.illisibles, ["abime.beerjson"]);
});

test("supprimé ailleurs : retiré de l'appareil, sauf s'il a des modifications à envoyer", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  nc.supprimerAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`);
  nc.supprimerAilleurs(`${R}/production/west-coast-ipa-4f20-v3.beerjson`);
  modifierIci(m, "west-coast-ipa-4f20-v3.beerjson", "IPA gardée");
  const r = await synchroniser(nc, m, O);
  assert.equal(r.retirees, 1);
  assert.deepEqual(m.etat.fichiers.map((f) => f.fichier), ["west-coast-ipa-4f20-v3.beerjson"]);
  assert.equal(nomSurLeServeur(nc, `${R}/production/west-coast-ipa-4f20-v3.beerjson`), "IPA gardée");
});

test("modifiée ici et ailleurs : rien n'est écrasé, la version de l'appareil va à côté en copie de conflit, et le conflit attend un choix", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  nc.ecrireAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`, texteDuFichier(changerNom("Version de l’ordinateur")(exemple("oatmeal-stout"))));
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Version du téléphone");
  const r = await synchroniser(nc, m, O);
  assert.equal(r.conflits, 1);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/oatmeal-stout-91bc-v2.beerjson`), "Version de l’ordinateur", "le Nextcloud n'est pas écrasé");
  const copie = `${R}/essais/oatmeal-stout-91bc-v2 (conflit téléphone 2026-12-03).beerjson`;
  assert.equal(nomSurLeServeur(nc, copie), "Version du téléphone");
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur");
  assert.deepEqual(m.etat.conflits.map((c) => [c.fichier, c.copie, c.recette.name, c.appareil]), [["oatmeal-stout-91bc-v2.beerjson", "oatmeal-stout-91bc-v2 (conflit téléphone 2026-12-03).beerjson", "Version du téléphone", "téléphone"]]);
  // La synchronisation suivante ne recrée pas le conflit.
  const r2 = await synchroniser(nc, m, O);
  assert.equal(r2.conflits, 0);
  assert.equal(m.etat.conflits.length, 1);
});

async function enConflit() {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  nc.ecrireAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`, texteDuFichier(changerNom("Version de l’ordinateur")(exemple("oatmeal-stout"))));
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Version du téléphone");
  await synchroniser(nc, m, O);
  return { nc, m, copie: m.etat.conflits[0]!.copie };
}
const CHEMIN_COPIE = `${R}/essais/oatmeal-stout-91bc-v2 (conflit téléphone 2026-12-03).beerjson`;

test("régler un conflit : garder celle du Nextcloud met la copie à la corbeille", async () => {
  const { nc, m, copie } = await enConflit();
  await resoudreConflit(nc, m, O, copie, "nextcloud");
  assert.deepEqual(nc.corbeille, [CHEMIN_COPIE]);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/oatmeal-stout-91bc-v2.beerjson`), "Version de l’ordinateur");
  assert.equal(m.etat.conflits.length, 0);
});

const CHEMIN_STOUT = `${R}/essais/oatmeal-stout-91bc-v2.beerjson`;
const STOUT_V2 = "oatmeal-stout-91bc-v2.beerjson";
/** Un transport qui note chaque requête entière, en-têtes compris, et peut agir « ailleurs » juste après l'une d'elles. */
function espion(nc: FauxNextcloud, apres?: (r: RequeteDav) => void): Transport & { requetes: RequeteDav[] } {
  const t = {
    requetes: [] as RequeteDav[],
    requete: async (r: RequeteDav) => { t.requetes.push(r); const rep = await nc.requete(r); apres?.(r); return rep; },
  };
  return t;
}
const enTeteDe = (r: RequeteDav | undefined, nom: string) => r?.enTetes?.find(([n]) => n.toLowerCase() === nom)?.[1];
const dansLaCorbeille = (nc: FauxNextcloud) => nc.jetes.map((x) => [x.chemin, (JSON.parse(x.contenu) as { beerjson: { recipes: { name: string }[] } }).beerjson.recipes[0]!.name]);

test("régler un conflit : garder la copie met d'abord la version du Nextcloud à la corbeille, puis la copie prend sa place par déplacement (ticket n° 48)", async () => {
  const { nc, m, copie } = await enConflit();
  const etagLabas = nc.fichiers.get(CHEMIN_STOUT)!.etag, etagCopie = nc.fichiers.get(CHEMIN_COPIE)!.etag;
  const t = espion(nc);
  await resoudreConflit(t, m, O, copie, "copie");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]], "la version écartée est dans la corbeille, pas celle qu'on garde");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version du téléphone");
  assert.ok(!nc.fichiers.has(CHEMIN_COPIE), "la copie a pris la place du fichier");
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version du téléphone");
  assert.equal(m.etat.conflits.length, 0);
  // Rien n'est supprimé ni écrasé sans vérification : la suppression avec If-Match, le déplacement avec Overwrite: F.
  assert.deepEqual(t.requetes.map((r) => r.methode).slice(0, 2), ["DELETE", "MOVE"]);
  assert.ok(!t.requetes.some((r) => r.methode === "PUT"), "aucun envoi par-dessus");
  const [suppression, deplacement] = t.requetes;
  assert.equal(suppression?.chemin, CHEMIN_STOUT);
  assert.equal(enTeteDe(suppression, "if-match"), `"${etagLabas}"`);
  assert.deepEqual([deplacement?.chemin, deplacement?.destination], [CHEMIN_COPIE, CHEMIN_STOUT]);
  assert.equal(enTeteDe(deplacement, "overwrite"), "F");
  assert.equal(enTeteDe(deplacement, "if-match"), `"${etagCopie}"`);
  assert.deepEqual(m.etat.suivis[STOUT_V2], { distant: { statut: "test", etag: nc.fichiers.get(CHEMIN_STOUT)!.etag, modifie: nc.fichiers.get(CHEMIN_STOUT)!.modifie }, aEnvoyer: false });
  const r = await synchroniser(nc, m, O);
  assert.deepEqual([r.envoyees, r.recues, r.conflits, r.retirees], [0, 0, 0, 0], "tout est d'accord ensuite");
});

test("garder la copie, panne entre la suppression et le déplacement : aucune des deux versions n'est perdue, et le conflit se représente", async () => {
  const { nc, m, copie } = await enConflit();
  nc.coupureA = nc.journal.length + 2; // la suppression passe, le déplacement non
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]]);
  assert.equal(nomSurLeServeur(nc, CHEMIN_COPIE), "Version du téléphone", "la copie est toujours là");
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur", "l'appareil garde la version du Nextcloud");
  assert.equal(m.etat.conflits.length, 1, "le conflit attend toujours");
  nc.coupureA = null;
  nc.horsLigne = false;
  const r = await synchroniser(nc, m, O);
  assert.equal(r.retirees, 0, "la recette ne quitte pas l'appareil");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version de l’ordinateur", "la version du Nextcloud y est revenue");
  assert.equal(nomSurLeServeur(nc, CHEMIN_COPIE), "Version du téléphone");
  assert.deepEqual(m.etat.conflits.map((c) => [c.fichier, c.copie]), [[STOUT_V2, copie]], "le conflit se représente, tel qu'avant");
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur");
  // Et le choix se refait.
  await resoudreConflit(nc, m, O, copie, "copie");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version du téléphone");
  assert.equal(m.etat.conflits.length, 0);
  const r2 = await synchroniser(nc, m, O);
  assert.deepEqual([r2.envoyees, r2.recues, r2.conflits, r2.retirees], [0, 0, 0, 0]);
});

test("après la panne, refaire le choix sans synchroniser : le déplacement se termine ; ou garder celle du Nextcloud : elle y retourne", async () => {
  const a = await enConflit();
  a.nc.coupureA = a.nc.journal.length + 2;
  await assert.rejects(resoudreConflit(a.nc, a.m, O, a.copie, "copie"));
  a.nc.coupureA = null;
  a.nc.horsLigne = false;
  await resoudreConflit(a.nc, a.m, O, a.copie, "copie");
  assert.equal(nomSurLeServeur(a.nc, CHEMIN_STOUT), "Version du téléphone");
  assert.deepEqual(dansLaCorbeille(a.nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]], "une seule suppression");
  assert.equal(a.m.etat.conflits.length, 0);

  const b = await enConflit();
  b.nc.coupureA = b.nc.journal.length + 2;
  await assert.rejects(resoudreConflit(b.nc, b.m, O, b.copie, "copie"));
  b.nc.coupureA = null;
  b.nc.horsLigne = false;
  await resoudreConflit(b.nc, b.m, O, b.copie, "nextcloud");
  const r = await synchroniser(b.nc, b.m, O);
  assert.equal(r.retirees, 0);
  assert.equal(b.m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur", "la version choisie reste sur l'appareil");
  assert.equal(nomSurLeServeur(b.nc, CHEMIN_STOUT), "Version de l’ordinateur", "et retourne sur le Nextcloud");
});

test("garder la copie, la réponse à la suppression se perd : la recette en conflit n'est pas retirée de l'appareil, elle est renvoyée", async () => {
  const { nc, m, copie } = await enConflit();
  nc.reponsePerdueA = nc.journal.length + 1; // la suppression se fait là-bas, mais l'appareil ne l'apprend pas
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]]);
  assert.ok(!nc.fichiers.has(CHEMIN_STOUT));
  const r = await synchroniser(nc, m, O);
  assert.equal(r.retirees, 0, "disparue du Nextcloud, mais un conflit attend : elle reste");
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version de l’ordinateur");
  assert.equal(nomSurLeServeur(nc, CHEMIN_COPIE), "Version du téléphone");
  assert.equal(m.etat.conflits.length, 1);
});

test("la réponse à la suppression se perd, puis « Garder celle du Nextcloud » sans synchroniser : la recette reste sur l'appareil et retourne sur le Nextcloud", async () => {
  const { nc, m, copie } = await enConflit();
  nc.reponsePerdueA = nc.journal.length + 1;
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
  assert.equal(m.etat.suivis[STOUT_V2]?.aEnvoyer, true, "l'issue de la suppression est inconnue : la recette est à envoyer");
  await resoudreConflit(nc, m, O, copie, "nextcloud");
  assert.equal(m.etat.conflits.length, 0);
  const r = await synchroniser(nc, m, O);
  assert.equal(r.retirees, 0);
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur", "la recette est toujours sur l'appareil");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version de l’ordinateur", "et elle est retournée sur le Nextcloud");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"], [CHEMIN_COPIE, "Version du téléphone"]]);
});

test("la suppression n'est jamais partie (réseau coupé avant) : la recette, marquée à envoyer, n'est ni perdue ni écrasée, et le choix se refait", async () => {
  const { nc, m, copie } = await enConflit();
  nc.horsLigne = true;
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
  assert.deepEqual(nc.corbeille, []);
  assert.equal(m.etat.suivis[STOUT_V2]?.aEnvoyer, true);
  nc.horsLigne = false;
  await synchroniser(nc, m, O);
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version de l’ordinateur");
  assert.equal(m.etat.conflits.length, 1);
  await resoudreConflit(nc, m, O, copie, "copie");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version du téléphone");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]]);
});

test("garder la copie, la recette n'est plus à sa place sur le Nextcloud (déplacée ou conflit réglé par un autre appareil) : rien ne bouge, l'appli demande de synchroniser", async () => {
  // Un autre appareil a changé son statut : elle est dans un autre dossier.
  const a = await enConflit();
  a.nc.deplacerAilleurs(CHEMIN_STOUT, `${R}/archives/${STOUT_V2}`);
  const avant = a.m.etat;
  await assert.rejects(resoudreConflit(a.nc, a.m, O, a.copie, "copie"), /synchronisez/);
  assert.ok(!a.nc.journal.some((l) => l.startsWith("MOVE")), "la copie ne prend pas la place d'une recette partie ailleurs");
  assert.deepEqual(a.nc.corbeille, []);
  assert.equal(nomSurLeServeur(a.nc, CHEMIN_COPIE), "Version du téléphone");
  assert.equal(nomSurLeServeur(a.nc, `${R}/archives/${STOUT_V2}`), "Version de l’ordinateur");
  assert.equal(a.m.etat, avant, "rien n'a changé sur l'appareil");

  // Un autre appareil règle le même conflit : il a supprimé la version du Nextcloud, et n'a pas encore déplacé la copie.
  const b = await enConflit();
  b.nc.supprimerAilleurs(CHEMIN_STOUT);
  const avantB = b.m.etat;
  await assert.rejects(resoudreConflit(b.nc, b.m, O, b.copie, "copie"), /synchronisez/);
  assert.ok(!b.nc.journal.some((l) => l.startsWith("MOVE")));
  assert.equal(b.m.etat, avantB);
  // Puis il la déplace : le fichier a un autre ETag, rien n'est supprimé.
  b.nc.deplacerAilleurs(CHEMIN_COPIE, CHEMIN_STOUT);
  await assert.rejects(resoudreConflit(b.nc, b.m, O, b.copie, "copie"), /synchronisez/);
  assert.deepEqual(b.nc.corbeille, []);
  assert.equal(nomSurLeServeur(b.nc, CHEMIN_STOUT), "Version du téléphone");
  const r = await synchroniser(b.nc, b.m, O);
  assert.deepEqual([r.retirees, b.m.etat.conflits.length, b.m.etat.fichiers[0]?.recette.name], [0, 0, "Version du téléphone"], "la synchronisation prend ce que l'autre appareil a choisi");
});

test("garder la copie, la recette a encore changé sur le Nextcloud : rien n'est supprimé, et l'appli demande de synchroniser", async () => {
  const { nc, m, copie } = await enConflit();
  nc.ecrireAilleurs(CHEMIN_STOUT, texteDuFichier(changerNom("Encore changée")(exemple("oatmeal-stout"))));
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), /synchronisez/);
  assert.deepEqual(nc.corbeille, []);
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Encore changée");
  assert.equal(nomSurLeServeur(nc, CHEMIN_COPIE), "Version du téléphone");
  assert.ok(!nc.journal.some((l) => l.startsWith("MOVE")), "rien n'est déplacé non plus");
  assert.equal(m.etat.conflits.length, 1);
  assert.equal(m.etat.suivis[STOUT_V2]?.aEnvoyer, false, "rien n'a changé sur l'appareil");
  // Après la synchronisation, l'appareil a la nouvelle version, et le choix se refait.
  await synchroniser(nc, m, O);
  assert.equal(m.etat.fichiers[0]?.recette.name, "Encore changée");
  await resoudreConflit(nc, m, O, copie, "copie");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Encore changée"]]);
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version du téléphone");
});

test("garder la copie sans ETag connu pour la version du Nextcloud : la suppression ne peut pas se vérifier, rien n'est supprimé", async () => {
  const { nc, m, copie } = await enConflit();
  m.modifier((e) => ({ ...e, suivis: { ...e.suivis, [STOUT_V2]: { distant: { statut: "test", etag: null }, aEnvoyer: false } } }));
  const avant = nc.journal.length;
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), /synchronisez/);
  assert.equal(nc.journal.length, avant, "aucune requête n'est partie");
  assert.deepEqual(nc.corbeille, []);
  assert.equal(m.etat.conflits.length, 1);
});

test("garder la copie, un fichier a repris le nom entre la suppression et le déplacement : il n'est pas écrasé (Overwrite: F), et rien n'est perdu", async () => {
  const { nc, m, copie } = await enConflit();
  const t = espion(nc, (r) => { if (r.methode === "DELETE") nc.ecrireAilleurs(CHEMIN_STOUT, texteDuFichier(changerNom("Revenue d’ailleurs")(exemple("oatmeal-stout")))); });
  await assert.rejects(resoudreConflit(t, m, O, copie, "copie"), /synchronisez/);
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Revenue d’ailleurs", "le fichier apparu n'est pas écrasé");
  assert.equal(nomSurLeServeur(nc, CHEMIN_COPIE), "Version du téléphone");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]]);
  assert.equal(m.etat.conflits.length, 1);
});

test("garder la copie, la copie a été réglée ailleurs entre-temps : la version du Nextcloud y retourne à la synchronisation", async () => {
  const { nc, m, copie } = await enConflit();
  nc.supprimerAilleurs(CHEMIN_COPIE);
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), /synchronisez/);
  const r = await synchroniser(nc, m, O);
  assert.equal(r.retirees, 0);
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version de l’ordinateur");
  assert.equal(m.etat.fichiers[0]?.recette.name, "Version de l’ordinateur");
  assert.equal(m.etat.conflits.length, 0);
});

test("une recette supprimée ailleurs, sans conflit en attente, quitte toujours l'appareil", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  nc.supprimerAilleurs(CHEMIN_STOUT);
  const r = await synchroniser(nc, m, O);
  assert.equal(r.retirees, 1);
});

test("régler un conflit : garder les deux fait de la copie une recette à part, nommée d'après son appareil", async () => {
  const { nc, m, copie } = await enConflit();
  await resoudreConflit(nc, m, O, copie, "les-deux");
  assert.equal(m.etat.fichiers.length, 2);
  const seconde = m.etat.fichiers.find((f) => f.fichier !== "oatmeal-stout-91bc-v2.beerjson")!;
  assert.equal(seconde.recette.name, "Version du téléphone (téléphone)");
  assert.equal(seconde.fichier, "version-du-telephone-telephone.beerjson", "le fichier suit le nom de la recette");
  assert.ok(nc.fichiers.has(`${R}/essais/${seconde.fichier}`));
  assert.deepEqual(nc.corbeille, [CHEMIN_COPIE]);
});

test("une copie de conflit laissée par un autre appareil est relevée ; réglée ailleurs, elle disparaît", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  const copie = `${R}/essais/oatmeal-stout-91bc-v2 (conflit ordinateur 2026-12-02).beerjson`;
  nc.ecrireAilleurs(copie, texteDuFichier(changerNom("Version de l’ordinateur")(exemple("oatmeal-stout"))));
  await synchroniser(nc, m, O);
  assert.deepEqual(m.etat.conflits.map((c) => [c.appareil, c.date, c.recette.name]), [["ordinateur", "2026-12-02", "Version de l’ordinateur"]]);
  nc.supprimerAilleurs(copie);
  await synchroniser(nc, m, O);
  assert.equal(m.etat.conflits.length, 0);
});

test("réseau coupé au milieu : ce qui est parti est noté, le reste attend, la synchronisation suivante termine", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  nc.coupureA = 18; // 16 requêtes pour lister et créer les dossiers, le premier envoi passe, le second non
  await assert.rejects(synchroniser(nc, m, O), (e) => e instanceof ErreurNextcloud && e.code === "reseau");
  const envoyes = m.etat.fichiers.filter((f) => !attendEnvoi(m.etat, f)).length;
  assert.equal(envoyes, 1);
  nc.horsLigne = false;
  nc.coupureA = null;
  await synchroniser(nc, m, O);
  assert.ok(!m.etat.fichiers.some((f) => attendEnvoi(m.etat, f)));
  assert.equal(nc.fichiers.size, 2);
});

test("mot de passe refusé : la synchronisation s'arrête net, rien ne change sur l'appareil", async () => {
  const nc = new FauxNextcloud();
  nc.motDePasseRefuse = true;
  const m = magasin([stout()]);
  const avant = structuredClone(m.etat);
  await assert.rejects(synchroniser(nc, m, O), (e) => e instanceof ErreurNextcloud && e.code === "refuse");
  assert.deepEqual(m.etat, avant);
});

test("une recette modifiée pendant son envoi reste à envoyer", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout()]);
  await synchroniser(nc, m, O);
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Première retouche");
  const requete = nc.requete.bind(nc);
  nc.requete = async (r) => {
    const rep = await requete(r);
    if (r.methode === "PUT") modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Seconde retouche, pendant l’envoi");
    return rep;
  };
  await synchroniser(nc, m, O);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/oatmeal-stout-91bc-v2.beerjson`), "Première retouche");
  assert.equal(m.etat.suivis["oatmeal-stout-91bc-v2.beerjson"]?.aEnvoyer, true);
  nc.requete = requete;
  await synchroniser(nc, m, O);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/oatmeal-stout-91bc-v2.beerjson`), "Seconde retouche, pendant l’envoi");
});

test("à la racine du Nextcloud, recettes/ se range directement sous les fichiers du compte", async () => {
  const nc = new FauxNextcloud();
  await synchroniser(nc, magasin([stout()]), { ...O, dossier: "" });
  assert.ok(nc.fichiers.has("recettes/essais/oatmeal-stout-91bc-v2.beerjson"));
});

test("deux appareils : ce que l'un envoie, l'autre le reçoit, statut compris", async () => {
  const nc = new FauxNextcloud();
  const tel = magasin([stout()]);
  const ordi = magasin([]);
  await synchroniser(nc, tel, O);
  await synchroniser(nc, ordi, { ...O, appareil: "ordinateur" });
  assert.deepEqual(ordi.etat.fichiers.map((f) => [f.fichier, f.statut]), [["oatmeal-stout-91bc-v2.beerjson", "test"]]);
  ordi.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, "oatmeal-stout-91bc-v2.beerjson", "production").tous }));
  await synchroniser(nc, ordi, { ...O, appareil: "ordinateur" });
  await synchroniser(nc, tel, O);
  assert.equal(tel.etat.fichiers[0]?.statut, "production");
});

test("renommer une recette ici la déplace sur le Nextcloud (MOVE), toutes versions comprises, sans la recréer", async () => {
  const nc = new FauxNextcloud();
  const v1: FichierRecette = { fichier: "stout.beerjson", statut: "archivee", recette: exemple("oatmeal-stout") };
  const v2: FichierRecette = { fichier: "stout-v2.beerjson", statut: "test", recette: exemple("oatmeal-stout") };
  const m = magasin([v1, v2]);
  await synchroniser(nc, m, O);
  m.modifier((e) => renommerDansLEtat(e, new Map([["stout.beerjson", "stout-du-dimanche.beerjson"], ["stout-v2.beerjson", "stout-du-dimanche-v2.beerjson"]])));
  modifierIci(m, "stout-du-dimanche-v2.beerjson", "Stout du dimanche");
  assert.equal(m.etat.fichiers.filter((f) => attendEnvoi(m.etat, f)).length, 2, "les deux attendent leur renommage");
  nc.journal = [];
  await synchroniser(nc, m, O);
  assert.deepEqual(nc.journal.filter((l) => !l.startsWith("PROPFIND")), [
    "MOVE Brassage/recettes/archives/stout.beerjson → Brassage/recettes/archives/stout-du-dimanche.beerjson",
    "PUT Brassage/recettes/essais/stout-v2.beerjson",
    "MOVE Brassage/recettes/essais/stout-v2.beerjson → Brassage/recettes/essais/stout-du-dimanche-v2.beerjson",
  ]);
  assert.deepEqual([...nc.fichiers.keys()].sort(), [`${R}/archives/stout-du-dimanche.beerjson`, `${R}/essais/stout-du-dimanche-v2.beerjson`]);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/stout-du-dimanche-v2.beerjson`), "Stout du dimanche");
  assert.ok(!m.etat.fichiers.some((f) => attendEnvoi(m.etat, f)));
  assert.deepEqual(m.etat.fichiers.map((f) => f.fichier), ["stout-du-dimanche.beerjson", "stout-du-dimanche-v2.beerjson"], "rien n'est reçu en double");
});

test("renommée ici pendant qu'elle changeait ailleurs : conflit à côté, puis renommage ; rien n'est perdu", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([{ fichier: "stout.beerjson", statut: "test", recette: exemple("oatmeal-stout") }]);
  await synchroniser(nc, m, O);
  nc.ecrireAilleurs(`${R}/essais/stout.beerjson`, texteDuFichier(changerNom("Stout de l’ordinateur")(exemple("oatmeal-stout"))));
  m.modifier((e) => renommerDansLEtat(e, new Map([["stout.beerjson", "stout-du-telephone.beerjson"]])));
  modifierIci(m, "stout-du-telephone.beerjson", "Stout du téléphone");
  await synchroniser(nc, m, O);
  assert.deepEqual(m.etat.conflits.map((c) => [c.fichier, c.recette.name]), [["stout-du-telephone.beerjson", "Stout du téléphone"]]);
  assert.ok(nc.fichiers.has(`${R}/essais/stout-du-telephone.beerjson`), "le fichier est renommé là-bas");
  assert.equal(nomSurLeServeur(nc, `${R}/essais/stout-du-telephone.beerjson`), "Stout de l’ordinateur", "avec la version du Nextcloud");
  assert.ok([...nc.fichiers.keys()].some((k) => k.includes("(conflit téléphone")), "la version de l'appareil attend à côté");
});

test("supprimer une recette : elle part à la corbeille du Nextcloud, et quitte l'autre appareil", async () => {
  const nc = new FauxNextcloud();
  const tel = magasin([stout(), ipa()]);
  await synchroniser(nc, tel, O);
  const pc = magasin([]);
  await synchroniser(nc, pc, O);
  tel.modifier((e) => supprimerDansLEtat(e, "oatmeal-stout-91bc-v2.beerjson"));
  assert.deepEqual(tel.etat.fichiers.map((f) => f.fichier), ["west-coast-ipa-4f20-v3.beerjson"]);
  const r = await synchroniser(nc, tel, O);
  assert.equal(r.supprimees, 1);
  assert.deepEqual(nc.corbeille, [`${R}/essais/oatmeal-stout-91bc-v2.beerjson`]);
  assert.deepEqual(tel.etat.supprimes, []);
  assert.deepEqual(tel.etat.fichiers.map((f) => f.fichier), ["west-coast-ipa-4f20-v3.beerjson"], "elle ne revient pas");
  await synchroniser(nc, pc, O);
  assert.deepEqual(pc.etat.fichiers.map((f) => f.fichier), ["west-coast-ipa-4f20-v3.beerjson"]);
});

test("supprimer une recette modifiée ailleurs entre-temps : elle n'est pas jetée, elle revient", async () => {
  const nc = new FauxNextcloud();
  const tel = magasin([stout()]);
  await synchroniser(nc, tel, O);
  tel.modifier((e) => supprimerDansLEtat(e, "oatmeal-stout-91bc-v2.beerjson"));
  const c = `${R}/essais/oatmeal-stout-91bc-v2.beerjson`;
  nc.ecrireAilleurs(c, texteDuFichier(changerNom("Stout de l’ordinateur")(exemple("oatmeal-stout"))));
  await synchroniser(nc, tel, O);
  assert.equal(nc.corbeille.length, 0);
  assert.equal(tel.etat.fichiers[0]?.recette.name, "Stout de l’ordinateur");
});

test("supprimer une recette, puis en renommer une autre avant de synchroniser : la suppression part quand même", async () => {
  const nc = new FauxNextcloud();
  const tel = magasin([stout(), ipa()]);
  await synchroniser(nc, tel, O);
  // Hors connexion : une suppression, puis le renommage d'une autre recette.
  tel.modifier((e) => supprimerDansLEtat(e, "oatmeal-stout-91bc-v2.beerjson"));
  tel.modifier((e) => renommerDansLEtat(e, new Map([["west-coast-ipa-4f20-v3.beerjson", "ipa-de-la-cote-v3.beerjson"]])));
  assert.deepEqual(tel.etat.supprimes?.map((x) => x.nom), ["oatmeal-stout-91bc-v2.beerjson"], "le renommage garde la suppression en attente");
  const r = await synchroniser(nc, tel, O);
  assert.equal(r.supprimees, 1);
  assert.deepEqual(nc.corbeille, [`${R}/essais/oatmeal-stout-91bc-v2.beerjson`]);
  assert.deepEqual([...nc.fichiers.keys()], [`${R}/production/ipa-de-la-cote-v3.beerjson`]);
  assert.deepEqual(tel.etat.fichiers.map((f) => f.fichier), ["ipa-de-la-cote-v3.beerjson"], "la recette supprimée ne revient pas");
});

test("supprimer une recette jamais envoyée : rien ne part sur le Nextcloud", async () => {
  const nc = new FauxNextcloud();
  const tel = magasin([stout()]);
  tel.modifier((e) => supprimerDansLEtat(e, "oatmeal-stout-91bc-v2.beerjson"));
  assert.deepEqual(tel.etat.supprimes, []);
  await synchroniser(nc, tel, O);
  assert.equal(nc.journal.filter((l) => l.startsWith("DELETE") || l.startsWith("PUT")).length, 0);
});

// ── Garde-fous ────────────────────────────────────────────────────────────────────────────────────────────────────

const pale = (): FichierRecette => ({ fichier: "cascade-pale-ale-77aa.beerjson", statut: "test", recette: exemple("cascade-pale-ale") });
const noms = (m: { etat: EtatSynchro }) => m.etat.fichiers.map((f) => f.fichier).sort();

test("retrait en masse : un dossier de statut disparu, ou au moins deux recettes et plus de la moitié", () => {
  assert.equal(retraitEnMasse(0, 10, true), false, "rien n'a disparu");
  assert.equal(retraitEnMasse(1, 10, false), false, "une recette supprimée ailleurs : le cas de tous les jours");
  assert.equal(retraitEnMasse(1, 1, false), false, "la seule recette, supprimée ailleurs");
  assert.equal(retraitEnMasse(1, 10, true), true, "son dossier a disparu");
  assert.equal(retraitEnMasse(2, 4, false), false, "la moitié, pas plus");
  assert.equal(retraitEnMasse(2, 3, false), true);
  assert.equal(retraitEnMasse(5, 5, false), true, "toutes");
});

test("un dossier de statut disparu du Nextcloud : ses recettes restent sur l'appareil, et le rapport les nomme", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), pale(), ipa()]);
  await synchroniser(nc, m, O);
  // Ailleurs, le dossier des essais est supprimé (ou déplacé) avec ses deux recettes.
  nc.supprimerAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`);
  nc.supprimerAilleurs(`${R}/essais/cascade-pale-ale-77aa.beerjson`);
  nc.dossiers.delete(`${R}/essais`);
  const avant = structuredClone(m.etat.suivis);
  const r = await synchroniser(nc, m, O);
  assert.deepEqual(r.disparues.sort(), ["cascade-pale-ale-77aa.beerjson", "oatmeal-stout-91bc-v2.beerjson"]);
  assert.equal(r.retirees, 0);
  assert.equal(noms(m).length, 3, "rien n'a quitté l'appareil");
  // Ce que l'appareil sait du Nextcloud n'a pas changé ; les deux recettes sont seulement marquées.
  assert.deepEqual(m.etat.suivis, { ...avant, "oatmeal-stout-91bc-v2.beerjson": { ...avant["oatmeal-stout-91bc-v2.beerjson"]!, disparue: true }, "cascade-pale-ale-77aa.beerjson": { ...avant["cascade-pale-ale-77aa.beerjson"]!, disparue: true } });
  assert.ok(!m.etat.fichiers.some((f) => attendEnvoi(m.etat, f)), "et rien n'est renvoyé sans qu'on le demande");
  // La synchronisation suivante le redit, tant que l'utilisateur n'a pas choisi.
  assert.equal((await synchroniser(nc, m, O)).disparues.length, 2);
});

test("recettes disparues en masse : « retirer » les retire de l'appareil", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), pale(), ipa()]);
  await synchroniser(nc, m, O);
  nc.supprimerAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`);
  nc.supprimerAilleurs(`${R}/essais/cascade-pale-ale-77aa.beerjson`);
  assert.equal((await synchroniser(nc, m, O)).disparues.length, 2, "deux sur trois : on demande");
  const r = await synchroniser(nc, m, { ...O, disparues: "retirer" });
  assert.deepEqual([r.retirees, r.disparues.length], [2, 0]);
  assert.deepEqual(noms(m), ["west-coast-ipa-4f20-v3.beerjson"]);
  assert.deepEqual(Object.keys(m.etat.suivis), ["west-coast-ipa-4f20-v3.beerjson"]);
});

test("recettes disparues en masse : « renvoyer » les remet sur le Nextcloud, dans leur dossier recréé", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), pale(), ipa()]);
  await synchroniser(nc, m, O);
  nc.supprimerAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`);
  nc.supprimerAilleurs(`${R}/essais/cascade-pale-ale-77aa.beerjson`);
  nc.dossiers.delete(`${R}/essais`);
  await synchroniser(nc, m, O);
  const r = await synchroniser(nc, m, { ...O, disparues: "renvoyer" });
  assert.deepEqual([r.envoyees, r.retirees, r.disparues.length], [2, 0, 0]);
  assert.equal(nc.fichiers.get(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`)?.contenu, texteDuFichier(exemple("oatmeal-stout")));
  assert.ok(nc.fichiers.has(`${R}/essais/cascade-pale-ale-77aa.beerjson`));
  assert.equal(noms(m).length, 3);
  assert.ok(!m.etat.fichiers.some((f) => attendEnvoi(m.etat, f)));
  assert.equal((await synchroniser(nc, m, O)).disparues.length, 0, "tout est de nouveau en ordre");
});

test("une recette disparue en masse, puis modifiée ici, repart sur le Nextcloud ; l'autre attend toujours qu'on choisisse", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), pale(), ipa()]);
  await synchroniser(nc, m, O);
  nc.supprimerAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`);
  nc.supprimerAilleurs(`${R}/essais/cascade-pale-ale-77aa.beerjson`);
  await synchroniser(nc, m, O);
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Stout gardé");
  const r = await synchroniser(nc, m, O);
  assert.equal(nomSurLeServeur(nc, `${R}/essais/oatmeal-stout-91bc-v2.beerjson`), "Stout gardé");
  // Il n'en reste qu'une de disparue sur trois, mais elle était déjà en attente : elle n'est pas retirée en silence.
  assert.deepEqual([r.disparues, r.retirees], [["cascade-pale-ale-77aa.beerjson"], 0]);
  assert.equal(noms(m).length, 3);
  assert.equal(m.etat.suivis["oatmeal-stout-91bc-v2.beerjson"]?.disparue, undefined, "celle qui est repartie n'attend plus");
});

test("une recette disparue en masse qui reparaît sur le Nextcloud n'attend plus rien", async () => {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), pale(), ipa()]);
  await synchroniser(nc, m, O);
  const texte = nc.fichiers.get(`${R}/essais/cascade-pale-ale-77aa.beerjson`)!.contenu;
  nc.supprimerAilleurs(`${R}/essais/oatmeal-stout-91bc-v2.beerjson`);
  nc.supprimerAilleurs(`${R}/essais/cascade-pale-ale-77aa.beerjson`);
  await synchroniser(nc, m, O);
  // Ailleurs, on la récupère de la corbeille.
  nc.ecrireAilleurs(`${R}/essais/cascade-pale-ale-77aa.beerjson`, texte);
  const r = await synchroniser(nc, m, O);
  assert.deepEqual(r.disparues, ["oatmeal-stout-91bc-v2.beerjson"]);
  assert.equal(m.etat.suivis["cascade-pale-ale-77aa.beerjson"]?.disparue, undefined);
  assert.ok(!attendEnvoi(m.etat, m.etat.fichiers.find((f) => f.fichier === "cascade-pale-ale-77aa.beerjson")!));
});

/** Un Nextcloud qui ne donne aucun ETag : ni dans ses listes, ni dans ses réponses. */
const sansEtag = (nc: FauxNextcloud): Transport => ({
  requete: async (r) => {
    const x = await nc.requete({ ...r, enTetes: (r.enTetes ?? []).filter(([n]) => n.toLowerCase() !== "if-match") });
    return { ...x, enTetes: x.enTetes.filter(([n]) => !/etag/i.test(n)), corps: r.methode === "PROPFIND" ? x.corps.replace(/<d:getetag>[^<]*<\/d:getetag>/g, "") : x.corps };
  },
});

test("sans ETag, une recette changée ici et ailleurs n'est pas écrasée : la version de l'appareil va à côté", async () => {
  const nc = new FauxNextcloud();
  const t = sansEtag(nc);
  const m = magasin([stout()]);
  await synchroniser(t, m, O);
  const c = `${R}/essais/oatmeal-stout-91bc-v2.beerjson`;
  assert.equal(m.etat.suivis["oatmeal-stout-91bc-v2.beerjson"]?.distant?.etag, null, "l'appareil ne connaît aucun ETag");
  nc.ecrireAilleurs(c, texteDuFichier(changerNom("Stout de l’ordinateur")(exemple("oatmeal-stout"))));
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Stout du téléphone");
  nc.journal = [];
  const r = await synchroniser(t, m, O);
  assert.equal(nomSurLeServeur(nc, c), "Stout de l’ordinateur", "la version du Nextcloud est intacte");
  assert.ok(!nc.journal.includes(`PUT ${c}`), "aucun envoi par-dessus");
  assert.equal(r.conflits, 1);
  assert.deepEqual(m.etat.conflits.map((x) => x.recette.name), ["Stout du téléphone"]);
  assert.ok([...nc.fichiers.keys()].some((k) => k.includes("(conflit téléphone")), "la version de l'appareil attend à côté");
});

test("sans ETag, le même changement fait ici et ailleurs ne s'envoie pas, et ne fait pas de conflit", async () => {
  const nc = new FauxNextcloud();
  const t = sansEtag(nc);
  const m = magasin([stout(), ipa()]);
  await synchroniser(t, m, O);
  // Le même changement fait des deux côtés : rien à envoyer.
  const c = `${R}/essais/oatmeal-stout-91bc-v2.beerjson`;
  modifierIci(m, "oatmeal-stout-91bc-v2.beerjson", "Stout du dimanche");
  nc.ecrireAilleurs(c, texteDuFichier(changerNom("Stout du dimanche")(exemple("oatmeal-stout"))));
  nc.journal = [];
  await synchroniser(t, m, O);
  assert.ok(!nc.journal.some((l) => l.startsWith("PUT")), "aucun envoi");
  assert.equal(m.etat.conflits.length, 0);
  assert.ok(!m.etat.fichiers.some((f) => attendEnvoi(m.etat, f)));
});

// ── Ticket n° 50 : ni suppression ni déplacement sans vérifier la version ─────────────────────────────────────────
// Dans ces essais, le faux Nextcloud refuse tout DELETE et tout MOVE sans If-Match (`exigeIfMatch`).

const STOUT_DE_L_ORDINATEUR = () => texteDuFichier(changerNom("Stout de l’ordinateur")(exemple("oatmeal-stout")));
/** L'appareil oublie l'ETag d'une recette qu'il sait sur le Nextcloud. */
const oublierLEtag = (m: Magasin, nom: string) => m.modifier((e) => ({ ...e, suivis: { ...e.suivis, [nom]: { ...e.suivis[nom]!, distant: { ...e.suivis[nom]!.distant!, etag: null } } } }));
/** Un téléphone et un Nextcloud d'accord sur la stout et l'IPA ; le téléphone ne connaît plus l'ETag de la stout. */
async function sansEtagConnu() {
  const nc = new FauxNextcloud();
  const m = magasin([stout(), ipa()]);
  await synchroniser(nc, m, O);
  oublierLEtag(m, STOUT_V2);
  nc.exigeIfMatch = true;
  nc.journal = [];
  return { nc, m };
}
const methodes = (nc: FauxNextcloud, chemin: string) => nc.journal.filter((l) => l.includes(chemin)).map((l) => l.split(" ")[0]);

test("la suppression en attente garde le texte de la recette, jusqu'à ce qu'elle soit partie", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => supprimerDansLEtat(e, STOUT_V2));
  assert.deepEqual(m.etat.supprimes, [{ nom: STOUT_V2, statut: "test", etag: null, texte: texteDuFichier(exemple("oatmeal-stout")) }]);
  await synchroniser(nc, m, O);
  assert.deepEqual(m.etat.supprimes, [], "partie : plus rien n'est gardé");
});

test("suppression d'une recette sans ETag connu, inchangée sur le Nextcloud : elle est lue, comparée, puis part avec If-Match", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => supprimerDansLEtat(e, STOUT_V2));
  const t = espion(nc);
  const r = await synchroniser(t, m, O);
  assert.equal(r.supprimees, 1);
  assert.deepEqual(nc.corbeille, [CHEMIN_STOUT]);
  assert.deepEqual(methodes(nc, CHEMIN_STOUT), ["GET", "DELETE"], "un GET seul pour comparer, puis la suppression");
  const etagLu = "e1";
  assert.equal(enTeteDe(t.requetes.find((x) => x.methode === "DELETE"), "if-match"), `"${etagLu}"`, "l'ETag de la version lue");
  assert.deepEqual(nc.sansIfMatch, []);
  assert.deepEqual(m.etat.fichiers.map((f) => f.fichier), [ipa().fichier], "elle ne revient pas");
});

test("suppression d'une recette sans ETag connu, modifiée ailleurs entre-temps : rien n'est supprimé, la version du Nextcloud revient sur l'appareil", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => supprimerDansLEtat(e, STOUT_V2));
  nc.ecrireAilleurs(CHEMIN_STOUT, STOUT_DE_L_ORDINATEUR());
  const r = await synchroniser(nc, m, O);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")), "aucune suppression ne part");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Stout de l’ordinateur");
  assert.equal(m.etat.fichiers.find((f) => f.fichier === STOUT_V2)?.recette.name, "Stout de l’ordinateur", "elle revient");
  assert.equal(m.etat.suivis[STOUT_V2]?.distant?.etag, nc.fichiers.get(CHEMIN_STOUT)!.etag, "avec son ETag");
  assert.deepEqual([m.etat.conflits.length, r.conflits], [0, 0], "sans écran « Deux versions »");
  assert.ok(![...nc.fichiers.keys()].some((k) => k.includes("(conflit")), "ni copie à côté");
  assert.deepEqual(m.etat.supprimes, []);
});

test("modifiée ailleurs entre la lecture et la suppression : If-Match la refuse, elle revient", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => supprimerDansLEtat(e, STOUT_V2));
  const t = espion(nc, (r) => { if (r.methode === "GET" && r.chemin === CHEMIN_STOUT) nc.ecrireAilleurs(CHEMIN_STOUT, STOUT_DE_L_ORDINATEUR()); });
  await synchroniser(t, m, O);
  assert.deepEqual(nc.corbeille, []);
  assert.deepEqual(nc.sansIfMatch, []);
  assert.equal(m.etat.fichiers.find((f) => f.fichier === STOUT_V2)?.recette.name, "Stout de l’ordinateur");
});

test("une suppression en attente d'avant ce changement, sans ETag ni texte gardé : rien à comparer, rien n'est supprimé, la recette revient", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => ({ ...supprimerDansLEtat(e, STOUT_V2), supprimes: [{ nom: STOUT_V2, statut: "test", etag: null }] }));
  await synchroniser(nc, m, O);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")));
  assert.ok(m.etat.fichiers.some((f) => f.fichier === STOUT_V2), "elle revient");
});

test("suppression, et le Nextcloud ne donne aucun ETag : rien ne part, la suppression attend, et la synchronisation suivante réessaie", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => supprimerDansLEtat(e, STOUT_V2));
  nc.etagsTus = "partout";
  const r = await synchroniser(nc, m, O);
  assert.equal(r.supprimees, 0);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")), "rien ne part");
  assert.equal(m.etat.supprimes?.length, 1, "la suppression attend");
  assert.deepEqual(m.etat.fichiers.map((f) => f.fichier), [ipa().fichier], "inchangée là-bas, la recette ne revient pas");
  nc.etagsTus = null;
  await synchroniser(nc, m, O);
  assert.deepEqual(nc.corbeille, [CHEMIN_STOUT]);
  assert.deepEqual(nc.sansIfMatch, []);
  assert.deepEqual(m.etat.supprimes, []);
});

test("déplacement de statut sans ETag connu, inchangée sur le Nextcloud : il part, avec If-Match", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
  await synchroniser(nc, m, O);
  assert.ok(nc.fichiers.has(`${R}/brouillons/${STOUT_V2}`));
  assert.ok(!nc.fichiers.has(CHEMIN_STOUT));
  assert.deepEqual(nc.sansIfMatch, []);
  assert.equal(m.etat.suivis[STOUT_V2]?.distant?.statut, "brouillon");
});

test("renommage sans ETag connu, inchangée sur le Nextcloud : il part, avec If-Match", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => renommerDansLEtat(e, new Map([[STOUT_V2, "stout-du-dimanche-v2.beerjson"]])));
  await synchroniser(nc, m, O);
  assert.ok(nc.fichiers.has(`${R}/essais/stout-du-dimanche-v2.beerjson`));
  assert.ok(!nc.fichiers.has(CHEMIN_STOUT));
  assert.deepEqual(nc.sansIfMatch, []);
});

test("déplacement sans ETag connu, modifiée ici et ailleurs : rien n'est déplacé, un conflit s'ouvre", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
  modifierIci(m, STOUT_V2, "Stout du téléphone");
  nc.ecrireAilleurs(CHEMIN_STOUT, STOUT_DE_L_ORDINATEUR());
  const r = await synchroniser(nc, m, O);
  assert.ok(!nc.journal.some((l) => l.startsWith("MOVE")), "rien n'est déplacé");
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Stout de l’ordinateur");
  assert.equal(r.conflits, 1);
  assert.deepEqual(m.etat.conflits.map((x) => x.recette.name), ["Stout du téléphone"]);
  assert.deepEqual(nc.sansIfMatch, []);
});

test("déplacement sans ETag connu, seulement déplacée ici et changée ailleurs : elle prend le contenu du Nextcloud, puis se déplace avec If-Match", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
  nc.ecrireAilleurs(CHEMIN_STOUT, STOUT_DE_L_ORDINATEUR());
  const r = await synchroniser(nc, m, O);
  assert.equal(nomSurLeServeur(nc, `${R}/brouillons/${STOUT_V2}`), "Stout de l’ordinateur");
  assert.equal(m.etat.fichiers.find((f) => f.fichier === STOUT_V2)?.recette.name, "Stout de l’ordinateur");
  assert.deepEqual([r.conflits, m.etat.conflits.length], [0, 0]);
  assert.deepEqual(nc.sansIfMatch, []);
});

test("déplacement, la liste du Nextcloud ne donne pas d'ETag : le fichier est lu et comparé, puis déplacé avec l'ETag de la version lue", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
  nc.etagsTus = "liste";
  const t = espion(nc);
  await synchroniser(t, m, O);
  assert.deepEqual(methodes(nc, CHEMIN_STOUT).slice(0, 2), ["GET", "MOVE"]);
  assert.equal(enTeteDe(t.requetes.find((x) => x.methode === "MOVE"), "if-match"), '"e1"');
  assert.ok(nc.fichiers.has(`${R}/brouillons/${STOUT_V2}`));
  assert.deepEqual(nc.sansIfMatch, []);
});

test("déplacement, la liste sans ETag, changée ailleurs : seulement déplacée ici, elle prend le contenu puis se déplace ; modifiée ici aussi, conflit et rien ne bouge", async () => {
  {
    const { nc, m } = await sansEtagConnu();
    m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
    nc.ecrireAilleurs(CHEMIN_STOUT, STOUT_DE_L_ORDINATEUR());
    nc.etagsTus = "liste";
    await synchroniser(nc, m, O);
    assert.equal(nomSurLeServeur(nc, `${R}/brouillons/${STOUT_V2}`), "Stout de l’ordinateur");
    assert.equal(m.etat.fichiers.find((f) => f.fichier === STOUT_V2)?.recette.name, "Stout de l’ordinateur");
    assert.equal(m.etat.conflits.length, 0);
    assert.deepEqual(nc.sansIfMatch, []);
  }
  {
    const { nc, m } = await sansEtagConnu();
    m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
    modifierIci(m, STOUT_V2, "Stout du téléphone");
    nc.ecrireAilleurs(CHEMIN_STOUT, STOUT_DE_L_ORDINATEUR());
    nc.etagsTus = "liste";
    await synchroniser(nc, m, O);
    assert.ok(!nc.journal.some((l) => l.startsWith("MOVE")));
    assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Stout de l’ordinateur");
    assert.deepEqual(m.etat.conflits.map((x) => x.recette.name), ["Stout du téléphone"]);
  }
});

test("déplacement, et le Nextcloud ne donne aucun ETag : rien ne part, le déplacement attend", async () => {
  const { nc, m } = await sansEtagConnu();
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, STOUT_V2, "brouillon").tous }));
  nc.etagsTus = "partout";
  await synchroniser(nc, m, O);
  assert.ok(!nc.journal.some((l) => l.startsWith("MOVE")), "rien ne part");
  assert.ok(nc.fichiers.has(CHEMIN_STOUT));
  assert.ok(attendEnvoi(m.etat, m.etat.fichiers.find((f) => f.fichier === STOUT_V2)!), "le déplacement attend");
  nc.etagsTus = null;
  await synchroniser(nc, m, O);
  assert.ok(nc.fichiers.has(`${R}/brouillons/${STOUT_V2}`), "la synchronisation suivante le fait");
  assert.deepEqual(nc.sansIfMatch, []);
});

/** Un conflit dont l'appareil ne connaît pas l'ETag de la copie ; le faux Nextcloud exige If-Match. */
async function copieSansEtag() {
  const x = await enConflit();
  x.m.modifier((e) => ({ ...e, conflits: e.conflits.map((c) => ({ ...c, etag: null })) }));
  x.nc.exigeIfMatch = true;
  x.nc.journal = [];
  return x;
}
const COPIE_CHANGEE = () => texteDuFichier(changerNom("Copie changée ailleurs")(exemple("oatmeal-stout")));
const demandeDeSynchroniser = (e: unknown) => e instanceof ErreurNextcloud && /synchronisez/.test(e.message);

test("garder celle du Nextcloud, copie sans ETag connu et inchangée : elle est lue, comparée, puis part à la corbeille avec If-Match", async () => {
  const { nc, m, copie } = await copieSansEtag();
  await resoudreConflit(nc, m, O, copie, "nextcloud");
  assert.deepEqual(nc.corbeille, [CHEMIN_COPIE]);
  assert.deepEqual(methodes(nc, CHEMIN_COPIE), ["GET", "DELETE"]);
  assert.deepEqual(nc.sansIfMatch, []);
  assert.equal(m.etat.conflits.length, 0);
});

test("garder celle du Nextcloud, la copie n'est plus celle que l'écran a montrée : rien n'est supprimé, l'appli demande de synchroniser, et le choix se refait ensuite", async () => {
  const { nc, m, copie } = await copieSansEtag();
  nc.ecrireAilleurs(CHEMIN_COPIE, COPIE_CHANGEE());
  await assert.rejects(resoudreConflit(nc, m, O, copie, "nextcloud"), demandeDeSynchroniser);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")));
  assert.equal(m.etat.conflits.length, 1, "le conflit attend toujours");
  // La synchronisation relit la copie : l'écran montre la version qui s'y trouve, et le choix se refait.
  await synchroniser(nc, m, O);
  assert.deepEqual(m.etat.conflits.map((c) => [c.recette.name, c.etag]), [["Copie changée ailleurs", nc.fichiers.get(CHEMIN_COPIE)!.etag]]);
  await resoudreConflit(nc, m, O, copie, "nextcloud");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_COPIE, "Copie changée ailleurs"]]);
  assert.deepEqual(nc.sansIfMatch, []);
});

test("garder la copie, copie sans ETag connu et inchangée : le déplacement part avec If-Match", async () => {
  const { nc, m, copie } = await copieSansEtag();
  await resoudreConflit(nc, m, O, copie, "copie");
  assert.deepEqual(dansLaCorbeille(nc), [[CHEMIN_STOUT, "Version de l’ordinateur"]]);
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version du téléphone");
  assert.ok(!nc.fichiers.has(CHEMIN_COPIE));
  assert.deepEqual(nc.sansIfMatch, []);
  assert.equal(m.etat.suivis[STOUT_V2]?.distant?.etag, nc.fichiers.get(CHEMIN_STOUT)!.etag);
  assert.equal(m.etat.conflits.length, 0);
});

test("garder la copie, la copie n'est plus celle que l'écran a montrée : ni la version du Nextcloud ni la copie ne bougent", async () => {
  const { nc, m, copie } = await copieSansEtag();
  nc.ecrireAilleurs(CHEMIN_COPIE, COPIE_CHANGEE());
  await assert.rejects(resoudreConflit(nc, m, O, copie, "copie"), demandeDeSynchroniser);
  assert.deepEqual(nc.corbeille, [], "la version du Nextcloud n'est pas supprimée");
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE") || l.startsWith("MOVE")));
  assert.equal(nomSurLeServeur(nc, CHEMIN_STOUT), "Version de l’ordinateur");
  assert.equal(m.etat.conflits.length, 1);
});

test("garder les deux, la copie n'est plus celle que l'écran a montrée : aucune seconde recette n'est créée, rien n'est supprimé", async () => {
  const { nc, m, copie } = await copieSansEtag();
  nc.ecrireAilleurs(CHEMIN_COPIE, COPIE_CHANGEE());
  await assert.rejects(resoudreConflit(nc, m, O, copie, "les-deux"), demandeDeSynchroniser);
  assert.ok(!nc.journal.some((l) => l.startsWith("PUT") || l.startsWith("DELETE")));
  assert.equal(m.etat.fichiers.length, 1);
});

test("garder les deux, copie sans ETag connu et inchangée : la seconde recette est créée, la copie part avec If-Match", async () => {
  const { nc, m, copie } = await copieSansEtag();
  await resoudreConflit(nc, m, O, copie, "les-deux");
  assert.deepEqual(nc.corbeille, [CHEMIN_COPIE]);
  assert.equal(m.etat.fichiers.length, 2);
  assert.deepEqual(nc.sansIfMatch, []);
});

test("régler un conflit, et le Nextcloud ne donne aucun ETag pour la copie : rien ne part", async () => {
  const { nc, m, copie } = await copieSansEtag();
  nc.etagsTus = "partout";
  for (const choix of ["nextcloud", "copie", "les-deux"] as const) await assert.rejects(resoudreConflit(nc, m, O, copie, choix), demandeDeSynchroniser);
  assert.ok(!nc.journal.some((l) => /^(DELETE|MOVE|PUT)/.test(l)));
  assert.equal(m.etat.conflits.length, 1);
});

test("une copie changée ailleurs, ETag connu : la suppression est refusée (If-Match), l'appli demande de synchroniser", async () => {
  const { nc, m, copie } = await enConflit();
  nc.exigeIfMatch = true;
  nc.ecrireAilleurs(CHEMIN_COPIE, COPIE_CHANGEE());
  await assert.rejects(resoudreConflit(nc, m, O, copie, "nextcloud"), demandeDeSynchroniser);
  assert.deepEqual(nc.corbeille, []);
});

test("avec If-Match exigé, les suppressions, les déplacements et les trois choix d'un conflit de tous les jours passent", async () => {
  const nc = new FauxNextcloud();
  nc.exigeIfMatch = true;
  const m = magasin([stout(), ipa(), pale()]);
  await synchroniser(nc, m, O);
  m.modifier((e) => supprimerDansLEtat(e, pale().fichier));
  m.modifier((e) => ({ ...e, fichiers: changerStatut(e.fichiers, ipa().fichier, "archivee").tous }));
  m.modifier((e) => renommerDansLEtat(e, new Map([[STOUT_V2, "stout-du-dimanche-v2.beerjson"]])));
  await synchroniser(nc, m, O);
  assert.deepEqual([...nc.fichiers.keys()].sort(), [`${R}/archives/${ipa().fichier}`, `${R}/essais/stout-du-dimanche-v2.beerjson`]);
  for (const choix of ["nextcloud", "copie", "les-deux"] as const) {
    const x = await enConflit();
    x.nc.exigeIfMatch = true;
    await resoudreConflit(x.nc, x.m, O, x.copie, choix);
    assert.deepEqual(x.nc.sansIfMatch, [], choix);
  }
  assert.deepEqual(nc.sansIfMatch, []);
});
