// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { ecrireMateriel, lireFichierMateriel, MATERIEL_NEUF, texteDuMateriel } from "../recettes/materiel.ts";
import { changerReglage, changerRegle, lireReglagesDuTexte, REGLAGES_PAR_DEFAUT, texteDesReglages } from "../recettes/reglages.ts";
import {
  aEnvoyerDocuments, CHEMIN_REGLAGES, ecrireDocument, ETAT_DOCUMENTS_VIDE, supprimerDocument, synchroniserDocuments,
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
