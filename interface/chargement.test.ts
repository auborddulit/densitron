// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'animation de chargement (ticket n° 56) : celle du kit, bulle pour bulle ; la grande animation seulement pour une
// première lecture de plus d'une demi-seconde ; l'indicateur compact le temps d'une attente, réussie ou non ; rien ne
// bouge pour qui a demandé moins d'animations.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  BULLES_ECHAPPEES, DELAI_GRANDE_ANIMATION, GRAND, PETIT, PremiereLecture, imageDuTourbillon, lancerTourbillon, pendant, preparerTourbillon, texteDeLecture, type Minuteur,
} from "./chargement.ts";
import { lireDessin, type Cercle } from "./logo.ts";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const KIT = "../docs/densitron-logo-kit/";
const animation = lire(`${KIT}animation/chargement.html`);
const detaille = lireDessin(lire(`${KIT}symbole/densitron-symbol-light.svg`)).symbole.cercles;
const petit = lireDessin(lire(`${KIT}symbole/densitron-symbol-small-light.svg`)).symbole.cercles;
const style = lire("./style.css");

const tableau = (nom: string) => (JSON.parse(new RegExp(`const ${nom}=(\\[\\[.*?\\]\\]);`).exec(animation)![1]!) as number[][]).map(([cx, cy, r]) => ({ cx, cy, r }));
/** Les paramètres que le kit passe à tourbillon(), pour la grande animation et pour l'indicateur compact. */
const parametres = (appel: RegExp) => {
  const corps = appel.exec(animation)![1]!;
  return Object.fromEntries([...corps.matchAll(/(\w+):(-?[\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
};

test("chargement : les bulles sont celles du kit, symbole détaillé puis petite taille", () => {
  // Le symbole détaillé : le corps du tourbillon, puis les trois bulles échappées, dans l'ordre du fichier.
  assert.equal(BULLES_ECHAPPEES, 3);
  assert.deepEqual(detaille, [...tableau("CORPS"), ...tableau("ESC")]);
  assert.deepEqual(petit, tableau("PETIT"));
});

test("chargement : le rythme est celui du kit (3,6 s, et 2,7 s pour l'indicateur compact)", () => {
  assert.deepEqual({ ...GRAND }, parametres(/tourbillon\(document\.getElementById\('grand'\),CORPS,ESC,\{([^}]*)\}\)/));
  assert.deepEqual({ ...PETIT }, parametres(/tourbillon\(s,PETIT,\[\],\{([^}]*)\}\)/));
  assert.equal(GRAND.cycle, 3600);
  assert.equal(PETIT.cycle, 2700);
});

const proche = (a: Cercle[], b: Cercle[]) => a.every((c, i) => Math.abs(c.cx - b[i]!.cx) < 0.01 && Math.abs(c.cy - b[i]!.cy) < 0.01 && Math.abs(c.r - b[i]!.r) < 0.01);

test("chargement : au départ rien n'est dessiné, puis le symbole se forme en entier avant d'être aspiré", () => {
  const bulles = preparerTourbillon(detaille, BULLES_ECHAPPEES, GRAND);
  assert.equal(bulles.length, 64);
  assert.ok(imageDuTourbillon(bulles, GRAND, 0).every((c) => c.r === 0), "à l'instant 0, aucune bulle");
  // Entre l'arrivée de la dernière bulle et le départ de la première, le dessin est exactement celui du kit.
  const forme = imageDuTourbillon(bulles, GRAND, 2200);
  assert.deepEqual(forme, detaille);
  // Pendant l'aspiration, les bulles du corps se rapprochent du centre et rapetissent ; les échappées montent.
  const aspire = imageDuTourbillon(bulles, GRAND, 2700);
  assert.ok(aspire.some((c, i) => c.r < detaille[i]!.r));
  const echappee = aspire[63]!;
  assert.equal(echappee.cx, detaille[63]!.cx);
  assert.ok(echappee.cy < detaille[63]!.cy, "la dernière bulle échappée monte tout droit");
  // Le cycle recommence.
  assert.ok(proche(imageDuTourbillon(bulles, GRAND, GRAND.cycle + 2200), detaille));
});

test("chargement : la petite taille n'a pas de bulle échappée, et se forme en entier", () => {
  const bulles = preparerTourbillon(petit, 0, PETIT);
  assert.deepEqual(imageDuTourbillon(bulles, PETIT, 1650), petit);
  assert.ok(imageDuTourbillon(bulles, PETIT, 0).every((c) => c.r === 0));
});

/** Une fausse horloge d'images : les images demandées, jouées à la main. */
function fausseHorloge() {
  let suivante = 1;
  const demandes = new Map<number, (t: number) => void>();
  return {
    demandes,
    demanderImage: (f: (t: number) => void) => { const id = suivante++; demandes.set(id, f); return id; },
    annulerImage: (id: number) => { demandes.delete(id); },
    jouer(t: number) { const f = [...demandes.values()]; demandes.clear(); for (const x of f) x(t); },
  };
}

test("chargement : l'animation pose chaque image, et s'arrête quand on le demande", () => {
  const h = fausseHorloge();
  const posees: Cercle[][] = [];
  const arreter = lancerTourbillon({ cercles: detaille, echappees: BULLES_ECHAPPEES, parametres: GRAND, reduit: false, poser: (c) => posees.push(c), ...h });
  // La première image est posée tout de suite : pas d'éclair du symbole entier avant que les bulles arrivent.
  assert.equal(posees.length, 1);
  assert.ok(posees[0]!.every((c) => c.r === 0));
  h.jouer(1000); h.jouer(3200);
  assert.equal(posees.length, 3);
  assert.deepEqual(posees[2], detaille, "le temps compte depuis la première image");
  arreter();
  assert.equal(h.demandes.size, 0);
});

test("chargement : avec « réduire les animations », rien ne se déplace", () => {
  const h = fausseHorloge();
  const posees: Cercle[][] = [];
  lancerTourbillon({ cercles: detaille, echappees: BULLES_ECHAPPEES, parametres: GRAND, reduit: true, poser: (c) => posees.push(c), ...h });
  // Le symbole est posé entier, une fois, et aucune image n'est demandée.
  assert.deepEqual(posees, [detaille]);
  assert.equal(h.demandes.size, 0);
  // Les bulles pulsent doucement : seule leur opacité change, et les points de « Ça tourbillonne… » s'arrêtent.
  const reduit = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(style)?.[1] ?? "";
  assert.match(reduit, /\.tourbillon\.anime circle \{ animation: dn-pulse 2s ease-in-out infinite; \}/);
  assert.match(reduit, /\.chargement \.legende i \{ animation: none; opacity: 1; \}/);
  for (const nom of ["dn-pulse", "dn-point"]) {
    const images = new RegExp(`@keyframes ${nom} \\{([^\\n]*)\\}`).exec(style)?.[1] ?? "";
    assert.ok(images.length > 0, nom);
    const proprietes = [...images.matchAll(/\{([^}]*)\}/g)].flatMap((m) => [...m[1]!.matchAll(/([\w-]+):/g)].map((p) => p[1]));
    assert.deepEqual([...new Set(proprietes)], ["opacity"], `${nom} ne change que l'opacité`);
  }
  // Aucune transformation CSS sur les bulles : la position change par les attributs, comme dans le kit.
  assert.doesNotMatch(style.match(/\.tourbillon[^{]*\{[^}]*\}/g)?.join("\n") ?? "", /transform|transition/);
});

/** Un faux minuteur : le temps avance à la main. */
function fauxMinuteur() {
  let maintenant = 0, suivant = 1;
  const attentes = new Map<number, { quand: number; f: () => void }>();
  const minuteur: Minuteur = {
    poser: (f, ms) => { const id = suivant++; attentes.set(id, { quand: maintenant + ms, f }); return id; },
    retirer: (id) => { attentes.delete(id as number); },
  };
  const avancer = (ms: number) => {
    maintenant += ms;
    for (const [id, a] of [...attentes]) if (a.quand <= maintenant) { attentes.delete(id); a.f(); }
  };
  return { minuteur, avancer, attentes };
}

test("chargement : une première lecture de moins d'une demi-seconde ne montre pas la grande animation", () => {
  assert.equal(DELAI_GRANDE_ANIMATION, 500);
  const { minuteur, avancer, attentes } = fauxMinuteur();
  const vus: boolean[] = [];
  const l = new PremiereLecture((v) => vus.push(v), minuteur);
  l.commencer();
  avancer(499);
  l.finir();
  avancer(1000);
  assert.deepEqual(vus, []);
  assert.equal(l.visible, false);
  assert.equal(attentes.size, 0);
});

test("chargement : une première lecture plus longue montre la grande animation, jusqu'à la fin, réussie ou non", () => {
  for (const issue of ["réussie", "échouée"]) {
    const { minuteur, avancer } = fauxMinuteur();
    const vus: boolean[] = [];
    const l = new PremiereLecture((v) => vus.push(v), minuteur);
    l.commencer();
    avancer(500);
    assert.deepEqual(vus, [true], issue);
    assert.equal(l.visible, true);
    avancer(2000);
    l.finir();
    assert.deepEqual(vus, [true, false], issue);
    assert.equal(l.visible, false);
  }
});

test("chargement : une lecture recommencée repart de zéro, sans double minuteur", () => {
  const { minuteur, avancer, attentes } = fauxMinuteur();
  const vus: boolean[] = [];
  const l = new PremiereLecture((v) => vus.push(v), minuteur);
  l.commencer();
  avancer(400);
  l.commencer();
  assert.equal(attentes.size, 1);
  avancer(400);
  assert.deepEqual(vus, []);
  avancer(100);
  assert.deepEqual(vus, [true]);
});

test("chargement : la ligne dit ce qui se lit, et où", () => {
  assert.equal(texteDeLecture("https://cloud.exemple.fr/"), "Lecture des recettes sur cloud.exemple.fr");
});

test("chargement : l'indicateur compact paraît pendant l'attente et disparaît à la fin, réussite ou échec", async () => {
  // Une synchronisation, une recherche Hub'eau ou la lecture d'un dossier : le même suivi.
  const vus: boolean[] = [];
  let finir!: (v: string) => void;
  const attente = pendant(new Promise<string>((r) => { finir = r; }), (v) => vus.push(v));
  assert.deepEqual(vus, [true]);
  finir("lu");
  assert.equal(await attente, "lu");
  assert.deepEqual(vus, [true, false]);

  const vusEchec: boolean[] = [];
  await assert.rejects(pendant(Promise.reject(new Error("Le Nextcloud ne répond pas.")), (v) => vusEchec.push(v)), /ne répond pas/);
  assert.deepEqual(vusEchec, [true, false]);
});
