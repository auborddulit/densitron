// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La fiche d'une recette, prête à afficher : l'en-tête, les chiffres, le nuancier et le contenu des cinq onglets
// (Recette, Empâtage, Eau, Fermentation, Notes). Tout est déjà mis en mots et en nombres français ; les composants de
// `interface/pages/` ne font que l'afficher. Modèle : le prototype (`docs/prototype.html`).

import { isMass, isVolume, srmToHex, toCelsius, toGrams, toLiters, toMinutes } from "#adapters";
import type { AjoutDivers, MaterielBeerJson, RecetteBeerJson } from "./beerjson.ts";
import type { MomentAjout } from "./ajouts.ts";
import { dureeEbullition, momentAjout } from "./ajouts.ts";
import { analyserRecette, type Analyse, type Contexte } from "./analyse.ts";
import { calculerRecette, REGLAGES_CALCUL, type CalculRecette } from "./calculs.ts";
import { lireFermentescibles } from "./densites.ts";
import { ACIDES, CALCIUM_MINIMUM, CONCENTRATIONS_PAR_DEFAUT, IONS, LIMITES, PRODUITS_PAR_DEFAUT, SELS, calciumMinimumPermis, codeStyle, nomDeLAcide, type Ion, type Ions, type Sel, type TraitementEau } from "./eau.ts";
import type { EauDepart, PrelevementEau } from "./reference.ts";
import { roueDeLEau, type Roue } from "./roue.ts";
import type { Tri } from "./liste.ts";
import { libelleRapport, positionDuRapport } from "./reglages-eau.ts";
import { plagesDe, styleDe } from "./styles.ts";
import { indicesTraitement } from "./traitement.ts";
import { paliersDe } from "./volumes.ts";

export type { Contexte } from "./analyse.ts";

// ── Nombres ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Un nombre au format français. Ce qui s'arrondit à zéro s'écrit « 0 », jamais « -0 » (le moteur rend parfois -0,0001). */
export const formaterNombre = (valeur: number, decimales: number): string =>
  new Intl.NumberFormat("fr-FR", { minimumFractionDigits: decimales, maximumFractionDigits: decimales })
    .format(Math.abs(valeur) < 0.5 / 10 ** decimales ? 0 : valeur);
export const formaterPlato = (p: number): string => `${formaterNombre(p, 1)}\u00a0°P`;
export const formaterLitres = (l: number): string => `${formaterNombre(l, l >= 100 ? 0 : 1)}\u00a0L`;
export const formaterMasse = (kg: number): string => (kg >= 1 ? `${formaterNombre(kg, kg >= 100 ? 0 : 2)}\u00a0kg` : `${formaterNombre(kg * 1000, 0)}\u00a0g`);
/** Un petit volume en millilitres, au dixième sous 10 mL ; en litres à partir d'un litre. */
export const formaterMillilitres = (ml: number): string => (ml >= 1000 ? formaterLitres(ml / 1000) : ml < 10 && Math.round(ml) !== ml ? `${formaterNombre(ml, 1)}\u00a0mL` : `${formaterNombre(ml, 0)}\u00a0mL`);
/**
 * La quantité d'un divers dans l'unité de l'appli, quelle que soit celle du fichier (ticket n° 55). Le schéma admet
 * aussi un nombre (« each »…), que les types du moteur ignorent.
 */
const quantiteDivers = (a: AjoutDivers["amount"]): string => {
  if (isMass(a)) return formaterGrammes(toGrams(a));
  if (isVolume(a)) return formaterMillilitres(toLiters(a) * 1000);
  const n = a as { unit: string; value: number };
  return `${formaterNombre(n.value, 0)}\u00a0${n.unit === "each" ? "unités" : n.unit}`;
};
export const formaterGrammes = (g: number): string => (g >= 1000 ? `${formaterNombre(g / 1000, 1)}\u00a0kg` : g < 10 && Math.round(g) !== g ? `${formaterNombre(g, 1)}\u00a0g` : `${formaterNombre(g, 0)}\u00a0g`);

/** Une couleur de bière dans l'unité réglée : EBC, ou SRM (EBC / 1,97). */
export const formaterCouleur = (ebc: number, unite: "EBC" | "SRM" = "EBC"): string =>
  unite === "SRM" ? `${formaterNombre(ebc / 1.97, 0)}\u00a0SRM` : `${formaterNombre(ebc, 0)}\u00a0EBC`;

/** La couleur d'un malt, telle que BeerJSON l'écrit (EBC, ou SRM), dans l'unité réglée. */
export const formaterCouleurDuMalt = (couleur: { unit: string; value: number }, unite: "EBC" | "SRM" = "EBC"): string =>
  formaterCouleur(couleur.unit === "EBC" ? couleur.value : couleur.value * 1.97, unite);

/** Le moment d'un ajout, en mots : « Ébullition, 60 min », « Hopstand, 20 min à 80 °C », « À cru, jour 3 »… */
export function libelleMoment(m: MomentAjout, quoi: "houblon" | "fermentescible" | "divers" = "houblon"): string {
  switch (m.etape) {
    case "empatage": return "Empâtage";
    case "infusion": return `Infusé ${formaterNombre(m.minutes, 0)}\u00a0min avant l’ébullition`;
    case "premier-mout": return "Premier moût";
    case "ebullition": return m.minutesAvantFin === 0 ? "Fin d’ébullition" : `Ébullition, ${formaterNombre(m.minutesAvantFin, 0)}\u00a0min`;
    case "hopstand": return `Hopstand, ${formaterNombre(m.minutes, 0)}\u00a0min à ${formaterNombre(m.temperature, 0)}\u00a0°C`;
    case "conditionnement": return "Conditionnement";
    case "fermentation": {
      const d = m.declencheur;
      const quand = d?.type === "densite" ? `à ${formaterPlato(d.plato)}` : d?.type === "ph" ? `à pH\u00a0${formaterNombre(d.ph, 1)}` : d ? `jour ${formaterNombre(d.jour, 0)}` : "";
      const duree = m.jours !== undefined ? `${formaterNombre(m.jours, 0)}\u00a0jours` : "";
      const debut = quoi === "houblon" ? "À cru" : "Fermentation";
      return [debut, duree, quand].filter(Boolean).join(", ");
    }
  }
}

/**
 * L'ordre du brassage (liste de relecture, 3 décembre 2026) : empâtage, infusion, premier moût, ébullition (de la plus
 * longue à la fin), hopstand, fermentation (par jour ; une densité ou un pH visé après les jours), conditionnement.
 */
export function rangDuMoment(m: MomentAjout): [number, number] {
  switch (m.etape) {
    case "empatage": return [0, 0];
    case "infusion": return [1, -m.minutes];
    case "premier-mout": return [2, 0];
    case "ebullition": return [3, -m.minutesAvantFin];
    case "hopstand": return [4, 0];
    case "fermentation": return [5, m.declencheur?.type === "jour" ? m.declencheur.jour : m.declencheur ? 1000 : -1];
    case "conditionnement": return [6, 0];
  }
}
export const comparerMoments = (a: MomentAjout, b: MomentAjout): number => {
  const [x, y] = [rangDuMoment(a), rangDuMoment(b)];
  return x[0] - y[0] || x[1] - y[1];
};

// ── La fiche ───────────────────────────────────────────────────────────────────────────────────────────────────────
export interface Ligne { nom: string; detail: string; valeur: string; part?: string; /** La teinte d'un malt, en couleur d'écran. */ teinte?: string }
/**
 * Un chiffre de la fiche. `style` : la plage du style, écrite sous la tuile (« style : 40 à 70 IBU »), en rouge quand le
 * chiffre en sort (décidé les 3 et 4 décembre 2026) ; absente sans style ou sans plage.
 */
export interface Tuile { titre: string; valeur: string; hors?: boolean; style?: string }

/** « 11,9 à 17,1 °P » : la plage, l'unité écrite une fois. */
const plageDe = (p: readonly [number, number] | undefined, f: (x: number) => string): string | undefined =>
  p ? `${f(p[0]).replace(/\u00a0.*$/, "")} à ${f(p[1])}` : undefined;

export interface FicheAffichee {
  nom: string;
  /** Style, volume, rendement, matériel ; puis « ébullition à 96,7 °C » hors du niveau de la mer (ticket n° 98 : la
   * ligne du résumé, pour ne pas agrandir les tuiles, décidé le 15 décembre 2026). */
  meta: string;
  tuiles: Tuile[];
  /** Le nuancier : la teinte de chaque case, la place de la recette (0 à 1), et sa légende (prototype) : la case la
   * plus claire, la couleur de la recette, la plus foncée. */
  nuancier: { teintes: string[]; position: number; legende: { debut: string; recette: string; fin: string } };
  recette: { fermentescibles: Ligne[]; totalGrain: string; houblons: Ligne[]; amertume: string; divers: Ligne[]; levures: Ligne[] };
  empatage: { depart: Ligne[]; paliers: Ligne[]; volumes: Ligne[]; cuves: string[]; sansMateriel: boolean };
  eau: EauAffichee | null;
  /** Ce qui manque quand l'eau ne se calcule pas (texte à afficher), sinon null. */
  sansEau: string | null;
  /** `volumes` : la bière finie, volume en fermenteur moins les pertes du fermenteur (ticket n° 57). */
  fermentation: { levures: Ligne[]; etapes: Ligne[]; volumes: Ligne[]; carbonatation: string | null };
  notes: string;
  calcul: CalculRecette;
}

/** Ce qu'il faut ajouter à une eau (empâtage ou rinçage), comme une liste de courses. */
export interface Courses { titre: string; lignes: Ligne[] }

export interface EauAffichee {
  depart: { nom: string; source: string; durete: string; ions: Ions; historique?: PrelevementEau[] };
  aAjouter: Courses[];
  ph: string;
  phJuste: boolean;
  /** « eau de rinçage encore trop alcaline (63 mg/L) », à la suite du pH (prototype) ; null quand elle ne l'est pas. */
  rincageAlcalin: string | null;
  /** « Aucun produit coché… » quand aucun sel ni acide ne l'est (prototype) ; null sinon. */
  aucunProduit: string | null;
  /** « Tout est dans les plages du style ✓ » quand chaque ion de l'eau traitée y est (prototype) ; null sinon. */
  bilan: string | null;
  /**
   * `pour` : le style, ou « Sans style » ; `raison` : pourquoi cette rangée, à la suite de son nom (prototype) ;
   * `deuxRangees` : la phrase d'un style que le livre range dans deux rangées (ticket n° 51), null pour les autres.
   */
  style: { pour: string; rangee: string; raison: string; deuxRangees: string | null; plages: Ligne[]; acidifier: string; source: string };
  verification: { ion: string; symbole: string; depart: string; traitee: string; plage: string; etat: "ok" | "limite" | "hors" }[];
  /** D'où viennent les sels : du calcul de Densitron, ou écrits dans la recette (à la main, ou par un autre logiciel). */
  origine: "calcul" | "recette";
  /**
   * Quand les sels écrits dans la recette ne sont plus ceux que Densitron proposerait aujourd'hui, quelle que soit leur
   * origine, à l'arrondi affiché près (ticket n° 52) : la proposition du jour. `appuyee` : les sels écrits sortent en plus
   * des plages du style ou du bon pH.
   */
  proposition: { texte: string; appuyee: boolean; aAjouter: Courses[]; ph: string } | null;
  /**
   * L'eau écrite dans le fichier n'est pas votre eau des Réglages (ions différents à l'arrondi affiché, quel que soit
   * le nom) : la phrase qui le dit, en la nommant (ticket n° 85). Null quand c'est votre eau, sans votre eau dans les
   * Réglages, ou sans eau écrite dans la recette. La recette garde son eau : seul « Reprendre mon eau » la change.
   */
  autreEau: string | null;
  /**
   * Ce qu'aucun sel ne corrige : un ion déjà trop haut dans votre eau (seule une dilution le ferait baisser) ; et ce
   * que le calcium minimum des réglages fait sortir de la plage du style, ou que les produits cochés n'atteignent pas.
   */
  remarques: string[];
  /** La roue des minéraux : plages du style, votre eau, l'eau corrigée. */
  roue: Roue;
  /** Le goût visé, de malté à amer : rapport sulfates / chlorures, et la place du curseur (0 à 100). */
  rapport: { vise: number; recommande: number; suitLeStyle: boolean; position: number; libelle: string };
}

/** Les symboles des ions, pour le tableau (le nom complet reste pour le lecteur d'écran). */
export const SYMBOLES: Record<Ion, string> = { ca: "Ca", mg: "Mg", na: "Na", so4: "SO₄", cl: "Cl", hco3: "HCO₃" };

const EBC_NUANCIER = [4, 8, 12, 18, 26, 35, 50, 70, 110];

// ── Les sels, tels que l'écran les montre ─────────────────────────────────────────────────────────────────────────
/** Ce qu'il faut ajouter à chaque eau, d'après un traitement, aux volumes du jour. */
function coursesDe(t: TraitementEau, volumes: { eauEmpatage: number; eauRincage: number }): Courses[] {
  const liste = (sels: Partial<Record<Sel, number>>, ml: number): Ligne[] => [
    ...(Object.entries(sels) as [Sel, number][]).filter(([, g]) => g > 0).map(([k, g]) => ({ nom: SELS[k].nom, detail: SELS[k].formule, valeur: formaterGrammes(g) })),
    ...(ml > 0 ? [{ nom: nomDeLAcide(t.acide, t.concentration ?? CONCENTRATIONS_PAR_DEFAUT[t.acide]), detail: "", valeur: `${formaterNombre(ml, ml < 10 ? 1 : 0)}\u00a0mL` }] : []),
  ];
  return [
    { titre: `Eau d’empâtage · ${formaterLitres(volumes.eauEmpatage)}`, lignes: liste(t.empatage, t.acideEmpatage) },
    { titre: `Eau de rinçage · ${formaterLitres(volumes.eauRincage)}`, lignes: liste(t.rincage, t.acideRincage) },
  ];
}

/**
 * Un traitement à l'arrondi de l'écran (`formaterGrammes`, et l'acide au dixième de millilitre sous 10 mL) : deux
 * traitements qui s'affichent pareil donnent la même clé. Un écart qui disparaît à l'arrondi ne compte pas (ticket n° 52).
 */
function cleDesSels(t: TraitementEau): string {
  const arrondi = (x: number) => (x >= 1000 ? Math.round(x / 100) * 100 : x < 10 ? Math.round(x * 10) / 10 : Math.round(x));
  const sels = (s: Partial<Record<Sel, number>>) => (Object.entries(s) as [Sel, number][]).filter(([, g]) => g > 0).map(([k, g]) => [k, arrondi(g)] as const).sort(([a], [b]) => a.localeCompare(b));
  const acide = (ml: number) => (ml > 0 ? [nomDeLAcide(t.acide, t.concentration ?? CONCENTRATIONS_PAR_DEFAUT[t.acide]), arrondi(ml)] : []);
  return JSON.stringify([sels(t.empatage), acide(t.acideEmpatage), sels(t.rincage), acide(t.acideRincage)]);
}

/** La phrase de l'éditeur quand il a recalculé les sels d'une recette pour l'eau du jour (ticket n° 52). */
export const SELS_RECALCULES = "Sels recalculés pour votre eau d’aujourd’hui : ils remplaceront ceux de la recette à l’enregistrement. Ceux d’avant :";

/**
 * Les sels écrits dans `recette` (à son ouverture dans l'éditeur), quand le calcul automatique du jour en donne
 * d'autres, à l'arrondi affiché ; null sans sels écrits, à la main (`contexte.eauAuto` faux), ou sans écart.
 */
export function selsRecalcules(recette: RecetteBeerJson, contexte: Contexte): Courses[] | null {
  if (contexte.eauAuto === false) return null;
  const ecrite = analyserRecette(recette, { ...contexte, eauAuto: false });
  const calculee = analyserRecette(recette, { ...contexte, eauAuto: true }).eau;
  const v = ecrite.calcul.volumes;
  if (!ecrite.eau || ecrite.eau.auto || !calculee || !v) return null;
  return cleDesSels(ecrite.eau.traitement) === cleDesSels(calculee.traitement) ? null : coursesDe(ecrite.eau.traitement, v);
}

/**
 * Comment écrire la proposition du jour dans la recette, d'après ce que propose le bouton de la fiche (`modifier` de la
 * carte du statut) : une recette en production est figée, le recalcul passe par une nouvelle version.
 */
export function pourEcrireLaProposition(modifier: { libelle: string; action: "modifier" | "version" }): string {
  return modifier.action === "version"
    ? `La recette est en production, figée : le recalcul passe par une nouvelle version (${modifier.libelle} › Eau).`
    : "Pour l’écrire dans la recette : Modifier, puis Enregistrer. Réglée à la main : Modifier › Eau › « Revenir au calcul automatique ».";
}

/**
 * Ce que fait « Ajouter » des balles de riz depuis la fiche (ticket n° 104, réponse du 8 décembre 2026) : la fiche reste
 * en lecture, le bouton ouvre l'éditeur avec les balles déjà ajoutées, et rien ne s'enregistre avant « Enregistrer ».
 * En production, il passe par la nouvelle version, comme « Créer la version N » ; une recette archivée n'a pas de
 * bouton (null), le conseil seul.
 */
export function pourAjouterDepuisLaFiche(c: { statut: string; modifier: { libelle: string; action: "modifier" | "version" } }): string | null {
  if (c.statut === "archivee") return null;
  return c.modifier.action === "version"
    ? `La recette est en production, figée : « Ajouter » les met dans une nouvelle version (${c.modifier.libelle}), qui ne s’enregistre qu’avec « Enregistrer ».`
    : "« Ajouter » ouvre l’éditeur avec les balles de riz : rien n’est enregistré avant « Enregistrer ».";
}

/**
 * Comment reprendre votre eau, d'après le bouton de la fiche (`modifier` de la carte du statut) : une recette en
 * production est figée, le changement passe par une nouvelle version (ticket n° 85).
 */
export function pourReprendreMonEau(modifier: { libelle: string; action: "modifier" | "version" }): string {
  return modifier.action === "version"
    ? `La recette est en production, figée : reprendre votre eau passe par une nouvelle version (${modifier.libelle} › Eau › « Reprendre mon eau »).`
    : "Pour la reprendre : Modifier › Eau › « Reprendre mon eau ».";
}

/**
 * La phrase d'une recette calculée pour une autre eau que la vôtre (ticket n° 85) : l'eau vient du fichier (ni imposée
 * par le contexte, ni prise à vos réglages faute d'eau écrite) et ses ions diffèrent de votre eau, à l'arrondi de la
 * fiche (mg/L entiers). Le nom ne compte pas : une eau reprise de Hub'eau garde celui de sa commune.
 */
function phraseAutreEau(recette: RecetteBeerJson, contexte: Contexte, depart: EauDepart): string | null {
  const votre = contexte.eauParDefaut;
  if (!votre || contexte.eau || !recette.ingredients.water_additions?.length) return null;
  if (IONS.every(([k]) => formaterNombre(votre.ions[k], 0) === formaterNombre(depart.ions[k], 0))) return null;
  return depart.nom === votre.nom
    ? `Cette recette est calculée pour « ${depart.nom} », l’analyse écrite dans son fichier, qui n’est plus celle de votre eau des Réglages.`
    : `Cette recette est calculée pour « ${depart.nom} », l’eau écrite dans son fichier, et non pour votre eau des Réglages (« ${votre.nom} »).`;
}

/** `analyse` : celle que l'appelant a déjà faite (l'éditeur la partage avec les points d'attention). */
export function preparerFiche(recette: RecetteBeerJson, contexte: Contexte = {}, analyse: Analyse = analyserRecette(recette, contexte)): FicheAffichee {
  const { materielBj, materiel, calcul: x } = analyse;
  const { densites: d, amertume: a, couleur: c, volumes: v } = x;
  const V = toLiters(recette.batch_size);
  const code = codeStyle(recette);
  const style = recette.style?.name ? `${recette.style.name}${code ? ` (BJCP ${code})` : ""}` : "Sans style";

  const ferm = lireFermentescibles(recette);
  const totalKg = ferm.reduce((s, f) => s + f.kg, 0);
  const fermentescibles = ferm.map((f): Ligne => ({
    ...(f.ajout.color ? { teinte: srmToHex(f.ajout.color.unit === "EBC" ? f.ajout.color.value / 1.97 : f.ajout.color.value) } : {}),
    nom: f.ajout.name,
    detail: [f.ajout.color ? formaterCouleurDuMalt(f.ajout.color, contexte.uniteCouleur) : "", f.empate && f.moment.etape === "empatage" ? "" : libelleMoment(f.moment, "fermentescible")].filter(Boolean).join(" · "),
    valeur: formaterMasse(f.kg),
    part: `${formaterNombre(totalKg > 0 ? (100 * f.kg) / totalKg : 0, 0)}\u00a0%`,
  }));
  // Dans l'ordre du brassage ; à moment égal, l'ordre de la recette.
  const houblons = [...a.houblons].sort((x, y) => comparerMoments(x.moment, y.moment)).map((h): Ligne => ({
    nom: `${h.ajout.name}${h.ajout.alpha_acid ? ` · ${formaterNombre(h.ajout.alpha_acid.value, 1)}\u00a0%` : ""}`,
    detail: `${libelleMoment(h.moment)}${h.ibu > 0.05 ? ` · ${formaterNombre(h.ibu, 0)}\u00a0IBU` : ""}`,
    valeur: formaterGrammes(h.grammes),
  }));
  // Les sels et l'acide du traitement de l'eau sont des divers dans le fichier ; ils s'affichent dans l'onglet Eau.
  const traitement = indicesTraitement(recette);
  const divers = (recette.ingredients.miscellaneous_additions ?? []).filter((_, i) => !traitement.has(i)).map((m: AjoutDivers): Ligne => ({
    nom: m.name,
    detail: m.timing ? libelleMoment(momentAjout(recette, m.timing), "divers") : "",
    valeur: quantiteDivers(m.amount),
  }));
  const levures = (recette.ingredients.culture_additions ?? []).map((l): Ligne => ({
    nom: `${l.name}${l.producer ? ` · ${l.producer}` : ""}`,
    detail: [l.attenuation ? `Atténuation ${formaterNombre(l.attenuation.value, 0)}\u00a0%` : "",
      l.temperature_range?.minimum && l.temperature_range.maximum ? `${formaterNombre(toCelsius(l.temperature_range.minimum), 0)} à ${formaterNombre(toCelsius(l.temperature_range.maximum), 0)}\u00a0°C` : "",
      { dry: "sèche", liquid: "liquide", slant: "gélose", culture: "culture", dregs: "fond de bouteille" }[l.form]].filter(Boolean).join(" · "),
    valeur: l.amount ? (isMass(l.amount) ? formaterGrammes(toGrams(l.amount)) : "value" in l.amount && l.amount.unit === "pkg" ? `${formaterNombre(l.amount.value, 0)} sachet${l.amount.value > 1 ? "s" : ""}` : "") : "",
  }));

  const ebcPos = Math.max(0, Math.min(1, Math.log(Math.max(c.ebc, 4) / 4) / Math.log(110 / 4)));

  // ── Empâtage
  const paliers = paliersDe(recette).map(({ palier: p, indice }, i): Ligne => {
    const infusion = v?.infusions.find((x) => x.indice === indice);
    return {
    nom: p.name,
    detail: i === 0 && v?.temperatureEau ? `Empâter avec ${formaterLitres(v.eauEmpatage)} à ${formaterNombre(v.temperatureEau, 1)}\u00a0°C`
      : infusion ? `Ajouter ${formaterLitres(infusion.litres)} d’eau à ${formaterNombre(infusion.temperature, 0)}\u00a0°C`
      : p.type === "temperature" ? `Chauffer jusqu’à ${formaterNombre(toCelsius(p.step_temperature), 0)}\u00a0°C`
      : p.type === "decoction" ? `Décoction jusqu’à ${formaterNombre(toCelsius(p.step_temperature), 0)}\u00a0°C` : "",
    valeur: `${formaterNombre(toCelsius(p.step_temperature), 0)}\u00a0°C · ${formaterNombre(toMinutes(p.step_time), 0)}\u00a0min`,
    };
  });
  const volumes: Ligne[] = v ? [
    { nom: "Eau d’empâtage", detail: `${formaterNombre(v.rapport, 1)}\u00a0L/kg × ${formaterMasse(v.grainKg)}${materiel!.volumeSousFauxFond + materiel!.pertesCuveEmpatage > 0 ? ", plus le faux fond et la perte" : ""}`, valeur: v.temperatureEau ? `${formaterLitres(v.eauEmpatage)} à ${formaterNombre(v.temperatureEau, 1)}\u00a0°C` : formaterLitres(v.eauEmpatage) },
    ...(v.infusions.length ? [{ nom: "Eau des infusions", detail: `${v.infusions.length === 1 ? "un palier monté" : `${v.infusions.length} paliers montés`} à l’eau bouillante`, valeur: formaterLitres(v.infusions.reduce((a, x) => a + x.litres, 0)) }] : []),
    { nom: "Absorption du grain", detail: `${formaterNombre(materiel!.absorptionGrain, 1)}\u00a0L/kg, réglage du matériel`, valeur: formaterLitres(v.absorption) },
    // La cuve sous le grain (ticket n° 105) : le volume sous le faux fond ressort avec le moût, la perte reste dans la cuve.
    { nom: "Volume sous le faux fond", detail: "réglage du matériel, ressort avec le moût", valeur: formaterLitres(materiel!.volumeSousFauxFond) },
    { nom: "Perte de la cuve d’empâtage", detail: "réglage du matériel, reste dans la cuve", valeur: formaterLitres(materiel!.pertesCuveEmpatage) },
    // Un maximum : on arrête souvent le rinçage quand le moût atteint sa densité, pas quand l'eau est finie.
    { nom: "Eau de rinçage", detail: d.avantEbullition !== null ? "au plus : s’arrêter à la densité à viser après filtration" : "pour atteindre le volume avant ébullition", valeur: `${formaterLitres(v.eauRincage)} à 78\u00a0°C` },
    { nom: "Avant ébullition", detail: `${formaterLitres(V)} + ${formaterLitres(v.evaporation)} évaporés + pertes et retrait`, valeur: formaterLitres(v.avantEbullition) },
    // La maische seule, à vérifier au densimètre avant d'ajouter quoi que ce soit ; sans maische (tout en extraits), pas de ligne.
    ...(d.avantEbullition !== null ? [{ nom: "Densité à viser après filtration", detail: "Sans les sucres ajoutés à l’ébullition", valeur: formaterPlato(d.avantEbullition) }] : []),
    { nom: "Volume final", detail: "dans le fermenteur", valeur: `${formaterLitres(V)} · ${formaterPlato(d.di)}` },
  ] : [];
  const cuves = v ? (v.depassements.length
    ? v.depassements.map((x2) => `${x2.cuve === "empatage" ? "La cuve d’empâtage-filtration" : "La chaudière"} déborde : ${formaterLitres(x2.volume)} pour ${formaterLitres(x2.contenance)}.`)
    : [`La cuve d’empâtage-filtration contient la maische : ${formaterLitres(v.maische)}${materiel!.volumeCuveEmpatage ? ` sur ${formaterLitres(materiel!.volumeCuveEmpatage)}` : ""}. La chaudière recevra ${formaterLitres(v.avantEbullition)}${materiel!.volumeChaudiere ? ` sur ${formaterLitres(materiel!.volumeChaudiere)}` : ""}.`]) : [];

  // ── Eau
  let eau: EauAffichee | null = null;
  if (analyse.eau && v) {
    const { depart, rangee: rg, objectif: o, traitement: t, resultat: w } = analyse.eau;
    const aAjouterDe = (tt: typeof t): Courses[] => coursesDe(tt, v);
    const dedans = (k: Ion, val: number) => val >= o.plages[k][0] - 0.5 && val <= o.plages[k][1] + 0.5;
    const proche = (k: Ion, val: number) => { const [b, h] = o.plages[k]; return val >= b - Math.max(5, b * 0.1) && val <= h + Math.max(5, h * 0.1); };
    const phJuste = w.ph !== null && w.ph >= 5.2 && w.ph <= 5.6;
    const dure = depart.ions.ca + depart.ions.mg > 100 || depart.ions.hco3 > 200 ? "dure et calcaire" : depart.ions.hco3 > 100 ? "moyennement calcaire" : "douce";
    const pl = (p: readonly [number, number]) => (p[0] === p[1] ? `${formaterNombre(p[0], 0)}\u00a0mg/L` : `${formaterNombre(p[0], 0)} à ${formaterNombre(p[1], 0)}\u00a0mg/L`);
    // Le calcium minimum des réglages, quand il monte les sels calculés au-delà de ce que le style seul demandait :
    // ce qu'il fait sortir de la plage se dit, en comparant au calcul sans lui.
    const minimum = calciumMinimumPermis(contexte.calciumMinimum);
    const monte = analyse.eau.auto && minimum > rg.ca[0];
    const sansMinimum = monte ? analyserRecette(recette, { ...contexte, eauAuto: true, calciumMinimum: CALCIUM_MINIMUM.defaut }).eau?.resultat.empatageTraitee : undefined;
    // Le minimum que les produits cochés n'atteignent pas (à plus que l'arrondi des pesées près) : sans sel de calcium,
    // ou parce que le calcul s'arrête aux plafonds du livre.
    const produits = contexte.produits ?? PRODUITS_PAR_DEFAUT;
    const manque = monte && w.empatageTraitee.ca < minimum - 2.5
      ? `Calcium : ${formaterNombre(w.empatageTraitee.ca, 0)}\u00a0mg/L après traitement, sous le minimum de vos réglages (${formaterNombre(minimum, 0)}\u00a0mg/L). ${produits.gypse || produits.chlorure
        ? `Le calcul s’arrête aux plafonds de « Water » (sulfates ${formaterNombre(LIMITES.so4, 0)}\u00a0mg/L, chlorures ${formaterNombre(LIMITES.cl, 0)}\u00a0mg/L), qu’il ne dépasse jamais.`
        : "Aucun sel de calcium n’est coché : cochez le gypse ou le chlorure de calcium dans Réglages › Produits pour l’eau."}`
      : null;
    // L'alcalinité qui reste dans l'eau de rinçage, en CaCO₃ : au-delà de 50 mg/L, le rinçage tire des tanins (prototype).
    const alcalinRincage = v.eauRincage > 0 ? (w.rincageTraitee.hco3 * 50.04) / 61.02 : 0;
    const couleur = formaterCouleur(c.ebc, contexte.uniteCouleur);
    const sortis = (["ca", "so4", "cl"] as Ion[]).filter((k) => sansMinimum && w.empatageTraitee[k] > o.plages[k][1] + 0.5 && sansMinimum[k] <= o.plages[k][1] + 0.5);
    eau = {
      depart: { nom: depart.nom, source: depart.source, durete: dure, ions: depart.ions, ...(depart.historique?.length ? { historique: depart.historique } : {}) },
      aAjouter: aAjouterDe(t),
      ph: w.ph !== null ? formaterNombre(w.ph, 2) : "—",
      phJuste,
      rincageAlcalin: alcalinRincage > 50 ? `eau de rinçage encore trop alcaline (${formaterNombre(alcalinRincage, 0)}\u00a0mg/L)` : null,
      aucunProduit: [...Object.keys(SELS), ...Object.keys(ACIDES)].some((k) => produits[k as keyof typeof produits])
        ? null : "Aucun produit coché : dites ce que vous avez dans Réglages › Produits pour l’eau.",
      bilan: null,
      style: {
        pour: recette.style?.name?.trim() || "Sans style",
        rangee: `${rg.fermentation === "ale" ? "Ale" : "Lager"} ${rg.force} et ${rg.couleur}`,
        raison: rg.selon === "livre" ? ", comme le classe le livre"
          : rg.selon === "style" ? ", d’après le milieu des plages du style"
          : `, d’après sa densité, son amertume et sa couleur (${couleur})`,
        deuxRangees: rg.deuxRangees ? `Le livre range ce style dans deux rangées, une claire et une foncée : le profil suit la couleur de la recette (${couleur}).` : null,
        plages: [
          { nom: "Calcium", detail: "", valeur: pl(rg.ca) },
          { nom: "Sulfates", detail: "", valeur: pl(rg.so4) },
          { nom: "Chlorures", detail: code === "21C" ? "NEIPA : deux fois plus que de sulfates (Brewfather)" : "", valeur: pl(rg.cl) },
          { nom: "Alcalinité", detail: "en CaCO₃", valeur: pl(rg.alc) },
        ],
        acidifier: rg.acidifier,
        source: "Plages de « Water », Palmer et Kaminski (tableaux 18 et 19), données par les auteurs comme un point de départ. Densitron vise le bas : sulfates et chlorures à 50\u00a0mg/L au moins, le minimum qui se goûte."
          + (monte ? ` Calcium minimum de ${formaterNombre(minimum, 0)}\u00a0mg/L, d’après vos réglages : sulfates et chlorures montent avec lui, au goût choisi.` : ""),
      },
      verification: IONS.map(([k, nom]) => {
        const val = w.empatageTraitee[k];
        const etat = k === "hco3" && phJuste ? "ok" : dedans(k, val) ? "ok" : proche(k, val) ? "limite" : "hors";
        return { ion: nom, symbole: SYMBOLES[k], depart: formaterNombre(depart.ions[k], 0), traitee: formaterNombre(val, 0), // Les bicarbonates ne se visent pas : l’acide les règle pour tenir le pH. Leur plage du livre ne s’affiche donc pas
        // à côté d’une coche, ce qui se contredirait.
        plage: k === "hco3" ? "selon le pH" : pl(o.plages[k]).replace("\u00a0mg/L", ""), etat };
      }),
      origine: analyse.eau.auto ? "calcul" : "recette",
      roue: roueDeLEau(depart.ions, w.empatageTraitee, o.plages, phJuste ? ["hco3"] : []),
      rapport: { vise: o.rapport, recommande: o.recommande, suitLeStyle: o.suitLeStyle, position: positionDuRapport(o.rapport), libelle: libelleRapport(o.rapport) },
      proposition: null,
      autreEau: phraseAutreEau(recette, contexte, depart),
      // Un sel ne fait que monter un ion : déjà trop haut dans votre eau, seule une dilution le ferait baisser.
      remarques: [
        ...IONS.filter(([k]) => k !== "hco3" && depart.ions[k] > o.plages[k][1] + 0.5).map(([k, nom]) =>
          `${nom} : votre eau en contient déjà ${formaterNombre(depart.ions[k], 0)}\u00a0mg/L, plus que le style ne demande (${pl(o.plages[k])}). Aucun sel ne le fait baisser : seule une part d’eau osmosée le diluerait.`),
        ...IONS.filter(([k]) => sortis.includes(k)).map(([k, nom]) =>
          `${nom} : ${formaterNombre(w.empatageTraitee[k], 0)}\u00a0mg/L après traitement, plus que le style ne demande (${pl(o.plages[k])}). Le calcium minimum de vos réglages (${formaterNombre(minimum, 0)}\u00a0mg/L) l’y amène : il se change dans Réglages › Produits pour l’eau.`),
        ...(manque ? [manque] : []),
        // Sans plages de style, la rangée suit la recette, et peut changer avec elle (ticket n° 51).
        ...(rg.selon === "recette" ? [`${recette.style?.name?.trim() ? `Le style « ${recette.style.name.trim()} » ne donne pas ses plages (densité, amertume, couleur) : l’eau` : "Sans style, l’eau"} se décide d’après les chiffres de la recette elle-même, et peut changer avec eux.`] : []),
      ],
    };
    if (eau.verification.every((x) => x.etat === "ok")) eau.bilan = "Tout est dans les plages du style ✓";
    // Les sels écrits dans la recette ne sont plus ceux du jour (ticket n° 52) : on montre aussi la proposition du jour,
    // plus appuyée quand ces sels sortent en plus des plages du style ou du bon pH.
    if (!analyse.eau.auto) {
      const calcule = analyserRecette(recette, { ...contexte, eauAuto: true }).eau;
      if (calcule && cleDesSels(calcule.traitement) !== cleDesSels(t)) {
        const appuyee = !phJuste || eau.verification.some((x) => x.etat === "hors");
        eau.proposition = {
          texte: appuyee
            ? `Avec votre eau, les sels de la recette sortent des plages du style${phJuste ? "" : " et du bon pH"}. Calculé pour elle :`
            : "Les sels de la recette ne sont plus ceux que Densitron proposerait aujourd’hui, avec votre eau, vos produits et vos réglages. Calculé aujourd’hui :",
          appuyee,
          aAjouter: aAjouterDe(calcule.traitement),
          ph: calcule.resultat.ph !== null ? formaterNombre(calcule.resultat.ph, 2) : "—",
        };
      }
    }
  }

  // ── Fermentation
  const etapes = (recette.fermentation?.fermentation_steps ?? []).map((e): Ligne => ({
    nom: e.name,
    detail: "",
    valeur: [e.start_temperature ? `${formaterNombre(toCelsius(e.start_temperature), 0)}\u00a0°C` : "", e.step_time ? `${formaterNombre(toMinutes(e.step_time) / 1440, 0)}\u00a0jours` : ""].filter(Boolean).join(" · "),
  }));

  // La bière finie : le volume de la recette moins ce qui reste au fond du fermenteur. Ni le volume de la recette, ni
  // les densités, ni l'amertume n'en dépendent ; sans matériel, aucune perte n'est comptée.
  const pertesFermenteur = materiel?.pertesFermenteur ?? 0;
  const biereFinie: Ligne = {
    nom: "Bière finie (à conditionner)",
    detail: pertesFermenteur > 0 ? `${formaterLitres(V)} en fermenteur, moins ${formaterLitres(pertesFermenteur)} de pertes` : "le volume en fermenteur, sans pertes saisies",
    valeur: formaterLitres(Math.max(0, V - pertesFermenteur)),
  };

  const pl = (() => { const st = styleDe(recette); return st ? plagesDe(st) : null; })();
  const hors = (val: number, plage?: readonly [number, number]) => (plage ? val < plage[0] - 1e-9 || val > plage[1] + 1e-9 : false);
  return {
    nom: recette.name,
    meta: [style, formaterLitres(V), `rendement ${formaterNombre(recette.efficiency.brewhouse?.value ?? 75, 0)}\u00a0%`, materielBj?.name,
      analyse.pointEbullition < 100 ? `ébullition à ${formaterNombre(analyse.pointEbullition, Number.isInteger(analyse.pointEbullition) ? 0 : 1)}\u00a0°C` : null].filter(Boolean).join(" · "),
    tuiles: ([
      { titre: "DI", valeur: formaterPlato(d.di), hors: hors(d.di, pl?.di), style: plageDe(pl?.di, formaterPlato) },
      { titre: "DF", valeur: formaterPlato(d.df), hors: hors(d.df, pl?.df), style: plageDe(pl?.df, formaterPlato) },
      { titre: "Alcool", valeur: `${formaterNombre(d.alcool, 1)}\u00a0%`, hors: hors(d.alcool, pl?.abv), style: plageDe(pl?.abv, (x) => `${formaterNombre(x, 1)}\u00a0%`) },
      { titre: "Amertume", valeur: `${formaterNombre(a.ibu, 0)}\u00a0IBU`, hors: hors(a.ibu, pl?.ibu), style: plageDe(pl?.ibu, (x) => `${formaterNombre(x, 0)}\u00a0IBU`) },
      { titre: "Couleur", valeur: formaterCouleur(c.ebc, contexte.uniteCouleur), hors: hors(c.ebc, pl?.ebc), style: plageDe(pl?.ebc, (x) => formaterCouleur(x, contexte.uniteCouleur)) },
    ] as Tuile[]).map(({ style, ...t }) => (style ? { ...t, style } : t)),
    nuancier: { teintes: EBC_NUANCIER.map((e) => srmToHex(e / 1.97)), position: ebcPos, legende: {
      debut: formaterCouleur(EBC_NUANCIER[0]!, contexte.uniteCouleur),
      recette: formaterCouleur(c.ebc, contexte.uniteCouleur),
      fin: `${formaterCouleur(EBC_NUANCIER.at(-1)!, contexte.uniteCouleur)}+`,
    } },
    recette: { fermentescibles, totalGrain: formaterMasse(totalKg), houblons, amertume: `${formaterNombre(a.ibu, 0)}\u00a0IBU`, divers, levures },
    empatage: {
      depart: [
        { nom: "Grain", detail: "", valeur: recette.mash?.grain_temperature ? `${formaterNombre(toCelsius(recette.mash.grain_temperature), 0)}\u00a0°C` : "18\u00a0°C" },
        ...(v ? [{ nom: "Eau / grain", detail: "", valeur: `${formaterNombre(v.rapport, 1)}\u00a0L/kg` }] : []),
        { nom: "Ébullition", detail: "", valeur: `${formaterNombre(dureeEbullition(recette), 0)}\u00a0min` },
      ],
      paliers, volumes, cuves, sansMateriel: !v,
    },
    eau,
    sansEau: MESSAGES_SANS_EAU[analyse.sansEau ?? "aucun"],
    fermentation: { levures, etapes, volumes: [biereFinie], carbonatation: recette.carbonation ? `${formaterNombre(recette.carbonation, 1)} vol. de CO₂` : null },
    notes: recette.notes ?? "",
    calcul: x,
  };
}

/** Pourquoi l'eau ne se calcule pas, dit à l'écran. Rien n'est inventé à la place (décidé le 3 décembre 2026). */
export const MESSAGES_SANS_EAU: Record<"materiel" | "grain" | "eau" | "aucun", string | null> = {
  materiel: "Sans matériel, l’eau ne se calcule pas : enregistrez le vôtre dans Réglages › Matériel.",
  grain: "Sans grain empâté, l’eau ne se calcule pas.",
  eau: "Aucune eau de départ : choisissez la vôtre dans Réglages › Votre eau (eau de votre commune ou analyse saisie).",
  aucun: null,
};
/** Le message des volumes sans matériel. */
export const MESSAGE_SANS_MATERIEL = "Sans matériel, les volumes ne se calculent pas : enregistrez le vôtre dans Réglages › Matériel.";

/** Une carte de la liste : ce qui se lit d'un coup d'œil. */
export interface CarteRecette { nom: string; style: string; chiffres: string; teinte: string; ebc: string }
export function preparerCarte(recette: RecetteBeerJson, contexte: Contexte = {}): CarteRecette {
  const x = calculerRecette(recette, null, contexte.reglages ?? REGLAGES_CALCUL);
  return {
    nom: recette.name,
    style: [recette.style?.name ?? "Sans style", formaterLitres(toLiters(recette.batch_size))].join(" · "),
    chiffres: `${formaterPlato(x.densites.di)} · ${formaterNombre(x.densites.alcool, 1)}\u00a0% · ${formaterNombre(x.amertume.ibu, 0)}\u00a0IBU`,
    teinte: srmToHex(x.couleur.srm),
    ebc: formaterCouleur(x.couleur.ebc, contexte.uniteCouleur),
  };
}

/** Pour la recherche : sans majuscules ni accents. */
export const sansAccents = (texte: string): string => texte.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * La liste, cherchée puis triée. « Récentes » : les dernières modifiées d'abord, d'après `dateDe` (en millisecondes) ;
 * à date égale, par nom ; une recette sans date connue (null) se range après les autres, par nom.
 */
export function filtrerEtTrier<T extends { recette: RecetteBeerJson }>(liste: T[], recherche: string, tri: Tri, dateDe: (x: T) => number | null = () => null): T[] {
  const q = sansAccents(recherche.trim());
  const textes = (r: RecetteBeerJson) => sansAccents([r.name, r.style?.name ?? "", ...r.ingredients.fermentable_additions.map((f) => f.name), ...(r.ingredients.hop_additions ?? []).map((h) => h.name), ...(r.ingredients.culture_additions ?? []).map((l) => l.name), ...(r.ingredients.miscellaneous_additions ?? []).map((d) => d.name)].join(" "));
  const gardes = q ? liste.filter((x) => textes(x.recette).includes(q)) : [...liste];
  const nom = (x: T) => x.recette.name, style = (x: T) => x.recette.style?.name ?? "~";
  if (tri === "recentes") {
    const dates = new Map(gardes.map((x) => [x, dateDe(x)]));
    return gardes.sort((a, b) => {
      const da = dates.get(a) ?? null, db = dates.get(b) ?? null;
      if (da === null || db === null) return (da === null ? 1 : 0) - (db === null ? 1 : 0) || nom(a).localeCompare(nom(b), "fr");
      return db - da || nom(a).localeCompare(nom(b), "fr");
    });
  }
  return gardes.sort((a, b) => (tri === "style" ? style(a).localeCompare(style(b), "fr") || nom(a).localeCompare(nom(b), "fr") : nom(a).localeCompare(nom(b), "fr")));
}

