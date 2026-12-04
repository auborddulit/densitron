// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { changerBase, chercherReseaux, courbeDe, dateEnFrancais, deuxDernieresAnnees, dernierPrelevement, eauDuHistorique, historiqueDuReseau, regrouperParDate, suiviDe, type DemandeHubeau } from "./hubeau.ts";

// Des réponses à la manière de Hub'eau, pour une commune fictive.
const communes = { count: 4, data: [
  { code_commune: "00000", nom_commune: "Val-Claire", nom_quartier: "Centre", code_reseau: "000000001", nom_reseau: "VAL-CLAIRE CENTRE", annee: "2025" },
  { code_commune: "00000", nom_commune: "Val-Claire", nom_quartier: "Centre", code_reseau: "000000001", nom_reseau: "VAL-CLAIRE CENTRE", annee: "2026" },
  { code_commune: "00000", nom_commune: "Val-Claire", nom_quartier: "Les Hauts", code_reseau: "000000002", nom_reseau: "LES HAUTS", annee: "2024" },
] };
const resultats = { count: 6, data: [
  { code_parametre: "1374", resultat_numerique: 88, libelle_unite: "mg/L", date_prelevement: "2026-10-14T08:30:00Z" },
  { code_parametre: "1374", resultat_numerique: 95, libelle_unite: "mg/L", date_prelevement: "2026-03-02T08:30:00Z" },
  { code_parametre: "1372", resultat_numerique: 9, libelle_unite: "mg/L", date_prelevement: "2026-10-14T08:30:00Z" },
  { code_parametre: "1338", resultat_numerique: 41, libelle_unite: "mg/L", date_prelevement: "2026-03-02T08:30:00Z" },
  { code_parametre: "1337", resultat_numerique: 26, libelle_unite: "mg/L", date_prelevement: "2026-10-14T08:30:00Z" },
  { code_parametre: "1347", resultat_numerique: 21.5, libelle_unite: "°f", date_prelevement: "2026-10-14T08:30:00Z" },
] };

test("Hub'eau : seul le nom de la commune part ; chaque réseau ne paraît qu'une fois, le plus récent d'abord", async () => {
  const demandes: [string, [string, string][]][] = [];
  const demander: DemandeHubeau = async (s, p) => { demandes.push([s, p]); return JSON.stringify(communes); };
  const r = await chercherReseaux(demander, "  Val-Claire ");
  assert.deepEqual(r.map((x) => [x.codeReseau, x.annee]), [["000000001", 2026], ["000000002", 2024]]);
  assert.equal(demandes[0]![0], "communes_udi");
  assert.deepEqual(demandes[0]![1].find(([n]) => n === "nom_commune"), ["nom_commune", "Val-Claire"]);
  assert.deepEqual(await chercherReseaux(demander, " "), []);
});

test("Hub'eau : pour chaque ion, le résultat le plus récent ; le TAC donne les bicarbonates ; ce qui manque se signale", async () => {
  const [reseau] = await chercherReseaux(async () => JSON.stringify(communes), "Val-Claire");
  const p = await dernierPrelevement(async () => JSON.stringify(resultats), reseau!);
  assert.deepEqual(p.eau.ions, { ca: 88, mg: 9, na: 0, so4: 41, cl: 26, hco3: 262.3 });
  assert.deepEqual(p.manquants, ["na"]);
  assert.equal(p.eau.nom, "Robinet · Val-Claire (00000)");
  assert.equal(p.eau.source, "Hub’eau, données du ministère chargé de la Santé : prélèvement du 14 octobre 2026, réseau « VAL-CLAIRE CENTRE »");
});

test("Hub'eau : sans analyse du calcium, ou avec une réponse illisible, l'erreur se dit en français", async () => {
  const [reseau] = await chercherReseaux(async () => JSON.stringify(communes), "Val-Claire");
  await assert.rejects(dernierPrelevement(async () => JSON.stringify({ data: [] }), reseau!), /aucune analyse/);
  await assert.rejects(dernierPrelevement(async () => JSON.stringify({ data: [resultats.data[2]] }), reseau!), /calcium/);
  await assert.rejects(chercherReseaux(async () => "<html>", "Val-Claire"), /illisible/);
  assert.equal(dateEnFrancais("2026-01-01T00:00:00Z"), "1er janvier 2026");
});

// Deux ans et demi de prélèvements trimestriels, à la manière de Hub'eau (fictifs).
const trimestres = ["2024-04-09", "2024-07-15", "2024-10-08", "2025-01-14", "2025-04-09", "2025-07-15", "2025-10-07", "2026-01-13", "2026-04-08", "2026-07-15", "2026-10-14"];
const historique = { data: trimestres.flatMap((d, i) => [
  { code_parametre: "1374", resultat_numerique: 80 + i, date_prelevement: `${d}T08:30:00Z` },
  { code_parametre: "1372", resultat_numerique: 8, date_prelevement: `${d}T08:30:00Z` },
  { code_parametre: "1375", resultat_numerique: 12, date_prelevement: `${d}T08:30:00Z` },
  { code_parametre: "1338", resultat_numerique: i % 2 ? 40 : 36, date_prelevement: `${d}T08:30:00Z` },
  { code_parametre: "1337", resultat_numerique: 24, date_prelevement: `${d}T08:30:00Z` },
  { code_parametre: "1347", resultat_numerique: 20, date_prelevement: `${d}T08:30:00Z` },
]).reverse() };

test("Hub'eau : l'historique garde les deux dernières années, un prélèvement par date, du plus ancien au plus récent", async () => {
  const [reseau] = await chercherReseaux(async () => JSON.stringify(communes), "Val-Claire");
  const demandes: [string, [string, string][]][] = [];
  const h = await historiqueDuReseau(async (s, p) => { demandes.push([s, p]); return JSON.stringify(historique); }, reseau!);
  assert.deepEqual(h.map((p) => p.date), trimestres.slice(3), "les trois prélèvements de plus de deux ans sont laissés");
  assert.deepEqual(h.at(-1)!.ions, { ca: 90, mg: 8, na: 12, so4: 36, cl: 24, hco3: 244 }, "le TAC du jour donne les bicarbonates");
  assert.deepEqual(demandes[0]![1].find(([n]) => n === "code_reseau"), ["code_reseau", "000000001"], "seul le code du réseau part");
  assert.deepEqual(demandes[0]![1].find(([n]) => n === "sort"), ["sort", "desc"], "les plus récents d'abord, si la réponse est coupée");
  // Hub'eau demande de limiter les volumes : le réseau est connu en 2026, on ne demande rien d'avant 2023.
  assert.deepEqual(demandes[0]![1].find(([n]) => n === "date_min_prelevement"), ["date_min_prelevement", "2023-01-01"]);
  assert.equal(demandes.length, 1, "le dernier prélèvement est récent : une seule demande");
});

test("Hub'eau : un réseau analysé de loin en loin se redemande sans la période, pour garder ses deux ans", async () => {
  const [reseau] = await chercherReseaux(async () => JSON.stringify(communes), "Val-Claire");
  const ligne = (d: string, ca: number) => ({ code_parametre: "1374", resultat_numerique: ca, date_prelevement: `${d}T08:30:00Z` });
  // Connu en 2026, mais ses minéraux datent de 2022 et 2023 : la demande bornée à 2023 n'en voit qu'une partie.
  const tout = [ligne("2023-06-12", 70), ligne("2022-11-03", 72), ligne("2021-02-01", 75)];
  const demandes: [string, string][][] = [];
  const demander: DemandeHubeau = async (_s, p) => {
    demandes.push(p);
    const depuis = p.find(([n]) => n === "date_min_prelevement")?.[1];
    return JSON.stringify({ data: tout.filter((l) => !depuis || l.date_prelevement >= depuis) });
  };
  const h = await historiqueDuReseau(demander, reseau!);
  assert.deepEqual(h.map((x) => x.date), ["2022-11-03", "2023-06-12"], "les deux ans comptés depuis le dernier prélèvement, comme avant");
  assert.equal(demandes.length, 2);
  assert.equal(demandes[1]!.some(([n]) => n === "date_min_prelevement"), false, "la seconde demande n'a plus de période");
  // Aucun prélèvement du tout dans la période : même chose.
  const vide: [string, string][][] = [];
  await historiqueDuReseau(async (_s, p) => { vide.push(p); return JSON.stringify({ data: [] }); }, reseau!);
  assert.equal(vide.length, 2);
  // Hub'eau refuse la demande bornée : on redemande sans la période, et une vraie panne se dit toujours.
  let n = 0;
  const refus: DemandeHubeau = async (_s, p) => { n++; if (p.some(([k]) => k === "date_min_prelevement")) throw new Error("Hub’eau a répondu 400"); return JSON.stringify({ data: tout }); };
  assert.deepEqual((await historiqueDuReseau(refus, reseau!)).map((x) => x.date), ["2022-11-03", "2023-06-12"]);
  assert.equal(n, 2);
  await assert.rejects(historiqueDuReseau(async () => { throw new Error("Hub’eau ne répond pas"); }, reseau!), /ne répond pas/);
});

test("Hub'eau : de l'historique, le dernier résultat ou la moyenne, avec min, max et moyenne de chaque ion", async () => {
  const [reseau] = await chercherReseaux(async () => JSON.stringify(communes), "Val-Claire");
  const h = await historiqueDuReseau(async () => JSON.stringify(historique), reseau!);
  const dernier = eauDuHistorique(h, reseau!, "dernier");
  assert.equal(dernier.eau.ions.ca, 90);
  assert.equal(dernier.eau.source, "Hub’eau, données du ministère chargé de la Santé : prélèvement du 14 octobre 2026, réseau « VAL-CLAIRE CENTRE »");
  assert.equal(dernier.eau.base, "dernier");
  assert.equal(dernier.eau.historique, h);
  const moyenne = eauDuHistorique(h, reseau!, "moyenne");
  assert.equal(moyenne.eau.ions.ca, 86.5, "de 83 à 90");
  assert.equal(moyenne.eau.ions.so4, 38);
  assert.equal(moyenne.eau.source, "Hub’eau, données du ministère chargé de la Santé : moyenne de 8 prélèvements, du 14 janvier 2025 au 14 octobre 2026, réseau « VAL-CLAIRE CENTRE »");
  assert.deepEqual(suiviDe(h, "so4"), { valeurs: [40, 36, 40, 36, 40, 36, 40, 36], min: 36, max: 40, moyenne: 38 });
  assert.equal(suiviDe([], "ca"), null);
  // Une eau gardée passe de l'un à l'autre sans redemander Hub'eau ; une analyse saisie, non.
  assert.deepEqual(changerBase(dernier.eau, "moyenne")!.ions, moyenne.eau.ions);
  assert.equal(changerBase(dernier.eau, "moyenne")!.source, moyenne.eau.source);
  assert.equal(changerBase({ nom: "Analyse saisie", source: "Analyse saisie.", ions: dernier.eau.ions }, "moyenne"), null);
});

test("Hub'eau : des lignes bizarres sont laissées de côté sans faire tomber l'historique", () => {
  assert.deepEqual(regrouperParDate([
    { code_parametre: "1374", resultat_numerique: "abc", date_prelevement: "2026-01-01" },
    { code_parametre: "1374", resultat_numerique: -3, date_prelevement: "2026-01-01" },
    { code_parametre: "1374", resultat_numerique: 50, date_prelevement: "pas une date" },
    { code_parametre: "9999", resultat_numerique: 50, date_prelevement: "2026-01-02" },
    { code_parametre: "1374", resultat_numerique: 50, date_prelevement: "2026-01-03T00:00:00Z" },
  ]), [{ date: "2026-01-03", ions: { ca: 50 } }]);
  assert.deepEqual(deuxDernieresAnnees([]), []);
});

test("Hub'eau : la courbe d'un ion va de gauche à droite, la plus haute valeur en haut, le pointillé à la valeur utilisée", () => {
  const c = courbeDe([10, 20, 30], 20, 120, 32);
  assert.equal(c.points, "3,29 60,16 117,3");
  assert.equal(c.repere, 16);
  // Une seule valeur, ou des valeurs égales : la courbe reste dans son cadre.
  assert.equal(courbeDe([5], 5).points, "60,29");
  assert.ok(courbeDe([7, 7, 7], 7).points.split(" ").every((p) => Number(p.split(",")[1]) >= 0 && Number(p.split(",")[1]) <= 32));
});
