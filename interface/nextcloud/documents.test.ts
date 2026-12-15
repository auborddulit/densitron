// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { ecrireMateriel, lireFichierMateriel, MATERIEL_NEUF, texteDuMateriel } from "../recettes/materiel.ts";
import { changerReglage, changerRegle, lireReglagesDuTexte, REGLAGES_PAR_DEFAUT, texteDesReglages, volumeSousFauxFondDe } from "../recettes/reglages.ts";
import {
  aEnvoyerDocuments, avecSousFauxFond, CHEMIN_REGLAGES, ecrireDocument, ETAT_DOCUMENTS_VIDE, supprimerDocument, synchroniserDocuments,
  type EtatDocuments, type MagasinDocuments,
} from "./documents.ts";
import { FauxNextcloud } from "./essais-nextcloud.ts";

const O = { dossier: "Brassage", appareil: "téléphone" };
const magasin = (depart: EtatDocuments = ETAT_DOCUMENTS_VIDE): MagasinDocuments & { e: EtatDocuments } => {
  const m = { e: depart, lire: () => m.e, modifier: (f: (e: EtatDocuments) => EtatDocuments) => { m.e = f(m.e); } };
  return m;
};
const serveur = () => {
  const nc = new FauxNextcloud();
  nc.dossiers.add("Brassage");
  return nc;
};
const salle = texteDuMateriel(ecrireMateriel({ ...MATERIEL_NEUF, nom: "Salle", volumeFermenteur: 1200, volumeChaudiere: 1300, volumeCuveEmpatage: 1200 }));

test("documents : un matériel et les réglages partent sur le Nextcloud, puis arrivent sur un autre appareil", async () => {
  const nc = serveur();
  const tel = magasin(ecrireDocument(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle), CHEMIN_REGLAGES, texteDesReglages(REGLAGES_PAR_DEFAUT), ["couleur"]));
  assert.equal(aEnvoyerDocuments(tel.e), 2);
  const r = await synchroniserDocuments(nc, tel, O);
  assert.equal(r.envoyes, 2);
  assert.equal(aEnvoyerDocuments(tel.e), 0);
  assert.ok(nc.fichiers.has("Brassage/materiel/salle.beerjson"), "le dossier materiel/ est créé au besoin");
  assert.ok(nc.fichiers.has("Brassage/reglages-densitron.json"));
  const pc = magasin();
  assert.equal((await synchroniserDocuments(nc, pc, O)).recus, 2);
  assert.equal(lireFichierMateriel(pc.e.textes["materiel/salle.beerjson"]!)?.name, "Salle");
});

test("documents : des réglages différents changés sur deux appareils se fusionnent, sans rien écraser", async () => {
  const nc = serveur();
  const tel = magasin(), pc = magasin();
  tel.e = ecrireDocument(tel.e, CHEMIN_REGLAGES, texteDesReglages(REGLAGES_PAR_DEFAUT));
  await synchroniserDocuments(nc, tel, O);
  await synchroniserDocuments(nc, pc, O);
  // Chacun change un réglage différent, hors connexion.
  const a = changerReglage(lireReglagesDuTexte(tel.e.textes[CHEMIN_REGLAGES]!), "couleur", "SRM");
  tel.e = ecrireDocument(tel.e, CHEMIN_REGLAGES, texteDesReglages(a.reglages), [a.cle]);
  const b = changerRegle(lireReglagesDuTexte(pc.e.textes[CHEMIN_REGLAGES]!), "crystal", () => ({ actif: false }));
  pc.e = ecrireDocument(pc.e, CHEMIN_REGLAGES, texteDesReglages(b.reglages), [b.cle]);
  await synchroniserDocuments(nc, tel, O);
  const r = await synchroniserDocuments(nc, pc, O);
  assert.equal(r.conflits, 1);
  const fusion = lireReglagesDuTexte(nc.fichiers.get("Brassage/reglages-densitron.json")!.contenu);
  assert.equal(fusion.couleur, "SRM");
  assert.equal(fusion.alertes.crystal?.actif, false);
  await synchroniserDocuments(nc, tel, O);
  assert.equal(lireReglagesDuTexte(tel.e.textes[CHEMIN_REGLAGES]!).alertes.crystal?.actif, false, "le téléphone reçoit la fusion");
});

test("documents : un matériel modifié ici et ailleurs garde les deux versions, en deux matériels", async () => {
  const nc = serveur();
  const tel = magasin(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle));
  await synchroniserDocuments(nc, tel, O);
  const ailleurs = texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Salle modifiée ailleurs" });
  nc.ecrireAilleurs("Brassage/materiel/salle.beerjson", ailleurs);
  tel.e = ecrireDocument(tel.e, "materiel/salle.beerjson", texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Salle modifiée ici" }));
  const r = await synchroniserDocuments(nc, tel, O);
  assert.equal(r.conflits, 1);
  assert.equal(tel.e.textes["materiel/salle.beerjson"], ailleurs);
  const copie = Object.keys(tel.e.textes).find((c) => c !== "materiel/salle.beerjson")!;
  assert.equal(lireFichierMateriel(tel.e.textes[copie]!)?.name, "Salle modifiée ici (téléphone)");
  await synchroniserDocuments(nc, tel, O);
  assert.ok(nc.fichiers.has(`Brassage/${copie}`), "la seconde version part à son tour");
});

test("documents : supprimer un matériel le met à la corbeille ; supprimé ailleurs, il quitte l'appareil", async () => {
  const nc = serveur();
  const tel = magasin(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle));
  await synchroniserDocuments(nc, tel, O);
  const pc = magasin();
  await synchroniserDocuments(nc, pc, O);
  tel.e = supprimerDocument(tel.e, "materiel/salle.beerjson");
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, ["Brassage/materiel/salle.beerjson"]);
  assert.deepEqual(tel.e.suivis, {});
  await synchroniserDocuments(nc, pc, O);
  assert.deepEqual(pc.e.textes, {});
  // Un document jamais envoyé se supprime tout de suite.
  assert.deepEqual(supprimerDocument(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/x.beerjson", salle), "materiel/x.beerjson"), ETAT_DOCUMENTS_VIDE);
});

test("documents : un matériel supprimé ici mais modifié ailleurs revient, au lieu d'être jeté", async () => {
  const nc = serveur();
  const tel = magasin(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle));
  await synchroniserDocuments(nc, tel, O);
  tel.e = supprimerDocument(tel.e, "materiel/salle.beerjson");
  nc.ecrireAilleurs("Brassage/materiel/salle.beerjson", salle.replace("Salle", "Salle bis"));
  await synchroniserDocuments(nc, tel, O);
  assert.match(tel.e.textes["materiel/salle.beerjson"]!, /Salle bis/);
  assert.equal(nc.corbeille.length, 0);
});

// ── Ticket n° 49 : des réglages ou des matériels disparus du Nextcloud ne s'effacent pas sans question ────────────
const materielNomme = (nom: string) => texteDuMateriel(ecrireMateriel({ ...MATERIEL_NEUF, nom, volumeFermenteur: 1200, volumeChaudiere: 1300, volumeCuveEmpatage: 1200 }));
const TROIS = ["materiel/salle.beerjson", "materiel/pilote.beerjson", "materiel/cave.beerjson"];
/** Un téléphone et un Nextcloud qui ont les mêmes trois matériels et les mêmes réglages. */
const troisMateriels = async () => {
  const nc = serveur();
  let e = ecrireDocument(ETAT_DOCUMENTS_VIDE, CHEMIN_REGLAGES, texteDesReglages(REGLAGES_PAR_DEFAUT));
  for (const [i, c] of TROIS.entries()) e = ecrireDocument(e, c, materielNomme(["Salle", "Pilote", "Cave"][i]!));
  const tel = magasin(e);
  await synchroniserDocuments(nc, tel, O);
  assert.equal(aEnvoyerDocuments(tel.e), 0);
  return { nc, tel };
};
const retirerLeDossierMateriel = (nc: FauxNextcloud) => {
  for (const c of TROIS) nc.supprimerAilleurs(`Brassage/${c}`);
  nc.dossiers.delete("Brassage/materiel");
};

test("documents : un réglage changé hors connexion, un matériel supprimé hors connexion comptent parmi ce qui attend", async () => {
  const { nc, tel } = await troisMateriels();
  nc.horsLigne = true;
  const a = changerReglage(lireReglagesDuTexte(tel.e.textes[CHEMIN_REGLAGES]!), "couleur", "SRM");
  tel.e = ecrireDocument(tel.e, CHEMIN_REGLAGES, texteDesReglages(a.reglages), [a.cle]);
  assert.equal(aEnvoyerDocuments(tel.e), 1, "le réglage");
  tel.e = supprimerDocument(tel.e, "materiel/cave.beerjson");
  assert.equal(aEnvoyerDocuments(tel.e), 2, "et la suppression");
  await assert.rejects(synchroniserDocuments(nc, tel, O));
  assert.equal(aEnvoyerDocuments(tel.e), 2, "hors connexion, rien n'est parti");
  nc.horsLigne = false;
  await synchroniserDocuments(nc, tel, O);
  assert.equal(aEnvoyerDocuments(tel.e), 0);
});

test("documents : les réglages retirés du Nextcloud restent sur l'appareil, qui les renvoie", async () => {
  const { nc, tel } = await troisMateriels();
  const a = changerReglage(lireReglagesDuTexte(tel.e.textes[CHEMIN_REGLAGES]!), "couleur", "SRM");
  tel.e = ecrireDocument(tel.e, CHEMIN_REGLAGES, texteDesReglages(a.reglages), [a.cle]);
  await synchroniserDocuments(nc, tel, O);
  const texte = tel.e.textes[CHEMIN_REGLAGES]!;
  nc.supprimerAilleurs("Brassage/reglages-densitron.json");
  const r = await synchroniserDocuments(nc, tel, O);
  assert.equal(tel.e.textes[CHEMIN_REGLAGES], texte, "l'appareil les garde");
  assert.equal(nc.fichiers.get("Brassage/reglages-densitron.json")?.contenu, texte, "et les renvoie");
  assert.deepEqual([r.envoyes, r.disparus], [1, []], "sans rien demander");
  assert.equal(aEnvoyerDocuments(tel.e), 0);
  // Même quand on répond « retirer » pour des matériels : les réglages ne s'effacent jamais.
  nc.supprimerAilleurs("Brassage/reglages-densitron.json");
  await synchroniserDocuments(nc, tel, { ...O, disparus: "retirer" });
  assert.equal(tel.e.textes[CHEMIN_REGLAGES], texte);
  assert.equal(nc.fichiers.get("Brassage/reglages-densitron.json")?.contenu, texte);
});

test("documents : le dossier materiel/ retiré du Nextcloud, les matériels restent et le rapport les nomme", async () => {
  const { nc, tel } = await troisMateriels();
  const avant = structuredClone(tel.e);
  retirerLeDossierMateriel(nc);
  const r = await synchroniserDocuments(nc, tel, O);
  assert.deepEqual([...r.disparus].sort(), [...TROIS].sort());
  assert.deepEqual(tel.e.textes, avant.textes, "rien n'est retiré de l'appareil");
  for (const c of TROIS) assert.deepEqual(tel.e.suivis[c], { ...avant.suivis[c]!, disparu: true });
  assert.ok(!TROIS.some((c) => nc.fichiers.has(`Brassage/${c}`)), "rien n'est renvoyé sans réponse");
  assert.equal(aEnvoyerDocuments(tel.e), 0, "ils attendent une réponse, pas un envoi");
  // Sans réponse, la question revient à chaque synchronisation, même si le dossier a été recréé entre-temps.
  assert.equal((await synchroniserDocuments(nc, tel, O)).disparus.length, 3);
});

test("matériels disparus en masse : « renvoyer » les remet sur le Nextcloud, dans leur dossier recréé", async () => {
  const { nc, tel } = await troisMateriels();
  const textes = structuredClone(tel.e.textes);
  retirerLeDossierMateriel(nc);
  await synchroniserDocuments(nc, tel, O);
  const r = await synchroniserDocuments(nc, tel, { ...O, disparus: "renvoyer" });
  assert.deepEqual([r.envoyes, r.disparus], [3, []]);
  for (const c of TROIS) {
    assert.equal(nc.fichiers.get(`Brassage/${c}`)?.contenu, textes[c]);
    assert.deepEqual(tel.e.suivis[c], { etag: nc.fichiers.get(`Brassage/${c}`)!.etag, aEnvoyer: false }, "ils n'attendent plus rien");
  }
  assert.deepEqual(tel.e.textes, textes);
  assert.deepEqual((await synchroniserDocuments(nc, tel, O)).disparus, [], "tout est de nouveau en ordre");
});

test("matériels disparus en masse : « retirer » les retire de l'appareil, et garde les réglages", async () => {
  const { nc, tel } = await troisMateriels();
  retirerLeDossierMateriel(nc);
  await synchroniserDocuments(nc, tel, O);
  const r = await synchroniserDocuments(nc, tel, { ...O, disparus: "retirer" });
  assert.deepEqual(r.disparus, []);
  assert.deepEqual(Object.keys(tel.e.textes), [CHEMIN_REGLAGES]);
  assert.deepEqual(Object.keys(tel.e.suivis), [CHEMIN_REGLAGES]);
  assert.ok(!TROIS.some((c) => nc.fichiers.has(`Brassage/${c}`)), "rien n'est renvoyé");
});

test("documents : un matériel sur trois supprimé ailleurs se retire sans question", async () => {
  const { nc, tel } = await troisMateriels();
  nc.supprimerAilleurs("Brassage/materiel/cave.beerjson");
  const r = await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(r.disparus, []);
  assert.deepEqual(Object.keys(tel.e.textes).sort(), [TROIS[1], TROIS[0], CHEMIN_REGLAGES]);
  assert.equal(tel.e.suivis["materiel/cave.beerjson"], undefined);
});

test("matériels : la règle des recettes, telle quelle (au moins deux et plus de la moitié, ou le dossier)", async () => {
  // Deux sur trois, dossier présent : on demande.
  const deux = await troisMateriels();
  deux.nc.supprimerAilleurs("Brassage/materiel/cave.beerjson");
  deux.nc.supprimerAilleurs("Brassage/materiel/pilote.beerjson");
  assert.deepEqual((await synchroniserDocuments(deux.nc, deux.tel, O)).disparus.sort(), ["materiel/cave.beerjson", "materiel/pilote.beerjson"]);
  assert.equal(Object.keys(deux.tel.e.textes).length, 4);
  // Le seul matériel de l'appareil, supprimé ailleurs, dossier présent : retiré sans question.
  const nc = serveur();
  const tel = magasin(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle));
  await synchroniserDocuments(nc, tel, O);
  nc.supprimerAilleurs("Brassage/materiel/salle.beerjson");
  assert.deepEqual((await synchroniserDocuments(nc, tel, O)).disparus, []);
  assert.deepEqual(tel.e, ETAT_DOCUMENTS_VIDE);
  // Le même, mais son dossier a disparu : on demande.
  const seul = magasin(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle));
  await synchroniserDocuments(nc, seul, O);
  nc.supprimerAilleurs("Brassage/materiel/salle.beerjson");
  nc.dossiers.delete("Brassage/materiel");
  assert.deepEqual((await synchroniserDocuments(nc, seul, O)).disparus, ["materiel/salle.beerjson"]);
});

test("un matériel disparu en masse, puis modifié ici, repart ; un autre qui reparaît là-bas n'attend plus rien", async () => {
  const { nc, tel } = await troisMateriels();
  const cave = tel.e.textes["materiel/cave.beerjson"]!;
  retirerLeDossierMateriel(nc);
  await synchroniserDocuments(nc, tel, O);
  tel.e = ecrireDocument(tel.e, "materiel/salle.beerjson", materielNomme("Salle agrandie"));
  nc.ecrireAilleurs("Brassage/materiel/cave.beerjson", cave);
  const r = await synchroniserDocuments(nc, tel, O);
  // Il n'en reste qu'un de disparu sur trois, mais il attendait déjà une réponse : il n'est pas retiré en silence.
  assert.deepEqual(r.disparus, ["materiel/pilote.beerjson"]);
  assert.match(nc.fichiers.get("Brassage/materiel/salle.beerjson")!.contenu, /Salle agrandie/);
  assert.equal(tel.e.suivis["materiel/salle.beerjson"]?.disparu, undefined);
  assert.equal(tel.e.suivis["materiel/cave.beerjson"]?.disparu, undefined);
  assert.equal(tel.e.suivis["materiel/pilote.beerjson"]?.disparu, true);
});

test("rejoindre un autre dossier : l'appareil quitte les matériels et les réglages de l'ancien, sans question", async () => {
  const { nc, tel } = await troisMateriels();
  nc.dossiers.add("Ailleurs");
  nc.ecrireAilleurs("Ailleurs/materiel/garage.beerjson", materielNomme("Garage"));
  const r = await synchroniserDocuments(nc, tel, { dossier: "Ailleurs", appareil: "téléphone", rejoindre: true });
  assert.deepEqual(r.disparus, []);
  assert.deepEqual(Object.keys(tel.e.textes), ["materiel/garage.beerjson"], "ni les matériels ni les réglages de l'ancien dossier ne restent");
  assert.deepEqual([...nc.fichiers.keys()].filter((c) => c.startsWith("Ailleurs/")), ["Ailleurs/materiel/garage.beerjson"], "et rien n'y est envoyé");
});

// ── Ticket n° 50 : pas de suppression sans vérifier la version ────────────────────────────────────────────────────
// Dans ces essais, le faux Nextcloud refuse tout DELETE et tout MOVE sans If-Match (`exigeIfMatch`).

const SALLE = "materiel/salle.beerjson";
/**
 * Un matériel sur le Nextcloud, supprimé sur l'appareil, dont l'appareil ne connaît pas l'ETag. Un tel suivi ne naît
 * pas de `supprimerDocument` (sans ETag, il croit le matériel jamais envoyé) : il vient d'un suivi écrit autrement.
 */
const supprimeSansEtag = (texte: string | null = salle) => {
  const nc = serveur();
  nc.ecrireAilleurs(`Brassage/${SALLE}`, salle);
  nc.exigeIfMatch = true;
  const tel = magasin({ textes: {}, suivis: { [SALLE]: { etag: null, aEnvoyer: false, supprime: true, ...(texte !== null ? { texte } : {}) } } });
  return { nc, tel };
};

test("documents : un matériel supprimé garde son texte dans le suivi, jusqu'à ce que la suppression soit partie", async () => {
  const nc = serveur();
  nc.exigeIfMatch = true;
  const tel = magasin(ecrireDocument(ETAT_DOCUMENTS_VIDE, SALLE, salle));
  await synchroniserDocuments(nc, tel, O);
  tel.e = supprimerDocument(tel.e, SALLE);
  assert.equal(tel.e.suivis[SALLE]?.texte, salle);
  assert.deepEqual(tel.e.textes, {}, "il n'est plus parmi les matériels de l'appareil");
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, [`Brassage/${SALLE}`]);
  assert.deepEqual(nc.sansIfMatch, []);
  assert.deepEqual(tel.e.suivis, {}, "partie : plus rien n'est gardé");
});

test("documents : suppression d'un matériel sans ETag connu, inchangé sur le Nextcloud : il est lu, comparé, puis part avec If-Match", async () => {
  const { nc, tel } = supprimeSansEtag();
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, [`Brassage/${SALLE}`]);
  assert.deepEqual(nc.journal.filter((l) => l.endsWith(SALLE)).map((l) => l.split(" ")[0]), ["GET", "DELETE"]);
  assert.deepEqual(nc.sansIfMatch, []);
  assert.deepEqual(tel.e, ETAT_DOCUMENTS_VIDE);
});

test("documents : suppression d'un matériel sans ETag connu, modifié ailleurs entre-temps : rien n'est supprimé, la version du Nextcloud revient, sans second matériel", async () => {
  const { nc, tel } = supprimeSansEtag();
  const etag = nc.ecrireAilleurs(`Brassage/${SALLE}`, salle.replace("Salle", "Salle bis"));
  const r = await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")), "aucune suppression ne part");
  assert.deepEqual(Object.keys(tel.e.textes), [SALLE], "un seul matériel");
  assert.match(tel.e.textes[SALLE]!, /Salle bis/);
  assert.deepEqual(tel.e.suivis[SALLE], { etag, aEnvoyer: false });
  assert.deepEqual([r.recus, r.conflits], [1, 0]);
  assert.equal(nc.fichiers.size, 1, "rien n'est écrit à côté");
});

test("documents : une suppression d'avant ce changement, sans ETag ni texte gardé : rien à comparer, le matériel revient", async () => {
  const { nc, tel } = supprimeSansEtag(null);
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")));
  assert.equal(tel.e.textes[SALLE], salle);
});

test("documents : suppression, et le Nextcloud ne donne aucun ETag : rien ne part, la suppression attend, la synchronisation suivante réessaie", async () => {
  const { nc, tel } = supprimeSansEtag();
  nc.etagsTus = "partout";
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, []);
  assert.ok(!nc.journal.some((l) => l.startsWith("DELETE")), "rien ne part");
  assert.equal(tel.e.suivis[SALLE]?.supprime, true, "la suppression attend");
  assert.deepEqual(tel.e.textes, {}, "inchangé là-bas, le matériel ne revient pas");
  nc.etagsTus = null;
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, [`Brassage/${SALLE}`]);
  assert.deepEqual(nc.sansIfMatch, []);
});

test("documents : les réglages supprimés sans ETag connu suivent la même règle", async () => {
  const nc = serveur();
  const texte = texteDesReglages(REGLAGES_PAR_DEFAUT);
  nc.ecrireAilleurs(`Brassage/${CHEMIN_REGLAGES}`, texte);
  nc.exigeIfMatch = true;
  const tel = magasin({ textes: {}, suivis: { [CHEMIN_REGLAGES]: { etag: null, aEnvoyer: false, supprime: true, texte } } });
  await synchroniserDocuments(nc, tel, O);
  assert.deepEqual(nc.corbeille, [`Brassage/${CHEMIN_REGLAGES}`]);
  assert.deepEqual(nc.sansIfMatch, []);
});

// ── Le volume sous le faux fond (ticket n° 105) ─────────────────────────────────────────────────────────────────────

const sousFauxFond = (e: EtatDocuments, chemin: string) => volumeSousFauxFondDe(lireReglagesDuTexte(e.textes[CHEMIN_REGLAGES] ?? null), chemin);

test("faux fond : enregistrer un matériel écrit son entrée dans les réglages, 0 compris ; renommé, il la garde ; supprimé, elle part", () => {
  let e = avecSousFauxFond(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle), "materiel/salle.beerjson", 0);
  assert.equal(sousFauxFond(e, "materiel/salle.beerjson"), 0);
  assert.deepEqual(e.suivis[CHEMIN_REGLAGES]?.changees, ["sousFauxFond.salle.beerjson"], "une clé par matériel, pour la fusion");
  e = avecSousFauxFond(e, "materiel/salle.beerjson", 100);
  // Renommer le matériel réécrit le même fichier : l'entrée reste la sienne.
  e = avecSousFauxFond(ecrireDocument(e, "materiel/salle.beerjson", texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Grande salle" })), "materiel/salle.beerjson", 100);
  assert.equal(sousFauxFond(e, "materiel/salle.beerjson"), 100);
  assert.equal(avecSousFauxFond(e, "materiel/salle.beerjson", 100), e, "rien ne s'écrit quand l'entrée est déjà celle-là");
  e = avecSousFauxFond(supprimerDocument(e, "materiel/salle.beerjson"), "materiel/salle.beerjson", null);
  assert.equal(sousFauxFond(e, "materiel/salle.beerjson"), null);
  assert.deepEqual(lireReglagesDuTexte(e.textes[CHEMIN_REGLAGES]!).sousFauxFond, {});
});

test("faux fond : la suppression d'un matériel retire son entrée des réglages du Nextcloud, même changés ailleurs", async () => {
  const nc = serveur();
  const tel = magasin(avecSousFauxFond(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle), "materiel/salle.beerjson", 100));
  await synchroniserDocuments(nc, tel, O);
  assert.equal(lireReglagesDuTexte(nc.fichiers.get("Brassage/reglages-densitron.json")!.contenu).sousFauxFond["salle.beerjson"], 100);
  // Ailleurs, la couleur change pendant que le téléphone supprime la salle.
  nc.ecrireAilleurs("Brassage/reglages-densitron.json", texteDesReglages({ ...lireReglagesDuTexte(nc.fichiers.get("Brassage/reglages-densitron.json")!.contenu), couleur: "SRM" }));
  tel.e = avecSousFauxFond(supprimerDocument(tel.e, "materiel/salle.beerjson"), "materiel/salle.beerjson", null);
  await synchroniserDocuments(nc, tel, O);
  const la = lireReglagesDuTexte(nc.fichiers.get("Brassage/reglages-densitron.json")!.contenu);
  assert.deepEqual(la.sousFauxFond, {});
  assert.equal(la.couleur, "SRM");
  assert.deepEqual(nc.corbeille, ["Brassage/materiel/salle.beerjson"]);
});

test("faux fond : la copie d'un matériel changé sur deux appareils reçoit le volume sous le faux fond de l'origine", async () => {
  const nc = serveur();
  const tel = magasin(avecSousFauxFond(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle), "materiel/salle.beerjson", 100));
  await synchroniserDocuments(nc, tel, O);
  nc.ecrireAilleurs("Brassage/materiel/salle.beerjson", texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Salle modifiée ailleurs" }));
  tel.e = ecrireDocument(tel.e, "materiel/salle.beerjson", texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Salle modifiée ici" }));
  assert.equal((await synchroniserDocuments(nc, tel, O)).conflits, 1);
  const copie = Object.keys(tel.e.textes).find((c) => c.startsWith("materiel/") && c !== "materiel/salle.beerjson")!;
  assert.equal(sousFauxFond(tel.e, copie), 100, "c'est la même cuve");
  assert.equal(sousFauxFond(tel.e, "materiel/salle.beerjson"), 100);
  await synchroniserDocuments(nc, tel, O);
  const la = lireReglagesDuTexte(nc.fichiers.get("Brassage/reglages-densitron.json")!.contenu);
  assert.equal(volumeSousFauxFondDe(la, copie), 100, "l'entrée de la copie part sur le Nextcloud");
  assert.equal(aEnvoyerDocuments(tel.e), 0);
});

test("faux fond : un matériel d'origine sans entrée donne une copie sans entrée", async () => {
  const nc = serveur();
  const tel = magasin(ecrireDocument(ecrireDocument(ETAT_DOCUMENTS_VIDE, "materiel/salle.beerjson", salle), CHEMIN_REGLAGES, texteDesReglages(REGLAGES_PAR_DEFAUT), ["couleur"]));
  await synchroniserDocuments(nc, tel, O);
  nc.ecrireAilleurs("Brassage/materiel/salle.beerjson", texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Salle modifiée ailleurs" }));
  tel.e = ecrireDocument(tel.e, "materiel/salle.beerjson", texteDuMateriel({ ...lireFichierMateriel(salle)!, name: "Salle modifiée ici" }));
  await synchroniserDocuments(nc, tel, O);
  const copie = Object.keys(tel.e.textes).find((c) => c.startsWith("materiel/") && c !== "materiel/salle.beerjson")!;
  assert.ok(copie);
  assert.equal(sousFauxFond(tel.e, copie), null, "sans entrée : la remarque de la fiche du matériel s'y affichera");
  assert.deepEqual(lireReglagesDuTexte(tel.e.textes[CHEMIN_REGLAGES]!).sousFauxFond, {});
});
