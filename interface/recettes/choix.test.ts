// SPDX-License-Identifier: AGPL-3.0-or-later
import assert from "node:assert/strict";
import { test } from "node:test";
import { HOUBLONS, NOMBRE_COURANTS } from "./catalogue.ts";
import { ingredientsUtilises, MONTREES_DU_CATALOGUE, sectionsDuChoix } from "./choix.ts";
import type { EntreeCatalogue } from "./editeur.ts";
import { exemple } from "./essais.ts";

const houblons: EntreeCatalogue[] = HOUBLONS.map((entree) => ({ quoi: "houblon", entree }));

test("choix : les ingrédients de vos recettes, du plus employé au moins employé, une fois par recette", () => {
  const r = [exemple("west-coast-ipa"), exemple("cascade-pale-ale"), exemple("mosaic-smash-neipa")];
  const h = ingredientsUtilises(r, "houblon");
  assert.equal(new Set(h).size, h.length, "chaque nom une fois");
  assert.ok(h.includes("Cascade"));
  // Citra revient deux fois dans la West Coast IPA, mais ne compte qu'une fois pour elle.
  const avecDeuxFois = ingredientsUtilises([exemple("west-coast-ipa")], "houblon");
  assert.equal(avecDeuxFois.filter((n) => n === "Citra").length, 1);
  assert.deepEqual(ingredientsUtilises([], "levure"), []);
});

test("choix : trois sections, sans doublon, la recherche filtre les trois, le catalogue est limité tant qu'on ne cherche pas", () => {
  const courant = HOUBLONS[0]!.name, duCatalogue = HOUBLONS[NOMBRE_COURANTS.houblon + 5]!.name;
  const s = sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [duCatalogue, courant], "");
  assert.deepEqual(s.map((x) => x.titre), ["Dans vos recettes", "Courants", "Catalogue"], "Brewtarget et BeerProto sont nommés dans « À propos » (ticket n° 8)");
  assert.deepEqual(s[0]!.entrees.map((x) => x.entree.name), [duCatalogue, courant], "dans l'ordre de vos recettes");
  assert.ok(!s[1]!.entrees.some((x) => x.entree.name === courant), "pas deux fois");
  assert.ok(!s[2]!.entrees.some((x) => x.entree.name === duCatalogue));
  assert.equal(s[2]!.entrees.length, MONTREES_DU_CATALOGUE);
  assert.equal(s[1]!.entrees.length + s[2]!.entrees.length + s[2]!.autres + 2, houblons.length);
  // Une recherche, sans accents ni majuscules ; une section vide disparaît.
  const r = sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [], "CASCADE");
  assert.ok(r.every((x) => x.entrees.every((e) => /cascade/i.test(e.entree.name))));
  assert.ok(!r.some((x) => x.titre === "Dans vos recettes"));
  assert.deepEqual(sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [], "zzzz"), []);
});

// ── Filtres du choix (ticket n° 10) ─────────────────────────────────────────────────────────────────────────────────
import { FERMENTESCIBLES, LEVURES } from "./catalogue.ts";
import { boutonDuChoix, filtrer, filtresActifs, listeDuBouton, nombreDuCatalogue, pastillesDuChoix, SANS_FILTRE, type Filtres } from "./choix.ts";

const fermentescibles: EntreeCatalogue[] = FERMENTESCIBLES.map((entree) => ({ quoi: "fermentescible", entree }));
const levures: EntreeCatalogue[] = LEVURES.map((entree) => ({ quoi: "levure", entree }));
const ferm = (x: EntreeCatalogue) => x.entree as (typeof FERMENTESCIBLES)[number] & { producer?: string; origin?: string };
const lev = (x: EntreeCatalogue) => x.entree as (typeof LEVURES)[number];
const noms = (xs: EntreeCatalogue[]) => xs.map((x) => x.entree.name);
/** Appuyer sur la pastille qui porte ce texte. */
const appuyer = (quoi: Parameters<typeof pastillesDuChoix>[0], filtres: Filtres, texte: string): Filtres => {
  const p = pastillesDuChoix(quoi, filtres).find((x) => x.texte === texte);
  assert.ok(p, `pastille « ${texte} »`);
  return p.appui;
};
/** Choisir la ligne qui porte ce texte dans la liste du bouton. */
const choisir = (liste: EntreeCatalogue[], filtres: Filtres, texte: string): Filtres => {
  const l = listeDuBouton(liste, filtres).find((x) => x.texte === texte);
  assert.ok(l, `ligne « ${texte} »`);
  return l.appui;
};
const sections = (liste: EntreeCatalogue[], courants: number, utilises: string[], recherche: string, filtres: Filtres) =>
  sectionsDuChoix(liste, courants, utilises, recherche, filtres).flatMap((s) => s.entrees);

test("filtres : les pastilles de chaque liste, « Tous » choisi à l'ouverture", () => {
  assert.deepEqual(pastillesDuChoix("fermentescible", SANS_FILTRE).map((p) => p.texte), ["Tous", "Grains", "Sucres", "Extraits", "Fruits"]);
  assert.deepEqual(pastillesDuChoix("levure", SANS_FILTRE).map((p) => p.texte), ["Toutes", "Sèches", "Liquides", "Ale", "Lager", "Kveik", "Autres"]);
  assert.deepEqual(pastillesDuChoix("houblon", SANS_FILTRE), []);
  assert.deepEqual(pastillesDuChoix("divers", SANS_FILTRE), []);
  assert.deepEqual(pastillesDuChoix("fermentescible", SANS_FILTRE).filter((p) => p.choisie).map((p) => p.texte), ["Tous"]);
  assert.deepEqual(pastillesDuChoix("levure", SANS_FILTRE).filter((p) => p.choisie).map((p) => p.texte), ["Toutes"]);
  assert.deepEqual(boutonDuChoix("fermentescible", SANS_FILTRE), { titre: "Fabricant", valeur: "tous" });
  assert.deepEqual(boutonDuChoix("houblon", SANS_FILTRE), { titre: "Pays", valeur: "tous" });
  assert.deepEqual(boutonDuChoix("levure", SANS_FILTRE), { titre: "Laboratoire", valeur: "tous" });
  assert.equal(boutonDuChoix("divers", SANS_FILTRE), null);
  assert.equal(filtresActifs(SANS_FILTRE), false);
});

test("filtres, fermentescibles : le genre seul, les flocons avec les grains, le miel avec les sucres, les jus avec les fruits", () => {
  const grains = appuyer("fermentescible", SANS_FILTRE, "Grains");
  const g = filtrer(fermentescibles, grains);
  assert.ok(g.length > 300);
  assert.ok(g.every((x) => ["grain", "other"].includes(ferm(x).type)));
  assert.equal(g.length, FERMENTESCIBLES.filter((x) => x.type === "grain" || x.type === "other").length);
  assert.ok(noms(g).includes("Flaked Oat") && noms(g).includes("Balles de riz"), "les « other » (flocons, balles de riz) sont des grains");
  const sucres = filtrer(fermentescibles, appuyer("fermentescible", SANS_FILTRE, "Sucres"));
  assert.ok(noms(sucres).includes("Miel de fleurs") && noms(sucres).includes("Honey"));
  assert.ok(sucres.every((x) => ["sugar", "honey"].includes(ferm(x).type)));
  assert.ok(filtrer(fermentescibles, appuyer("fermentescible", SANS_FILTRE, "Extraits")).every((x) => ["extract", "dry extract"].includes(ferm(x).type)));
  assert.ok(filtrer(fermentescibles, appuyer("fermentescible", SANS_FILTRE, "Fruits")).every((x) => ["fruit", "juice"].includes(ferm(x).type)));
  // Chaque fermentescible entre dans un genre : pas de pastille « Autres ».
  const total = ["Grains", "Sucres", "Extraits", "Fruits"].reduce((n, t) => n + filtrer(fermentescibles, appuyer("fermentescible", SANS_FILTRE, t)).length, 0);
  assert.equal(total, fermentescibles.length);
  // Un seul genre à la fois ; « Tous » revient au début.
  const sucresPuisGrains = appuyer("fermentescible", appuyer("fermentescible", SANS_FILTRE, "Sucres"), "Grains");
  assert.deepEqual(pastillesDuChoix("fermentescible", sucresPuisGrains).filter((p) => p.choisie).map((p) => p.texte), ["Grains"]);
  assert.deepEqual(appuyer("fermentescible", sucresPuisGrains, "Tous"), SANS_FILTRE);
  assert.ok(filtresActifs(grains));
  // Un second appui sur le genre choisi le retire, et revient à « Tous » (réponse du 5 décembre 2026).
  assert.deepEqual(appuyer("fermentescible", grains, "Grains"), SANS_FILTRE);
  assert.deepEqual(pastillesDuChoix("fermentescible", appuyer("fermentescible", grains, "Grains")).filter((p) => p.choisie).map((p) => p.texte), ["Tous"]);
  const grainsBriess = appuyer("fermentescible", choisir(fermentescibles, SANS_FILTRE, "Briess"), "Grains");
  assert.deepEqual(boutonDuChoix("fermentescible", appuyer("fermentescible", grainsBriess, "Grains")), { titre: "Fabricant", valeur: "Briess" }, "le fabricant reste avec « Tous »");
});

test("filtres, fermentescibles : le fabricant seul, avec le genre, et avec la recherche", () => {
  const briess = choisir(fermentescibles, SANS_FILTRE, "Briess");
  const b = filtrer(fermentescibles, briess);
  assert.ok(b.length > 0 && b.every((x) => ferm(x).producer === "Briess"));
  assert.ok(b.some((x) => ferm(x).type === "dry extract"), "« Tous » garde les extraits de Briess");
  assert.deepEqual(boutonDuChoix("fermentescible", briess), { titre: "Fabricant", valeur: "Briess" });
  // Les deux ensemble : les grains de Briess, flocons compris, sans ses extraits.
  const grainsBriess = appuyer("fermentescible", briess, "Grains");
  const gb = filtrer(fermentescibles, grainsBriess);
  assert.ok(gb.length > 0 && gb.length < b.length);
  assert.ok(gb.every((x) => ferm(x).producer === "Briess" && ["grain", "other"].includes(ferm(x).type)));
  assert.ok(noms(gb).includes("Briess - Oat Flakes"));
  assert.deepEqual(boutonDuChoix("fermentescible", grainsBriess), { titre: "Fabricant", valeur: "Briess" }, "le fabricant reste avec « Grains »");
  // Avec la recherche, dans toutes les sections.
  const r = sections(fermentescibles, NOMBRE_COURANTS.fermentescible, [], "caramel", grainsBriess);
  assert.ok(r.length > 0);
  assert.ok(r.every((x) => /caramel/i.test(x.entree.name) && ferm(x).producer === "Briess" && ferm(x).type === "grain"));
  // Un genre sans bouton remet le fabricant à « tous ».
  const sucres = appuyer("fermentescible", briess, "Sucres");
  assert.equal(boutonDuChoix("fermentescible", sucres), null);
  assert.ok(filtrer(fermentescibles, sucres).some((x) => !ferm(x).producer), "le fabricant ne filtre plus");
  assert.deepEqual(boutonDuChoix("fermentescible", appuyer("fermentescible", sucres, "Tous")), { titre: "Fabricant", valeur: "tous" });
});

test("filtres, fermentescibles : « Génériques » ne montre que des grains sans fabricant, flocons compris", () => {
  const liste = listeDuBouton(fermentescibles, SANS_FILTRE);
  assert.deepEqual(liste.slice(0, 2).map((l) => l.texte), ["Tous", "Génériques (sans marque)"]);
  const gen = choisir(fermentescibles, SANS_FILTRE, "Génériques (sans marque)");
  const g = filtrer(fermentescibles, gen);
  assert.ok(g.length > 100);
  assert.ok(g.every((x) => !ferm(x).producer && ["grain", "other"].includes(ferm(x).type)));
  assert.ok(noms(g).includes("Malt Pilsner") && noms(g).includes("Barley Hulls"), "un malt et un « other » sans fabricant");
  assert.ok(!noms(g).includes("Flaked Oat"), "des flocons de The Swaen ne sont pas génériques");
  assert.ok(!noms(g).includes("Honey") && !noms(g).includes("Sucre blanc"), "ni sucre ni fruit, même sans fabricant");
  assert.deepEqual(boutonDuChoix("fermentescible", gen), { titre: "Fabricant", valeur: "génériques" });
});

test("filtres, houblons : le pays seul, avec la recherche ; les houblons sans pays ne se voient qu'avec « tous »", () => {
  const liste = listeDuBouton(houblons, SANS_FILTRE);
  assert.equal(liste[0]!.texte, "Tous");
  assert.equal(liste[0]!.nombre, houblons.length);
  const pays = liste.slice(1).map((l) => l.texte);
  assert.deepEqual(pays, [...pays].sort((a, b) => a.localeCompare(b, "fr")), "par ordre alphabétique");
  assert.ok(pays.includes("Austria/Slovenia"), "un pays double a sa ligne");
  assert.ok(!pays.includes(""), "pas de ligne vide");
  assert.equal(liste.slice(1).reduce((n, l) => n + l.nombre, 0), houblons.length - 2, "les deux houblons sans pays n'ont pas de ligne");
  const tcheque = choisir(houblons, SANS_FILTRE, "Tchéquie");
  const t = filtrer(houblons, tcheque);
  assert.ok(t.length > 0 && t.every((x) => (x.entree as { origin: string }).origin === "Tchéquie"));
  assert.deepEqual(boutonDuChoix("houblon", tcheque), { titre: "Pays", valeur: "Tchéquie" });
  const r = sections(houblons, NOMBRE_COURANTS.houblon, ["Saaz"], "saaz", tcheque);
  assert.ok(r.length > 0 && r.every((x) => /saaz/i.test(x.entree.name) && (x.entree as { origin: string }).origin === "Tchéquie"));
});

test("filtres, levures : la forme et le type se combinent ; une pastille choisie se retire ; « Toutes » remet tout à zéro", () => {
  const seches = appuyer("levure", SANS_FILTRE, "Sèches");
  assert.ok(filtrer(levures, seches).every((x) => lev(x).form === "dry"));
  const lager = appuyer("levure", SANS_FILTRE, "Lager");
  assert.ok(filtrer(levures, lager).every((x) => lev(x).type === "lager"));
  // Les deux groupes ensemble.
  const sechesLager = appuyer("levure", seches, "Lager");
  assert.deepEqual(pastillesDuChoix("levure", sechesLager).filter((p) => p.choisie).map((p) => p.texte), ["Sèches", "Lager"]);
  const sl = filtrer(levures, sechesLager);
  assert.ok(sl.length > 0 && sl.every((x) => lev(x).form === "dry" && lev(x).type === "lager"));
  assert.ok(noms(sl).includes("SafLager W-34/70"));
  // Un choix par groupe : « Liquides » remplace « Sèches ».
  assert.deepEqual(pastillesDuChoix("levure", appuyer("levure", sechesLager, "Liquides")).filter((p) => p.choisie).map((p) => p.texte), ["Liquides", "Lager"]);
  // Appuyer de nouveau retire la pastille.
  assert.deepEqual(pastillesDuChoix("levure", appuyer("levure", sechesLager, "Sèches")).filter((p) => p.choisie).map((p) => p.texte), ["Lager"]);
  assert.deepEqual(appuyer("levure", appuyer("levure", seches, "Sèches"), "Lager"), lager);
  // « Toutes » remet les deux à zéro, et garde le laboratoire.
  const fermentis = choisir(levures, sechesLager, "Fermentis");
  const toutes = appuyer("levure", fermentis, "Toutes");
  assert.deepEqual(pastillesDuChoix("levure", toutes).filter((p) => p.choisie).map((p) => p.texte), ["Toutes"]);
  assert.deepEqual(boutonDuChoix("levure", toutes), { titre: "Laboratoire", valeur: "Fermentis" });
});

test("filtres, levures : wheat va avec Ale ; champagne, lacto, brett, vin, bactéries et other avec Autres", () => {
  const ale = noms(filtrer(levures, appuyer("levure", SANS_FILTRE, "Ale")));
  assert.ok(ale.includes("SafAle WB-06") && ale.includes("WLP300 - Hefeweizen Ale Yeast"));
  const autres = filtrer(levures, appuyer("levure", SANS_FILTRE, "Autres"));
  assert.ok(noms(autres).includes("Champagne") && noms(autres).includes("Lactobacillus") && noms(autres).includes("Sweet Mead"));
  assert.ok(autres.every((x) => !["ale", "wheat", "lager", "kveik"].includes(lev(x).type)));
  const total = ["Ale", "Lager", "Kveik", "Autres"].reduce((n, t) => n + filtrer(levures, appuyer("levure", SANS_FILTRE, t)).length, 0);
  assert.equal(total, levures.length);
});

test("filtres, levures : le laboratoire seul, avec la forme et le type, et avec la recherche", () => {
  const fermentis = choisir(levures, SANS_FILTRE, "Fermentis");
  assert.ok(filtrer(levures, fermentis).every((x) => lev(x).producer === "Fermentis"));
  const tout = appuyer("levure", appuyer("levure", fermentis, "Sèches"), "Ale");
  const r = sections(levures, NOMBRE_COURANTS.levure, ["SafAle US-05"], "safale", tout);
  assert.ok(r.length > 0);
  assert.ok(r.every((x) => /safale/i.test(x.entree.name) && lev(x).producer === "Fermentis" && lev(x).form === "dry" && ["ale", "wheat"].includes(lev(x).type)));
  assert.ok(noms(r).includes("SafAle US-05") && noms(r).includes("SafAle WB-06"));
});

test("filtres : les nombres de la liste sont ceux que le filtre montre ensuite, selon le genre, pas selon la recherche", () => {
  const cas: [EntreeCatalogue[], Filtres][] = [
    [fermentescibles, SANS_FILTRE], [fermentescibles, appuyer("fermentescible", SANS_FILTRE, "Grains")],
    [houblons, SANS_FILTRE],
    [levures, SANS_FILTRE], [levures, appuyer("levure", appuyer("levure", SANS_FILTRE, "Liquides"), "Kveik")],
  ];
  for (const [liste, filtres] of cas) {
    const lignes = listeDuBouton(liste, filtres);
    assert.ok(lignes.length > 2);
    for (const l of lignes) {
      assert.ok(l.nombre > 0, `${l.texte} : une ligne vide ne se montre pas`);
      assert.equal(filtrer(liste, l.appui).length, l.nombre, l.texte);
      // Sans recherche, toutes les sections ensemble montrent ce nombre (le catalogue compte ce qu'il cache).
      const s = sectionsDuChoix(liste, NOMBRE_COURANTS[liste[0]!.quoi], [], "", l.appui);
      assert.equal(s.reduce((n, x) => n + x.entrees.length + x.autres, 0), l.nombre, l.texte);
    }
    const noms = lignes.map((l) => l.texte).filter((t) => t !== "Tous" && !t.startsWith("Génériques"));
    assert.deepEqual(noms, [...noms].sort((a, b) => a.localeCompare(b, "fr")));
  }
  // Le genre change les nombres : Coopers ne fait que des extraits, et n'a pas de ligne avec « Grains ».
  const tous = listeDuBouton(fermentescibles, SANS_FILTRE), grains = listeDuBouton(fermentescibles, appuyer("fermentescible", SANS_FILTRE, "Grains"));
  assert.ok(tous.some((l) => l.texte === "Coopers") && !grains.some((l) => l.texte === "Coopers"));
  assert.ok(grains.find((l) => l.texte === "Briess")!.nombre < tous.find((l) => l.texte === "Briess")!.nombre);
  // Seule la ligne choisie porte la coche.
  const briess = choisir(fermentescibles, SANS_FILTRE, "Briess");
  assert.deepEqual(listeDuBouton(fermentescibles, briess).filter((l) => l.choisie).map((l) => l.texte), ["Briess"]);
  assert.deepEqual(listeDuBouton(fermentescibles, SANS_FILTRE).filter((l) => l.choisie).map((l) => l.texte), ["Tous"]);
  assert.deepEqual(choisir(fermentescibles, briess, "Tous"), SANS_FILTRE);
});

test("filtres : un filtre s'applique aussi à « Dans vos recettes » et aux courants ; rien ne correspond, puis on retire les filtres", () => {
  const usa = choisir(houblons, SANS_FILTRE, "États-Unis");
  const s = sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, ["Saaz", "Cascade"], "", usa);
  assert.deepEqual(s[0]!.entrees.map((x) => x.entree.name), ["Cascade"], "Saaz (Tchéquie) quitte « Dans vos recettes »");
  assert.ok(s.every((x) => x.entrees.every((e) => (e.entree as { origin: string }).origin === "États-Unis")));
  assert.deepEqual(sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [], "saaz (cz", usa), []);
  assert.ok(filtresActifs(usa));
  assert.ok(sectionsDuChoix(houblons, NOMBRE_COURANTS.houblon, [], "saaz (cz", SANS_FILTRE).length > 0);
});

test("filtres : le titre du catalogue compte ce que le filtre laisse passer, tout le catalogue sans filtre, jamais la recherche", () => {
  const courants = NOMBRE_COURANTS.fermentescible;
  assert.equal(nombreDuCatalogue(fermentescibles, courants, SANS_FILTRE), fermentescibles.length - courants);
  const weyermann = choisir(fermentescibles, SANS_FILTRE, "Weyermann");
  const n = nombreDuCatalogue(fermentescibles, courants, weyermann);
  assert.equal(n, filtrer(fermentescibles.slice(courants), weyermann).length);
  assert.ok(n > 0 && n < fermentescibles.length - courants);
  // Sans recherche, c'est ce que montre la section du catalogue, cachées comprises.
  const cat = sectionsDuChoix(fermentescibles, courants, [], "", weyermann).find((x) => x.titre.startsWith("Catalogue"))!;
  assert.equal(cat.entrees.length + cat.autres, n);
  const sechesLager = appuyer("levure", appuyer("levure", SANS_FILTRE, "Sèches"), "Lager");
  assert.equal(nombreDuCatalogue(levures, NOMBRE_COURANTS.levure, sechesLager), filtrer(levures.slice(NOMBRE_COURANTS.levure), sechesLager).length);
});

// ── Mes fournisseurs (ticket n° 11) ─────────────────────────────────────────────────────────────────────────────────
import { filtresDeMesFournisseurs, fournisseursDuCatalogue, porteeDuChoix } from "./choix.ts";
import { REGLAGES_PAR_DEFAUT } from "./reglages.ts";

const RIEN = REGLAGES_PAR_DEFAUT.fournisseurs;
const WEYERMANN = { fabricants: ["Weyermann"], laboratoires: [] };
const marque = (x: EntreeCatalogue) => ((x.entree as { producer?: string }).producer ?? "").trim();
const toutes = (s: ReturnType<typeof sectionsDuChoix>) => s.flatMap((x) => x.entrees);
const catalogueDe = (s: ReturnType<typeof sectionsDuChoix>) => s.find((x) => x.titre === "Catalogue")?.entrees ?? [];

test("mes fournisseurs : rien de coché, la liste est celle d'aujourd'hui, sans lien vers le catalogue", () => {
  for (const [quoi, liste] of [["fermentescible", fermentescibles], ["levure", levures], ["houblon", houblons]] as const) {
    const p = porteeDuChoix(quoi, RIEN, false);
    assert.deepEqual(p, { mes: null, lien: null }, quoi);
    for (const recherche of ["", "pale", "ale"]) {
      assert.deepEqual(sectionsDuChoix(liste, NOMBRE_COURANTS[quoi], [], recherche, SANS_FILTRE, p.mes), sectionsDuChoix(liste, NOMBRE_COURANTS[quoi], [], recherche), `${quoi} « ${recherche} »`);
    }
    assert.deepEqual(listeDuBouton(liste, SANS_FILTRE, p.mes), listeDuBouton(liste, SANS_FILTRE));
    assert.equal(nombreDuCatalogue(liste, NOMBRE_COURANTS[quoi], SANS_FILTRE, p.mes), nombreDuCatalogue(liste, NOMBRE_COURANTS[quoi], SANS_FILTRE));
  }
  // Les houblons et les divers n'ont pas de fournisseur : rien ne les cache, même avec des fournisseurs cochés.
  assert.deepEqual(porteeDuChoix("houblon", { fabricants: ["Weyermann"], laboratoires: ["Fermentis"] }, false), { mes: null, lien: null });
  assert.deepEqual(porteeDuChoix("divers", { fabricants: ["Weyermann"], laboratoires: ["Fermentis"] }, false), { mes: null, lien: null });
});

test("mes fournisseurs : une malterie cochée montre ses malts, les sans marque, les courants et ceux de vos recettes ; pas les autres marques ; toutes les levures", () => {
  const p = porteeDuChoix("fermentescible", WEYERMANN, false);
  assert.ok(p.mes);
  assert.equal(p.lien, "Tout le catalogue");
  const briess = fermentescibles.find((x) => marque(x) === "Briess" && ferm(x).type === "grain")!;
  const courants = NOMBRE_COURANTS.fermentescible;
  // La recherche est vide : le catalogue n'en montre qu'une partie ; on regarde tout ce qu'il garde, par recherches successives.
  const garde = new Set<string>();
  for (const x of fermentescibles) for (const s of sectionsDuChoix(fermentescibles, courants, [briess.entree.name], x.entree.name, SANS_FILTRE, p.mes)) for (const e of s.entrees) garde.add(`${e.entree.name}|${marque(e)}`);
  const s = sectionsDuChoix(fermentescibles, courants, [briess.entree.name], "", SANS_FILTRE, p.mes);
  assert.deepEqual(s.map((x) => x.titre), ["Dans vos recettes", "Courants", "Catalogue"]);
  assert.deepEqual(noms(s[0]!.entrees), [briess.entree.name], "un malt Briess de vos recettes reste visible");
  assert.equal(s[1]!.entrees.length, courants, "les courants, tous");
  const cat = catalogueDe(s);
  assert.ok(cat.length > 0 && cat.every((x) => marque(x) === "" || marque(x) === "Weyermann"), "le catalogue : Weyermann et les sans marque seulement");
  const total = nombreDuCatalogue(fermentescibles, courants, SANS_FILTRE, p.mes);
  assert.equal(total, fermentescibles.slice(courants).filter((x) => marque(x) === "" || marque(x) === "Weyermann").length);
  assert.ok(total < nombreDuCatalogue(fermentescibles, courants, SANS_FILTRE));
  // Les sans marque : sucres, extraits, fruits et grains génériques, tous.
  for (const x of fermentescibles.slice(courants).filter((y) => marque(y) === "")) assert.ok(garde.has(`${x.entree.name}|`), x.entree.name);
  for (const x of fermentescibles.filter((y) => marque(y) === "Weyermann")) assert.ok(garde.has(`${x.entree.name}|Weyermann`), x.entree.name);
  // Les autres marques : seul le malt de vos recettes passe.
  const autres = [...garde].filter((k) => !k.endsWith("|") && !k.endsWith("|Weyermann"));
  assert.deepEqual(autres, [`${briess.entree.name}|Briess`]);
  // Une recherche sur une autre marque ne la montre pas.
  assert.ok(!toutes(sectionsDuChoix(fermentescibles, courants, [], "Castle", SANS_FILTRE, p.mes)).some((x) => marque(x) === "Castle Malting"));
  // Les levures : rien de coché pour elles, toutes restent.
  const l = porteeDuChoix("levure", WEYERMANN, false);
  assert.deepEqual(l, { mes: null, lien: null });
  assert.equal(nombreDuCatalogue(levures, NOMBRE_COURANTS.levure, SANS_FILTRE, l.mes), levures.length - NOMBRE_COURANTS.levure);
});

test("mes fournisseurs : un laboratoire coché garde les levures courantes et celles de vos recettes, et laisse tous les malts", () => {
  const f = { fabricants: [], laboratoires: ["White Labs"] };
  const p = porteeDuChoix("levure", f, false);
  // Une levure Wyeast dont le nom n'appartient qu'à elle : « Dans vos recettes » se reconnaît au nom.
  const wyeast = levures.find((x) => marque(x) === "Wyeast Labs" && levures.filter((y) => y.entree.name === x.entree.name).length === 1)!;
  const s = sectionsDuChoix(levures, NOMBRE_COURANTS.levure, [wyeast.entree.name], "", SANS_FILTRE, p.mes);
  assert.deepEqual(noms(s[0]!.entrees), [wyeast.entree.name]);
  assert.equal(s[1]!.entrees.length, NOMBRE_COURANTS.levure, "les courantes, de Fermentis et Lallemand, restent");
  assert.ok(catalogueDe(s).every((x) => marque(x) === "White Labs" || marque(x) === ""));
  assert.equal(nombreDuCatalogue(levures, NOMBRE_COURANTS.levure, SANS_FILTRE, p.mes), levures.slice(NOMBRE_COURANTS.levure).filter((x) => marque(x) === "White Labs").length);
  assert.deepEqual(porteeDuChoix("fermentescible", f, false), { mes: null, lien: null });
});

test("mes fournisseurs : la liste du bouton suit, vos fournisseurs seulement ou tous ; les filtres du n° 10 s'y ajoutent", () => {
  const f = { fabricants: ["Weyermann", "Briess"], laboratoires: [] };
  const mes = porteeDuChoix("fermentescible", f, false).mes;
  const lignes = listeDuBouton(fermentescibles, SANS_FILTRE, mes);
  assert.deepEqual(lignes.map((l) => l.texte), ["Tous", "Génériques (sans marque)", "Briess", "Weyermann"]);
  assert.deepEqual(lignes.slice(2).map((l) => l.nombre), [80, 49]);
  // Avec « Tout le catalogue », tous les fabricants.
  const tout = porteeDuChoix("fermentescible", f, true);
  assert.deepEqual(tout, { mes: null, lien: "Mes fournisseurs seulement" });
  assert.deepEqual(listeDuBouton(fermentescibles, SANS_FILTRE, tout.mes), listeDuBouton(fermentescibles, SANS_FILTRE));
  // Les pastilles et le bouton se combinent : grains de Briess, puis extraits (Briess en fait aussi), parmi vos fournisseurs.
  const grains = appuyer("fermentescible", SANS_FILTRE, "Grains");
  const grainsBriess = { ...grains, provenance: { nom: "Briess" } };
  const cat = nombreDuCatalogue(fermentescibles, NOMBRE_COURANTS.fermentescible, grainsBriess, mes);
  assert.equal(cat, fermentescibles.slice(NOMBRE_COURANTS.fermentescible).filter((x) => marque(x) === "Briess" && ["grain", "other"].includes(ferm(x).type)).length);
  const extraits = appuyer("fermentescible", SANS_FILTRE, "Extraits");
  assert.ok(toutes(sectionsDuChoix(fermentescibles, NOMBRE_COURANTS.fermentescible, [], "DME", extraits, mes)).every((x) => marque(x) === "Briess" || marque(x) === ""));
  assert.ok(toutes(sectionsDuChoix(fermentescibles, NOMBRE_COURANTS.fermentescible, [], "DME", extraits, null)).some((x) => marque(x) === "Muntons"));
});

test("mes fournisseurs : « Tout le catalogue » montre tout, sans changer le réglage ; revenir oublie un fabricant non coché", () => {
  const reglage = structuredClone(WEYERMANN);
  const tout = porteeDuChoix("fermentescible", reglage, true);
  assert.equal(tout.mes, null);
  assert.deepEqual(sectionsDuChoix(fermentescibles, NOMBRE_COURANTS.fermentescible, [], "malt", SANS_FILTRE, tout.mes), sectionsDuChoix(fermentescibles, NOMBRE_COURANTS.fermentescible, [], "malt"));
  assert.deepEqual(reglage, WEYERMANN, "le réglage n'a pas changé");
  assert.deepEqual(porteeDuChoix("fermentescible", reglage, false).lien, "Tout le catalogue");
  // Briess, choisi dans tout le catalogue, n'est pas coché : revenir à vos fournisseurs remet le bouton à « tous ».
  const mes = porteeDuChoix("fermentescible", reglage, false);
  assert.deepEqual(filtresDeMesFournisseurs({ ...SANS_FILTRE, provenance: { nom: "Briess" } }, mes.mes).provenance, null);
  assert.deepEqual(filtresDeMesFournisseurs({ ...SANS_FILTRE, provenance: { nom: "Weyermann" } }, mes.mes).provenance, { nom: "Weyermann" });
  assert.deepEqual(filtresDeMesFournisseurs({ ...SANS_FILTRE, provenance: { generiques: true } }, mes.mes).provenance, { generiques: true });
  assert.deepEqual(filtresDeMesFournisseurs({ ...SANS_FILTRE, provenance: { nom: "Briess" } }, null).provenance, { nom: "Briess" }, "dans tout le catalogue, rien ne change");
  assert.ok(mes.mes?.has("Weyermann"));
});

test("mes fournisseurs : les listes des Réglages, par ordre alphabétique, avec le nombre d'ingrédients de chacun", () => {
  const fab = fournisseursDuCatalogue(fermentescibles, ["Weyermann", "Une malterie disparue"]);
  assert.equal(fab.length, 40, "les 39 fabricants du catalogue, et celui coché qui n'y est plus, pour pouvoir le décocher");
  assert.deepEqual(fab.map((x) => x.nom), [...fab.map((x) => x.nom)].sort((a, b) => a.localeCompare(b, "fr")));
  assert.deepEqual(fab.find((x) => x.nom === "Weyermann"), { nom: "Weyermann", nombre: 49, coche: true });
  assert.deepEqual(fab.find((x) => x.nom === "Briess"), { nom: "Briess", nombre: 80, coche: false });
  assert.deepEqual(fab.find((x) => x.nom === "Une malterie disparue"), { nom: "Une malterie disparue", nombre: 0, coche: true });
  assert.ok(!fab.some((x) => x.nom === ""), "pas de ligne pour les sans marque");
  const lab = fournisseursDuCatalogue(levures, []);
  assert.equal(lab.length, 20);
  assert.deepEqual(lab.find((x) => x.nom === "White Labs"), { nom: "White Labs", nombre: 116, coche: false });
  assert.ok(lab.every((x) => !x.coche));
});
