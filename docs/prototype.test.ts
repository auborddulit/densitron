// SPDX-License-Identifier: AGPL-3.0-or-later
// Gardes du prototype (docs/prototype.html) : il tourne seul, sans réseau, aux couleurs du kit,
// ses calculs restent justes sur les recettes d'exemple, et le fichier BeerJSON qu'il montre passe le schéma officiel.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { validateBeerJson, describeErrors } from '#validate';

const page = readFileSync(new URL('./prototype.html', import.meta.url), 'utf8');
const script = page.slice(page.lastIndexOf('<script>') + '<script>'.length, page.lastIndexOf('</script>'));

test('le prototype ne charge rien hors de la page', () => {
  const externes = [...page.matchAll(/(?:src|href)\s*=\s*["']?(https?:)?\/\/|url\(\s*["']?https?:/gi)];
  assert.equal(externes.length, 0, 'aucune ressource extérieure');
  assert.ok(!/<link[^>]+stylesheet/i.test(page), 'aucune feuille de style extérieure');
});

test('le prototype ne change jamais l’adresse de la page, pour tourner aussi dans un cadre d’aperçu', () => {
  // Dans un cadre « srcdoc », « #/recettes » se résout par rapport à la page qui l'affiche : changer l'adresse
  // ouvrirait une autre page dans le cadre (défaut relevé le 3 décembre 2026 : bloqué sur l'animation).
  assert.equal(/location\.(replace|assign)\s*\(|location\.(hash|href)\s*=[^=]/.test(script), false);
});

test('le script du prototype est du JavaScript valide', () => {
  assert.doesNotThrow(() => new vm.Script(script));
});

test('le prototype reprend les couleurs du kit d’identité', () => {
  const css = readFileSync(new URL('./densitron-logo-kit/tokens/tokens.css', import.meta.url), 'utf8')
    .replace('/* SPDX-License-Identifier: AGPL-3.0-or-later */\n', '');
  assert.ok(page.includes(css), 'tokens.css est recopié tel quel');
});

// Les données et les calculs, sans l'interface
const calculs = script.slice(0, script.indexOf('/* — fin des données et des calculs — */'));
const bac = vm.createContext({});
vm.runInContext(`${calculs}
  const fmt = (n, d = 1) => Number(n).toFixed(d);
  const fmtQte = (k) => fmt(k, 2), fmtL = (v) => fmt(v, 1), couleurTexte = (e) => fmt(e, 0);
  const ingredient = (type, id) => ({ malt: MALTS, houblon: HOUBLONS, levure: LEVURES, divers: DIVERS })[type][id] || null;
  const REGLAGES = { unite: 'EBC', amertume: 'Tinseth', couleur: 'Morey' };
  globalThis.recette = (id) => preparerEau(recetteDepuis(RECETTES_DEPART.find((x) => x.id === id)), MATERIELS_DEPART, REGLAGES, PRODUITS_PAR_DEFAUT);
  globalThis.proposer = (depart, style, equilibre, produits) => { const o = objectifEau({ equilibre }, style, 10); const c = proposerSels(depart, o, produits);
    const i = { ...depart }; for (const [k, v] of Object.entries(c)) for (const [ion, mg] of Object.entries(SELS[k].ions)) i[ion] += v * mg; return { c, i, o }; };
  globalThis.essai = (r) => { const x = calculer(r, MATERIELS_DEPART, REGLAGES); return { x, alertes: alertesDe(r, x, {}), fichier: beerjsonDe(r, x) }; };
  globalThis.partage = (r, o) => { const x = calculer(r, MATERIELS_DEPART, REGLAGES); return { md: markdownDe(r, x, o), fichier: beerjsonDe(r, x, { partage: true, notes: !!(o && o.notes) }) }; };
  globalThis.rangeeEau = rangeeEau;
  globalThis.proposerPlages = (depart, style) => { const o = objectifEau({ equilibre: null }, style, 8); const c = proposerSels(depart, o, { gypse: true, chlorure: true });
    const i = { ...depart }; for (const [k, v] of Object.entries(c)) for (const [ion, mg] of Object.entries(SELS[k].ions)) i[ion] += v * mg; return { i, o }; }; globalThis.ionsApres = ionsApres; globalThis.STYLES = STYLES; globalThis.RECETTES_DEPART = RECETTES_DEPART;`, bac);

type Eau = { ph: number; phSansAcide: number; phDI: number; acidePropose: number };
type Chiffres = { di: number; ibu: number; ebc: number; eau: number; tEau: number; avant: number; eauCalc: Eau; houblons: { moment: string; ibu: number }[] };
type Alerte = { regle: string; niveau: string; titre: string; etiquette?: string };
type Recette = { id: string; style: string; houblons: { moment: string; minutes: number; temp?: number }[]; eau: { phCible: number; acideEmpatage: number } };
const B = bac as unknown as { recette: (id: string) => Recette; essai: (r: Recette) => unknown; ionsApres: (d: object, s: object, v: number) => unknown;
  STYLES: Record<string, { di: number[]; ibu: number[] }>; RECETTES_DEPART: { id: string; style: string }[] };
// Les objets nés dans le bac à sable sont recopiés, pour être comparés aux nôtres.
const recopie = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const essai = (r: Recette) => recopie(B.essai(r) as { x: Chiffres; alertes: Alerte[]; fichier: unknown });
const recette = (id: string) => B.recette(id);
type Proposition = { c: Record<string, number>; i: Record<string, number>; o: { so4: number; cl: number; ratio: number; recommande: number } };
const proposer = (depart: object, style: string, equilibre: number | null, produits: object) =>
  recopie((bac as unknown as { proposer: (d: object, s: string, e: number | null, p: object) => Proposition }).proposer(depart, style, equilibre, produits));
const SELS_COURANTS = { gypse: true, chlorure: true };
const EAU_DOUCE = { ca: 12, mg: 1, na: 3, so4: 6, cl: 1, hco3: 38 };

test('Oatmeal Stout : les chiffres des maquettes (couleur 82 EBC, empâtage à 73,3 °C)', () => {
  const { x } = essai(recette('oatmeal-stout-91bc'));
  assert.ok(Math.abs(x.ebc - 82) < 1, `couleur ${x.ebc}`);
  // Depuis le ticket n° 105, l'eau d'empâtage remplit aussi la perte de 1 L du pilote : 15,3 + 1 L, à 73,3 °C au lieu de 73,7.
  assert.ok(Math.abs(x.tEau - 73.3) < 0.1, `eau d’empâtage ${x.tEau}`);
  assert.ok(Math.abs(x.eau - 16.3) < 0.05, `volume d’empâtage ${x.eau}`);
  assert.ok(Math.abs(x.avant - 24.2) < 0.05, `avant ébullition ${x.avant}`);
  assert.ok(x.di > 13 && x.di < 14.5, `DI ${x.di}`);
});

test('Oatmeal Stout : seule la couleur sort du style, en simple signalement « Hors style »', () => {
  const { alertes } = essai(recette('oatmeal-stout-91bc'));
  assert.deepEqual(alertes.map((a) => [a.regle, a.niveau, a.etiquette]), [['style', 'info', 'Hors style']]);
  assert.match(alertes[0]!.titre, /^Couleur/);
});

test('les recettes d’exemple restent dans leur style pour la DI et l’amertume', () => {
  for (const r of B.RECETTES_DEPART) {
    const { x } = essai(recette(r.id)); const s = B.STYLES[r.style]!;
    assert.ok(x.di >= s.di[0]! && x.di <= s.di[1]!, `${r.id} : DI ${x.di}`);
    assert.ok(x.ibu >= s.ibu[0]! && x.ibu <= s.ibu[1]!, `${r.id} : ${x.ibu} IBU`);
  }
});

test('le fichier BeerJSON de chaque recette d’exemple passe le schéma officiel (hopstand, divers, eau, fermentation compris)', () => {
  for (const r of B.RECETTES_DEPART) {
    const { fichier } = essai(recette(r.id));
    const v = validateBeerJson(fichier);
    assert.ok(v.valid, `${r.id} : ${v.valid ? '' : describeErrors(fichier, v.errors)}`);
    assert.ok(!JSON.stringify(fichier).includes('add_to_whirlpool'), `${r.id} : jamais add_to_whirlpool`);
  }
});

test('premier moût, houblon à l’empâtage et grain infusé : réglages par défaut tirés des mesures publiées, et au schéma BeerJSON', () => {
  type H = { ing: string; g: number; aa: number; moment: string; minutes?: number | null };
  type F = { ing: string; kg: number; moment?: string; minutes?: number };
  const r = recette('oatmeal-stout-91bc') as unknown as Recette & { houblons: H[]; fermentescibles: F[]; ebullition: number };
  const h0 = r.houblons[0]!;
  const variante = (h: Partial<H>, f: Partial<F> = {}) => essai({ ...r, houblons: [{ ...h0, ...h }, ...r.houblons.slice(1)],
    fermentescibles: r.fermentescibles.map((x) => (x.ing === 'orge-torrefiee' ? { ...x, ...f } : x)) } as unknown as Recette);
  const ibu = (h: Partial<H>) => (variante(h).x as unknown as { houblons: { ibu: number }[] }).houblons[0]!.ibu;
  // premier moût : toute l'ébullition, plus 10 % (Brewtarget)
  const complete = ibu({ moment: 'ebullition', minutes: r.ebullition });
  assert.ok(Math.abs(ibu({ moment: 'premier-mout', minutes: null }) - 1.1 * complete) < 1e-6);
  // empâtage : 20 % d'une ébullition complète (Justus, 2018 : 9,1 % de rendement contre 44,0 % à 60 min)
  assert.ok(Math.abs(ibu({ moment: 'empatage', minutes: null }) - 0.2 * complete) < 1e-6);
  // grain infusé : 60 % de son extrait, hors de la maische, mais dans la densité avant ébullition
  const empate = variante({}).x as unknown as { grainKg: number; diAvant: number };
  const infuse = variante({}, { moment: 'infusion', minutes: 30 }).x as unknown as { grainKg: number; diAvant: number };
  assert.ok(Math.abs(empate.grainKg - infuse.grainKg - 0.25) < 1e-9, `${empate.grainKg} / ${infuse.grainKg}`);
  // fichier : une étape d'avant ébullition porte le premier moût et l'infusion ; l'ébullition devient l'étape 2
  const { fichier } = variante({ moment: 'premier-mout', minutes: null }, { moment: 'infusion', minutes: 30 });
  const v = validateBeerJson(fichier);
  assert.ok(v.valid, v.valid ? '' : describeErrors(fichier, v.errors));
  type T = { use: string; step?: number };
  const rec = (recopie(fichier) as { beerjson: { recipes: { boil: { boil_steps: { name: string }[] }; ingredients: { hop_additions: { timing: T }[]; fermentable_additions: { name: string; timing: T }[] } }[] } }).beerjson.recipes[0]!;
  assert.equal(rec.boil.boil_steps[0]!.name, 'Montée en température');
  assert.deepEqual(rec.ingredients.hop_additions[0]!.timing.step, 1);
  assert.equal(rec.ingredients.hop_additions[1]!.timing.step, 2);
  assert.deepEqual(rec.ingredients.fermentable_additions.find((f) => f.name === 'Orge torréfiée')!.timing.step, 1);
});

test('ajouts de fermentation à un jour, à une densité ou à un pH, comme le permet BeerJSON', () => {
  type H = { ing: string; moment: string; jours?: number; quand?: string; densite?: number; ph?: number };
  type F = { ing: string; kg: number; moment?: string; quand?: string; densite?: number; ph?: number; jour?: number };
  const r = recette('west-coast-ipa-4f20') as unknown as Recette & { houblons: H[]; fermentescibles: F[]; divers: { ing: string; qte: number; moment: string }[] };
  const k = r.houblons.findIndex((h) => h.moment === 'houblonnage');
  const v = { ...r,
    houblons: r.houblons.map((h, i) => (i === k ? { ...h, quand: 'densite', densite: 4.6 } : h)),
    fermentescibles: [...r.fermentescibles, { ing: 'framboise', kg: 50, quand: 'ph', ph: 4.2 }],
    divers: [...(r.divers || []), { ing: 'protafloc', qte: 10, moment: 'fermentation', quand: 'jour', jour: 5 }] };
  const { fichier } = essai(v as unknown as Recette);
  const val = validateBeerJson(fichier);
  assert.ok(val.valid, val.valid ? '' : describeErrors(fichier, val.errors));
  type T = { use: string; time?: unknown; specific_gravity?: unknown; pH?: unknown; duration?: unknown };
  const ing = (recopie(fichier) as { beerjson: { recipes: { ingredients: { hop_additions: { timing: T }[]; fermentable_additions: { name: string; timing: T }[]; miscellaneous_additions: { timing: T }[] } }[] } }).beerjson.recipes[0]!.ingredients;
  assert.deepEqual(ing.hop_additions[k]!.timing.specific_gravity, { unit: 'plato', value: 4.6 });
  assert.ok(ing.hop_additions[k]!.timing.duration, 'le houblon à cru garde sa durée');
  assert.deepEqual(ing.fermentable_additions.find((f) => f.name === 'Purée de framboise')!.timing, { use: 'add_to_fermentation', pH: { unit: 'pH', value: 4.2 } });
  assert.deepEqual(ing.miscellaneous_additions.at(-1)!.timing, { use: 'add_to_fermentation', time: { unit: 'day', value: 5 } });
});

test('hopstand : à 80 °C, il amère bien moins qu’à l’ébullition, et le fichier en fait une étape de l’ébullition', () => {
  const r = recette('west-coast-ipa-4f20');
  const i = r.houblons.findIndex((h) => h.moment === 'hopstand');
  const { x, fichier } = essai(r);
  const enHopstand = x.houblons[i]!.ibu;
  r.houblons[i]!.moment = 'ebullition';
  const aEbullition = essai(r).x.houblons[i]!.ibu;
  assert.ok(enHopstand > 0 && enHopstand < aEbullition * 0.3, `${enHopstand} contre ${aEbullition} IBU`);
  const rec = (fichier as { beerjson: { recipes: { boil: { boil_steps: { name: string }[] }; ingredients: { hop_additions: { timing: { step?: number } }[] } }[] } }).beerjson.recipes[0]!;
  assert.equal(rec.boil.boil_steps.length, 2);
  assert.match(rec.boil.boil_steps[1]!.name, /^Hopstand à 80/);
  assert.equal(rec.ingredients.hop_additions[i]!.timing.step, 2);
});

test('fermentescibles : chaque ajout compte à son moment, comme dans Brewtarget', () => {
  type F = { ing: string; kg: number; moment?: string; minutes?: number; jour?: number };
  type X = { di: number; diAvant: number; diEquivalente: number; alcool: number };
  const r = recette('double-ipa-mandarina-77e1') as unknown as Recette & { fermentescibles: F[]; ebullition: number };
  const avec = (sucre: Partial<F>) => essai({ ...r, fermentescibles: r.fermentescibles.map((f) => (f.ing === 'sucre' ? { ...f, ...sucre } : f)) } as unknown as Recette);
  const x = (sucre: Partial<F>) => avec(sucre).x as unknown as X;
  const sans = essai({ ...r, fermentescibles: r.fermentescibles.filter((f) => f.ing !== 'sucre') } as unknown as Recette).x as unknown as X;
  // par défaut, le sucre va à l'ébullition 15 min avant la fin, comme dans l'appli (ticket n° 82) : pas dans la densité avant ébullition, mais dans la DI
  const defaut = x({});
  assert.ok(Math.abs(defaut.diAvant - sans.diAvant) < 1e-9, `avant ébullition : ${defaut.diAvant} / ${sans.diAvant}`);
  assert.ok(defaut.di > sans.di + 0.5, `DI : ${defaut.di} / ${sans.di}`);
  // ajouté dès le début de l'ébullition, il est dans la densité avant ébullition
  assert.ok(x({ minutes: r.ebullition }).diAvant > sans.diAvant + 0.5);
  // au fermenteur : ni avant ébullition ni dans la DI, mais dans l'alcool
  const ferm = x({ moment: 'fermentation', jour: 3 });
  assert.ok(Math.abs(ferm.di - sans.di) < 1e-9 && ferm.diEquivalente > ferm.di + 0.5 && ferm.alcool > sans.alcool + 0.3, JSON.stringify(ferm));
  // au conditionnement : rien de tout cela
  const cond = x({ moment: 'conditionnement' });
  assert.ok(Math.abs(cond.diEquivalente - sans.diEquivalente) < 1e-9);
  // le fichier BeerJSON porte l'étape et le moment
  type A = { name: string; type: string; timing: { use: string; time?: { unit: string; value: number }; duration?: { value: number } } };
  const ajout = (sucre: Partial<F>) => (recopie(avec(sucre).fichier) as { beerjson: { recipes: { ingredients: { fermentable_additions: A[] } }[] } }).beerjson.recipes[0]!.ingredients.fermentable_additions.find((f) => f.name === 'Sucre blanc')!;
  assert.deepEqual(ajout({ moment: 'fermentation', jour: 3 }).timing, { use: 'add_to_fermentation', time: { unit: 'day', value: 3 } });
  assert.deepEqual(ajout({}).timing, { use: 'add_to_boil', duration: { unit: 'min', value: 15 } });
  assert.equal(ajout({ moment: 'conditionnement' }).timing.use, 'add_to_package');
  assert.equal(ajout({}).type, 'sugar');
});

test('une recette se parcourt en cinq onglets, les mêmes en lecture et en modification', () => {
  assert.match(script, /const ONGLETS_RECETTE = \[\['recette', 'Recette'\], \['empatage', 'Empâtage'\], \['eau', 'Eau'\], \['fermentation', 'Fermentation'\], \['notes', 'Notes'\]\]/);
  assert.match(script, /onglet: \(el, e\) => \{ e\.preventDefault\(\); remplacer\(/, 'changer d’onglet remplace l’adresse : le retour quitte la recette');
});

test('partage : un Markdown qui décrit la bière, et un BeerJSON sans eau, sans commune ni notes (ticket n° 106)', () => {
  const p = (bac as unknown as { partage: (r: Recette, o?: object) => { md: string; fichier: unknown } }).partage;
  const r = recette('oatmeal-stout-91bc') as unknown as Recette & { notes: string };
  const { md, fichier } = recopie(p(r));
  // la bière : parts, IBU avec la formule, doses en g/L, eau visée en mg/L ; ni volume, ni rendement, ni masse
  for (const attendu of ['# Oatmeal Stout', 'BJCP 2021 16B', '| Maris Otter |', '%', 'IBU (Tinseth), doses par litre de bière', 'g/L', 'En mg/L, après traitement', '| Eau | Ca | Mg | Na | SO₄ | Cl | HCO₃ |', 'pH d’empâtage visé', 'Chez l’auteur :', 'Licence : CC0 1.0'])
    assert.ok(md.includes(attendu), `le Markdown doit contenir « ${attendu} »`);
  assert.doesNotMatch(md, /rendement|en fermenteur|Pour \d|sachet|\d[\u00a0 ](kg|g|L)(?![/\w])/);
  assert.equal(JSON.stringify(fichier).includes('water_additions'), false, 'le BeerJSON partagé ne contient pas d’eau');
  // rien de privé : ni matériel, ni commune, ni notes
  for (const interdit of ['Pilote', 'Val-Claire', '00000', r.notes.slice(0, 20)]) assert.ok(!md.includes(interdit) && !JSON.stringify(fichier).includes(interdit), `« ${interdit} » ne doit pas partir`);
  const v = validateBeerJson(fichier);
  assert.ok(v.valid, v.valid ? '' : describeErrors(fichier, v.errors));
  // les notes ne partent que si on le demande
  assert.ok(recopie(p(r, { notes: true })).md.includes(r.notes.slice(0, 20)));
});

test('eau : un gramme de gypse par litre apporte 233 mg de calcium et 558 mg de sulfates', () => {
  const i = recopie(B.ionsApres({ ca: 0, mg: 0, na: 0, so4: 0, cl: 0, hco3: 0 }, { gypse: 10 }, 10) as Record<string, number>);
  assert.equal(Math.round(i.ca!), 233); assert.equal(Math.round(i.so4!), 558);
});

test('eau : chaque style est rangé dans les tableaux 18 et 19 de « Water » (Palmer et Kaminski)', () => {
  const rangee = (bac as unknown as { rangeeEau: (s: string, srm: number) => string }).rangeeEau;
  // les styles que le livre nomme
  assert.deepEqual(['21A', '22A', '10A', '18A', '16B'].map((c) => rangee(c, 5)),
    ['ale-moyenne-pale-amere', 'ale-moyenne-pale-amere', 'ale-moyenne-pale-douce', 'ale-moyenne-pale-douce', 'ale-moyenne-foncee']);
  // les autres, par fermentation, densité, couleur de la recette et amertume
  assert.equal(rangee('21C', 4), 'ale-forte-pale');
  assert.equal(rangee('21C', 12), 'ale-forte-ambree');
  assert.equal(rangee('4A', 4), 'lager-legere-pale');        // Helles : le livre la range en légère, malgré sa densité
  assert.equal(rangee('9A', 30), 'lager-moyenne-foncee');     // style hors du prototype : densité moyenne supposée
  assert.equal(rangee('5B', 4), 'ale-moyenne-pale-douce');   // Kölsch : une ale, malgré sa catégorie
});

test('eau : au plus juste, le bas des plages du style, sulfates et chlorures à 50 mg/L au moins', () => {
  for (const [style, so4, cl] of [['21A', 100, 50], ['10A', 50, 50], ['16B', 50, 50], ['21C', 50, 100]] as const) {
    const { i } = proposer(EAU_DOUCE, style, null, SELS_COURANTS);
    assert.ok(Math.abs(i.so4! - so4) < 4 && Math.abs(i.cl! - cl) < 4, `${style} : sulfates ${i.so4}, chlorures ${i.cl}`);
    assert.ok(i.ca! >= 48, `${style} : calcium ${i.ca}`);
  }
  const amer = proposer(EAU_DOUCE, '18A', 3, SELS_COURANTS).i;
  assert.ok(Math.abs(amer.so4! / amer.cl! - 3) < 0.2, `rapport au curseur ${amer.so4! / amer.cl!}`);
});

test('eau : avec une eau douce, chaque style tombe dans ses plages ; avec une eau dure, rien ne dépasse les limites de Palmer', () => {
  for (const style of Object.keys(B.STYLES)) {
    const { i, o } = recopie((bac as unknown as { proposerPlages: (d: object, s: string) => { i: Record<string, number>; o: { rg: Record<string, number[]> } } }).proposerPlages(EAU_DOUCE, style));
    for (const ion of ['ca', 'so4', 'cl']) {
      const [bas, haut] = o.rg[ion]!, haut2 = style === '21C' && ion === 'cl' ? 100 : haut!;
      assert.ok(i[ion]! >= bas! - 3 && i[ion]! <= haut2 + 3, `${style}, ${ion} : ${Math.round(i[ion]!)} pour ${bas} à ${haut2}`);
    }
  }
  for (const { id } of B.RECETTES_DEPART) {
    const w = recopie((essai(recette(id)).x.eauCalc as unknown as { empatageCorrige: Record<string, number>; ph: number }));
    const t = w.empatageCorrige;
    assert.ok(t.ca! <= 150 && t.mg! <= 30 && t.na! <= 100 && t.so4! <= 500 && t.cl! <= 200 && t.so4! + t.cl! <= 500, `${id} : ${JSON.stringify(t)}`);
    assert.ok(w.ph >= 5.2 && w.ph <= 5.6, `${id} : pH ${w.ph}`);
  }
});

test('eau : seuls les produits cochés sont proposés', () => {
  const { c } = proposer(EAU_DOUCE, '18A', null, { gypse: true, chlorure: false, epsom: false, sel: true });
  assert.equal(c.chlorure, undefined); assert.equal(c.epsom, undefined);
  assert.ok((c.gypse ?? 0) > 0 && (c.sel ?? 0) > 0, JSON.stringify(c));
});

test('pH d’empâtage : l’acide proposé ramène le pH estimé au pH visé', () => {
  const r = recette('oatmeal-stout-91bc');
  const w = essai(r).x.eauCalc;
  assert.ok(w.phSansAcide > r.eau.phCible, `sans acide ${w.phSansAcide}`);
  assert.ok(Math.abs(w.ph - r.eau.phCible) < 0.02, `avec l’acide proposé, arrondi au dixième de mL : ${w.ph}`);
});

test('pH d’empâtage : les malts d’un stout sont plus acides que ceux d’une pale ale', () => {
  assert.ok(essai(recette('oatmeal-stout-91bc')).x.eauCalc.phDI < essai(recette('cascade-pale-ale-0a7d')).x.eauCalc.phDI);
});

test('alerte : un malt au-dessus de son taux conseillé, et bloquante au-delà d’une fois et demie', () => {
  for (const [kg, niveau] of [[0.35, 'attente'], [0.5, 'mauvais']] as const) {
    const r = recette('oatmeal-stout-91bc') as unknown as { fermentescibles: { ing: string; kg: number }[] };
    r.fermentescibles.find((f) => f.ing === 'orge-torrefiee')!.kg = kg;
    assert.deepEqual(essai(r as unknown as Recette).alertes.filter((a) => a.regle === 'malt-max').map((a) => a.niveau), [niveau]);
  }
});

test('alerte : le grain sans enveloppe propose une masse de balles de riz, et ne compte pas celles qui y sont (ticket n° 104)', () => {
  const avec = (ferm: { ing: string; kg: number }[]) => {
    const r = recette('oatmeal-stout-91bc') as unknown as { fermentescibles: { ing: string; kg: number }[] };
    r.fermentescibles = ferm;
    return (essai(r as unknown as Recette).alertes as (Alerte & { conseil?: string; ajout?: number })[]).filter((a) => a.regle === 'sans-enveloppe');
  };
  const ble = [{ ing: 'pale', kg: 69 }, { ing: 'ble', kg: 46 }];
  assert.deepEqual(avec(ble).map((a) => [a.titre, a.conseil, a.ajout]), [['Avoine, blé, seigle : 40 % du grain', 'Ajouter 4.6 kg de balles de riz (4 % du grain) ou filtrer plus lentement.', 4.6]]);
  assert.equal(avec([...ble, { ing: 'balles-riz', kg: 2 }])[0]!.ajout, 2.6);
  const assez = avec([...ble, { ing: 'balles-riz', kg: 5 }]);
  assert.deepEqual(assez.map((a) => [a.titre, a.ajout]), [['Avoine, blé, seigle : 40 % du grain', undefined]]);
  assert.equal(avec([{ ing: 'pale', kg: 30 }, { ing: 'ble', kg: 70 }])[0]!.ajout, 5);
});
