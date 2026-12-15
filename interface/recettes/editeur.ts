// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'éditeur d'une recette, prêt à afficher : les chiffres recalculés, les points d'attention, chaque ligne
// d'ingrédient avec ses valeurs et les moments qu'on peut lui choisir, et l'effet d'un ajout avant de le faire.
// Les composants de `interface/pages/` ne font que l'afficher et appeler les modifications d'`edition.ts`.

import { isMass, isVolume, toCelsius, toGrams, toKilograms, toLiters, toMinutes } from "#adapters";
import type { AjoutFermentescible, RecetteBeerJson } from "./beerjson.ts";
import { dureeEbullition, momentAjout, type Declencheur, type MomentAjout } from "./ajouts.ts";
import { BALLES_DE_RIZ, alertesDe, formaterBalles, nouvellesAlertes, resumeAlertes, type Alerte, type Niveau } from "./alertes.ts";
import { analyserRecette, type Contexte } from "./analyse.ts";
import { REGLAGES_CALCUL } from "./calculs.ts";
import { codeStyle } from "./eau.ts";
import {
  FERMENTESCIBLES, LIBELLES_DIVERS, levureDuCatalogue, profilFermentescible,
  type DiversCatalogue, type FermentescibleCatalogue, type HoublonCatalogue, type LevureCatalogue, type TypeDivers,
} from "./catalogue.ts";
import { MINUTES_DU_SUCRE, ajouterFermentescible, remettreDivers, remettreFermentescible, remettreHoublon, retirerDivers, retirerFermentescible, retirerHoublon, type GenreFermentescible, type Modification } from "./edition.ts";
import { formaterCouleur, formaterCouleurDuMalt, formaterLitres, formaterMasse, formaterNombre, formaterPlato, libelleMoment, preparerFiche, selsRecalcules, SELS_RECALCULES, type Courses, type FicheAffichee, type Tuile } from "./fiche.ts";
import { CONCENTRATIONS_PAR_DEFAUT, PRODUITS_PAR_DEFAUT, SELS, nomDeLAcide, type Ion, type Sel } from "./eau.ts";
import { libelleRapport, positionDuRapport } from "./reglages-eau.ts";
import type { UniteCouleur } from "./reglages.ts";
import { EAUX_DE_DEPART, indicesTraitement } from "./traitement.ts";
import { RAPPORT_PAR_DEFAUT, paliersDe } from "./volumes.ts";

// ── Moments qu'on peut choisir ────────────────────────────────────────────────────────────────────────────────────
export type ChoixMoment = MomentAjout["etape"];
export type Quoi = "fermentescible" | "houblon" | "divers";

export function libelleChoix(c: ChoixMoment, quoi: Quoi): string {
  return {
    empatage: quoi === "fermentescible" ? "Empâté" : "Empâtage",
    infusion: "Infusé",
    "premier-mout": "Premier moût",
    ebullition: "Ébullition",
    hopstand: "Hopstand",
    fermentation: quoi === "houblon" ? "À cru" : "Fermentation",
    conditionnement: "Conditionnement",
  }[c];
}

export function choixMoments(quoi: Quoi, ajout?: AjoutFermentescible): ChoixMoment[] {
  if (quoi === "houblon") return ["empatage", "premier-mout", "ebullition", "hopstand", "fermentation"];
  if (quoi === "divers") return ["empatage", "ebullition", "fermentation", "conditionnement"];
  if (ajout?.type === "grain") return profilFermentescible(ajout).peutInfuser ? ["empatage", "infusion"] : ["empatage"];
  if (ajout?.type === "other") return ["empatage", "ebullition", "fermentation"];
  return ["ebullition", "fermentation", "conditionnement"];
}

/**
 * Le moment qu'on obtient en choisissant `c` dans la liste : les valeurs du moment actuel se gardent quand elles valent
 * encore. Ramené à l'ébullition, un sucre (`genre`) s'ajoute 15 minutes avant la fin, comme partout ailleurs ; tout autre
 * ingrédient, 10 (ticket n° 82).
 */
export function momentChoisi(c: ChoixMoment, actuel: MomentAjout, quoi: Quoi, genre?: GenreFermentescible): MomentAjout {
  if (c === actuel.etape) return actuel;
  switch (c) {
    case "empatage": return { etape: "empatage" };
    case "infusion": return { etape: "infusion", minutes: 30 };
    case "premier-mout": return { etape: "premier-mout" };
    case "ebullition": return { etape: "ebullition", minutesAvantFin: quoi === "fermentescible" && genre === "sugar" ? MINUTES_DU_SUCRE : 10 };
    case "hopstand": return { etape: "hopstand", minutes: 20, temperature: 80 };
    case "fermentation": return quoi === "houblon" ? { etape: "fermentation", jours: 4 } : { etape: "fermentation", declencheur: { type: "jour", jour: 3 } };
    case "conditionnement": return { etape: "conditionnement" };
  }
}

/** Les genres d'un fermentescible, dans l'ordre où la ligne ouverte les propose (ticket n° 39), et leurs noms. */
export const GENRES_FERMENTESCIBLE: GenreFermentescible[] = ["grain", "other", "sugar", "extract", "dry extract", "honey", "fruit", "juice"];
export const LIBELLES_GENRE: Record<GenreFermentescible, string> = {
  grain: "Grain", other: "Flocons et autres", sugar: "Sucre", extract: "Extrait liquide", "dry extract": "Extrait sec", honey: "Miel", fruit: "Fruit", juice: "Jus",
};

export type ChoixDeclencheur = "" | Declencheur["type"];
export const LIBELLES_DECLENCHEUR: Record<ChoixDeclencheur, string> = { "": "Ajout libre", jour: "Au jour", densite: "À la densité", ph: "Au pH" };
/** Le déclencheur qu'on obtient en choisissant `c` : jour 3, 5 °P ou pH 4,4 par défaut (comme le prototype). */
export function declencheurChoisi(c: ChoixDeclencheur): Declencheur | undefined {
  return c === "jour" ? { type: "jour", jour: 3 } : c === "densite" ? { type: "densite", plato: 5 } : c === "ph" ? { type: "ph", ph: 4.4 } : undefined;
}

// ── L'éditeur ─────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * Une ligne de malt ou de houblon (ticket n° 31, décidé le 4 décembre 2026) : le nom, un petit texte (`texte`), la
 * quantité et une croix. Quand la ligne peut s'ouvrir (`ouvrable`), le petit texte finit par son moment, et l'écran le
 * termine par la flèche (`fleche`). La ligne d'un fermentescible s'ouvre toujours (ticket n° 39) : sur son genre
 * (`genre`), qui s'y change, puis sur son moment. Un divers prend le même dessin (ticket n° 32) : son petit texte dit son moment, puis
 * son genre (« Ébullition, 15 min · clarifiant »), et sa ligne s'ouvre toujours, sur son moment ou sur « Donner un moment ».
 */
export interface LigneFermentescible { nom: string; detail: string; texte: string; ouvrable: true; genre: GenreFermentescible; quantite: number; unite: "kg" | "L"; moment: MomentAjout; choix: ChoixMoment[] }
export interface LigneHoublon { nom: string; detail: string; texte: string; ouvrable: true; grammes: number; alpha: number; moment: MomentAjout; ibu: string }
/** `indice` : le rang du divers dans le fichier (les sels de l'eau, comptés là, ne sont pas dans la liste). */
export interface LigneDivers { indice: number; nom: string; detail: string; texte: string; ouvrable: true; quantite: number; unite: string; moment: MomentAjout | null }
export interface EtapeFermentationAffichee { nom: string; temperature: number | null; jours: number | null }

export interface EditeurAffiche {
  /** Les cinq chiffres de la barre, en compact : l'unité dans le titre, le nombre seul dessous (largeur d'un téléphone). */
  tuiles: Tuile[];
  alertes: Alerte[];
  resume: { niveau: Niveau; texte: string }[];
  /** `resume` : la ligne de « Général » replié (« Oatmeal Stout · 16B · 20 L · 70 % · 60 min »). */
  general: { nom: string; style: string | null; volume: number; rendement: number; ebullition: number; materiel: string; resume: string };
  fermentescibles: LigneFermentescible[];
  totalGrain: string;
  /** Ce que le premier moût et le houblon à l'empâtage font à l'amertume, avec les parts des réglages. */
  explications: { premierMout: string; houblonEmpatage: string };
  /** La température la plus haute d'un hopstand, en °C entiers : sous 100 °C et pas au-dessus du point d'ébullition (ticket n° 98). */
  hopstandMax: number;
  houblons: LigneHoublon[];
  amertume: string;
  divers: LigneDivers[];
  levure: { nom: string; detail: string } | null;
  fermentation: EtapeFermentationAffichee[];
  carbonatation: number | null;
  notes: string;
  /** La fiche du brouillon : volumes, cuves et vérification de l'eau. */
  fiche: FicheAffichee;
  empatage: EmpatageEdite | null;
  eau: EauEditee | null;
}

export interface PalierEdite { indice: number; nom: string; type: string; temperature: number; duree: number; consigne: string }
export interface EmpatageEdite {
  grain: number;
  rapport: number;
  paliers: PalierEdite[];
  /** Les points d'attention de l'empâtage (cuves, épaisseur, rinçage, saccharification). */
  alertes: Alerte[];
}

export interface SelEdite { sel: Sel; nom: string; formule: string; grammes: number; pas: number }
export interface EauEditee {
  auto: boolean;
  depart: { nom: string; ions: Record<Ion, number>; choix: string; choixPossibles: string[] };
  /** Réglage à la main : les sels proposés pour chaque eau, et l'acide. */
  manuel: { titre: string; ou: "empatage" | "rincage"; sels: SelEdite[]; acide: number }[];
  acide: string;
  phVise: number;
  rapport: { vise: number; recommande: number; suitLeStyle: boolean; position: number; libelle: string };
  estimation: { phDistille: string; alcaliniteResiduelle: string; phSansAcide: string };
  /**
   * Le calcul automatique a donné, à l'ouverture, d'autres sels que ceux du fichier (votre eau, vos produits ou vos
   * réglages ont changé) : la phrase, et les sels d'avant, jusqu'à l'enregistrement (ticket n° 52). Null sinon.
   */
  recalcul: { texte: string; avant: Courses[] } | null;
}

/** La flèche qui termine le petit texte d'une ligne qui s'ouvre, et la ligne de « Général ». */
export const fleche = (ouvert: boolean): string => (ouvert ? "▴" : "▾");

/** « Général » s'ouvre replié, sauf pour une recette nouvelle ou sans nom : il faut alors la nommer. */
export const generalDeplieALOuverture = (nom: string, nouvelle: boolean): boolean => nouvelle || !nom.trim();

/** Le moment d'un fermentescible, en peu de mots, pour sa ligne. */
function momentCourt(m: MomentAjout): string {
  if (m.etape === "empatage") return libelleChoix("empatage", "fermentescible");
  if (m.etape === "infusion") return `Infusé ${formaterNombre(m.minutes, 0)}\u00a0min`;
  return libelleMoment(m, "fermentescible");
}

const REGLES_EMPATAGE = new Set(["cuve-empatage", "chaudiere", "epaisseur", "rincage", "saccharification"]);

/** Un hopstand se tient sous l'ébullition : à 99 °C au plus au niveau de la mer, au point d'ébullition en altitude. */
export const temperatureMaxHopstand = (pointEbullition: number): number => Math.min(99, Math.floor(pointEbullition + 1e-9));

/**
 * `depart` : la recette telle qu'elle était à l'ouverture de l'éditeur (son fichier), et `contexteDepart` ses réglages
 * d'alors (goût, calcul ou main), pour dire si le calcul du jour a changé ses sels.
 */
export function preparerEditeur(recette: RecetteBeerJson, contexte: Contexte = {}, depart?: RecetteBeerJson, contexteDepart: Contexte = contexte): EditeurAffiche {
  const analyse = analyserRecette(recette, contexte);
  const fiche = preparerFiche(recette, contexte, analyse);
  const alertes = alertesDe(recette, analyse);
  const ing = recette.ingredients;
  const kg = ing.fermentable_additions.map((f) => (isMass(f.amount) ? toKilograms(f.amount) : 0));
  const total = kg.reduce((s, v) => s + v, 0);
  const fermentescibles = ing.fermentable_additions.map((f, i): LigneFermentescible => {
    const detail = [f.color ? formaterCouleurDuMalt(f.color, contexte.uniteCouleur) : "", isMass(f.amount) && total > 0 ? `${formaterNombre((100 * kg[i]!) / total, 0)} %` : ""].filter(Boolean).join(" · ");
    const moment = momentAjout(recette, f.timing, { grain: f.type === "grain" });
    const choix = choixMoments("fermentescible", f);
    return {
      nom: f.name,
      detail,
      texte: [detail, momentCourt(moment)].filter(Boolean).join(" · "),
      // La ligne s'ouvre toujours : sur le genre, puis sur le moment quand il peut se choisir.
      ouvrable: true,
      genre: f.type as GenreFermentescible,
      quantite: isMass(f.amount) ? kg[i]! : toLiters(f.amount),
      unite: isMass(f.amount) ? "kg" : "L",
      moment,
      choix,
    };
  });
  const ibus = analyse.calcul.amertume.houblons;
  const houblons = (ing.hop_additions ?? []).map((h, i): LigneHoublon => {
    const moment = momentAjout(recette, h.timing, { houblon: true });
    const ibu = ibus[i]?.ibu ?? 0;
    const cru = moment.etape === "fermentation";
    const amertume = `${formaterNombre(ibu, 0)} IBU`;
    return {
      nom: h.name,
      // « Ébullition, 60 min · 22 IBU » ; un houblon à cru ne donne pas d'amertume, son moment le dit déjà.
      texte: cru ? libelleMoment(moment) : `${libelleMoment(moment)} · ${amertume}`,
      ouvrable: true,
      detail: [(h as { origin?: string }).origin ?? "", h.form === "pellet" ? "granulés" : h.form === "leaf" ? "cônes" : ""].filter(Boolean).join(" · "),
      grammes: isMass(h.amount) ? toGrams(h.amount) : 0,
      alpha: h.alpha_acid?.value ?? 0,
      moment,
      ibu: cru ? "à cru" : amertume,
    };
  });
  const traitement = indicesTraitement(recette);
  const divers = (ing.miscellaneous_additions ?? []).flatMap((d, indice): LigneDivers[] => {
    if (traitement.has(indice)) return [];
    const a = d.amount as { unit: string; value: number };
    const masse = isMass(a as never);
    const volume = !masse && isVolume(a as never);
    const moment = d.timing ? momentAjout(recette, d.timing) : null;
    const genre = LIBELLES_DIVERS[d.type as TypeDivers] ?? "";
    return [{
      indice,
      nom: d.name,
      detail: genre,
      texte: [moment ? libelleMoment(moment, "divers") : "Sans moment", genre].filter(Boolean).join(" · "),
      ouvrable: true,
      quantite: masse ? toGrams(a as never) : volume ? toLiters(a as never) * 1000 : a.value,
      unite: masse ? "g" : volume ? "mL" : a.unit === "each" ? "unités" : a.unit,
      moment,
    }];
  });
  const l = ing.culture_additions?.[0];
  const cat = l ? levureDuCatalogue(l) : undefined;

  // ── Empâtage
  const v = analyse.calcul.volumes;
  const lignesPaliers = fiche.empatage.paliers;
  const empatage: EmpatageEdite | null = recette.mash ? {
    grain: recette.mash.grain_temperature ? toCelsius(recette.mash.grain_temperature) : 18,
    rapport: v?.rapport ?? RAPPORT_PAR_DEFAUT,
    paliers: paliersDe(recette).map(({ palier: p, indice }, k) => ({
      indice, nom: p.name, type: p.type, temperature: toCelsius(p.step_temperature), duree: toMinutes(p.step_time), consigne: lignesPaliers[k]?.detail ?? "",
    })),
    alertes: alertes.filter((a) => REGLES_EMPATAGE.has(a.regle)),
  } : null;

  // ── Eau
  const w = analyse.eau;
  let eau: EauEditee | null = null;
  if (w && v) {
    const t = w.traitement;
    const proposes = (Object.keys(SELS) as Sel[]).filter((k) => (contexte.produits ?? PRODUITS_PAR_DEFAUT)[k] || (t.empatage[k] ?? 0) > 0 || (t.rincage[k] ?? 0) > 0);
    const lignes = (ou: "empatage" | "rincage", litres: number): SelEdite[] => proposes.map((k) => ({
      sel: k, nom: SELS[k].nom, formule: SELS[k].formule, grammes: t[ou][k] ?? 0, pas: litres >= 100 ? 1 : 0.1,
    }));
    // Votre eau (réglages) d'abord, puis les eaux connues.
    const eaux = [...(contexte.eauParDefaut ? [contexte.eauParDefaut] : []), ...EAUX_DE_DEPART.filter((e) => e.nom !== contexte.eauParDefaut?.nom)];
    const connue = eaux.find((e) => e.nom === w.depart.nom);
    const res = w.resultat;
    eau = {
      auto: w.auto,
      depart: { nom: w.depart.nom, ions: w.depart.ions, choix: connue ? connue.nom : "saisie", choixPossibles: eaux.map((e) => e.nom) },
      manuel: [
        { titre: `Eau d’empâtage · ${formaterLitres(v.eauEmpatage)}`, ou: "empatage", sels: lignes("empatage", v.eauEmpatage), acide: t.acideEmpatage },
        { titre: `Eau de rinçage · ${formaterLitres(v.eauRincage)}`, ou: "rincage", sels: lignes("rincage", v.eauRincage), acide: t.acideRincage },
      ],
      acide: nomDeLAcide(t.acide, t.concentration ?? CONCENTRATIONS_PAR_DEFAUT[t.acide]),
      phVise: w.phVise,
      rapport: {
        vise: w.objectif.rapport, recommande: w.objectif.recommande, suitLeStyle: w.objectif.suitLeStyle,
        position: positionDuRapport(w.objectif.rapport), libelle: libelleRapport(w.objectif.rapport),
      },
      estimation: {
        phDistille: res.phDistille !== null ? formaterNombre(res.phDistille, 2) : "—",
        alcaliniteResiduelle: `${formaterNombre(res.alcaliniteResiduelle * 50.04, 0)}\u00a0mg/L`,
        phSansAcide: res.phSansAcide !== null ? formaterNombre(res.phSansAcide, 2) : "—",
      },
      recalcul: null,
    };
    const avant = w.auto && depart ? selsRecalcules(depart, contexteDepart) : null;
    if (avant) eau.recalcul = { texte: SELS_RECALCULES, avant };
  }
  const x = analyse.calcul;
  const litres = toLiters(recette.batch_size), rendement = recette.efficiency.brewhouse?.value ?? 75, ebullition = dureeEbullition(recette);
  const hors = (k: number) => fiche.tuiles[k]?.hors ?? false;
  const tuiles: Tuile[] = [
    { titre: "DI\u00a0°P", valeur: formaterNombre(x.densites.di, 1), hors: hors(0) },
    { titre: "DF\u00a0°P", valeur: formaterNombre(x.densites.df, 1), hors: hors(1) },
    { titre: "Alcool\u00a0%", valeur: formaterNombre(x.densites.alcool, 1), hors: hors(2) },
    { titre: "IBU", valeur: formaterNombre(x.amertume.ibu, 0), hors: hors(3) },
    { titre: contexte.uniteCouleur ?? "EBC", valeur: formaterCouleur(x.couleur.ebc, contexte.uniteCouleur).replace(/\u00a0(EBC|SRM)$/, ""), hors: hors(4) },
  ];
  const parts = contexte.reglages ?? REGLAGES_CALCUL;
  return {
    tuiles,
    alertes,
    resume: resumeAlertes(alertes),
    explications: {
      premierMout: `Dans la chaudière dès le rinçage : il bout toute l’ébullition, amertume majorée de ${formaterNombre(parts.premierMout, 0)}\u00a0%.`,
      houblonEmpatage: `Dans la maische : amertume réduite à ${formaterNombre(parts.houblonEmpatage, 0)}\u00a0% de celle d’une ébullition entière.`,
    },
    hopstandMax: temperatureMaxHopstand(analyse.pointEbullition),
    general: {
      nom: recette.name,
      style: codeStyle(recette),
      volume: litres,
      rendement,
      ebullition,
      materiel: analyse.materielBj ? `${analyse.materielBj.name}, choisi d’après le volume` : "Aucun matériel",
      resume: [
        recette.name.trim(), codeStyle(recette) ?? "",
        `${formaterNombre(litres, Number.isInteger(litres) ? 0 : 1)}\u00a0L`,
        `${formaterNombre(rendement, Number.isInteger(rendement) ? 0 : 1)}\u00a0%`,
        `${formaterNombre(ebullition, 0)}\u00a0min`,
      ].filter(Boolean).join(" · "),
    },
    fermentescibles,
    totalGrain: formaterMasse(total),
    houblons,
    amertume: `${formaterNombre(analyse.calcul.amertume.ibu, 0)} IBU`,
    divers,
    levure: l ? {
      nom: `${l.name}${l.producer ? ` · ${l.producer}` : ""}`,
      detail: [l.attenuation ? `atténuation ${formaterNombre(l.attenuation.value, 0)} %` : "",
        cat?.temperature_range ? `${formaterNombre(cat.temperature_range.minimum.value, 0)} à ${formaterNombre(cat.temperature_range.maximum.value, 0)} °C` : "",
        cat?.alcohol_tolerance ? `jusqu’à ${formaterNombre(cat.alcohol_tolerance.value, 0)} % d’alcool` : ""].filter(Boolean).join(" · "),
    } : null,
    fermentation: (recette.fermentation?.fermentation_steps ?? []).map((e) => ({
      nom: e.name,
      temperature: e.start_temperature ? toCelsius(e.start_temperature) : null,
      jours: e.step_time ? toMinutes(e.step_time) / 1440 : null,
    })),
    carbonatation: recette.carbonation ?? null,
    notes: recette.notes ?? "",
    fiche,
    empatage,
    eau,
  };
}

// ── Retirer un ingrédient, et l'annuler ───────────────────────────────────────────────────────────────────────────
/**
 * Retirer un malt, un houblon ou un divers ne demande pas de confirmation : l'annonce (« Maris Otter Pale retiré ») porte
 * un bouton « Annuler », qui le remet à sa place avec sa quantité et son moment (tickets n° 31 et 32, décidé le
 * 4 décembre 2026). Pour un divers, `i` est son rang dans le fichier (`LigneDivers.indice`).
 */
export interface Retrait { retirer: Modification; annonce: string; annuler: Modification; remis: string }

export function retrait(recette: RecetteBeerJson, quoi: "fermentescible" | "houblon" | "divers", i: number): Retrait | null {
  if (quoi === "divers") {
    const d = recette.ingredients.miscellaneous_additions?.[i];
    if (!d) return null;
    const moment = d.timing ? momentAjout(recette, d.timing) : null;
    return { retirer: retirerDivers(i), annonce: `${d.name} retiré`, annuler: remettreDivers(i, d, moment), remis: `${d.name} remis` };
  }
  if (quoi === "fermentescible") {
    const f = recette.ingredients.fermentable_additions[i];
    if (!f) return null;
    const moment = momentAjout(recette, f.timing, { grain: f.type === "grain" });
    return { retirer: retirerFermentescible(i), annonce: `${f.name} retiré`, annuler: remettreFermentescible(i, f, moment), remis: `${f.name} remis` };
  }
  const h = recette.ingredients.hop_additions?.[i];
  if (!h) return null;
  const moment = momentAjout(recette, h.timing, { houblon: true });
  return { retirer: retirerHoublon(i), annonce: `${h.name} retiré`, annuler: remettreHoublon(i, h, moment), remis: `${h.name} remis` };
}

// ── Les balles de riz proposées par une alerte (ticket n° 104) ─────────────────────────────────────────────────────
/**
 * « Ajouter », dans l'alerte « Grain sans enveloppe » : les balles de riz du catalogue s'ajoutent comme tout
 * fermentescible (`ajouterFermentescible`, à l'empâtage pour le type `other`), avec la quantité proposée ; rien de
 * propre à Densitron n'entre dans le fichier. L'annonce porte « Annuler », qui retire ces balles-là, et elles seules,
 * même si d'autres saisies ont suivi.
 */
export interface AjoutAnnulable { ajouter: Modification; annonce: string; annuler: Modification; retire: string }

export function ajoutDeBallesDeRiz(kg: number): AjoutAnnulable {
  const balles = FERMENTESCIBLES.find((f) => f.name === BALLES_DE_RIZ)!;
  const ajoutees = (f: AjoutFermentescible) => f.name === BALLES_DE_RIZ && isMass(f.amount) && Math.abs(toKilograms(f.amount) - kg) < 1e-6;
  return {
    ajouter: ajouterFermentescible(balles, kg),
    annonce: `Balles de riz ajoutées : ${formaterBalles(kg)}`,
    annuler: (r) => {
      const liste = r.ingredients.fermentable_additions;
      const i = liste.map(ajoutees).lastIndexOf(true);
      return i < 0 ? r : retirerFermentescible(i)(r);
    },
    retire: "Balles de riz retirées",
  };
}

// ── L'effet d'un ajout, avant de le faire ─────────────────────────────────────────────────────────────────────────
export interface EffetAjout { changements: string[]; nouvelles: Alerte[] }

export function effetAjout(recette: RecetteBeerJson, modification: Modification, contexte: Contexte = {}): EffetAjout {
  const a = analyserRecette(recette, contexte);
  const essai = modification(recette);
  const b = analyserRecette(essai, contexte);
  const changements: string[] = [];
  const comparer = (nom: string, x: number, y: number, f: (v: number) => string) => { if (f(x) !== f(y)) changements.push(`${nom} ${f(x)} → ${f(y)}`); };
  comparer("DI", a.calcul.densites.di, b.calcul.densites.di, formaterPlato);
  comparer("couleur", a.calcul.couleur.ebc, b.calcul.couleur.ebc, (v) => formaterCouleur(v, contexte.uniteCouleur));
  comparer("amertume", a.calcul.amertume.ibu, b.calcul.amertume.ibu, (v) => `${formaterNombre(v, 0)} IBU`);
  comparer("DF", a.calcul.densites.df, b.calcul.densites.df, formaterPlato);
  comparer("alcool", a.calcul.densites.alcool, b.calcul.densites.alcool, (v) => `${formaterNombre(v, 1)} %`);
  return { changements, nouvelles: nouvellesAlertes(alertesDe(recette, a), alertesDe(essai, b)) };
}

// ── Le catalogue, en mots ─────────────────────────────────────────────────────────────────────────────────────────
export type EntreeCatalogue =
  | { quoi: "fermentescible"; entree: FermentescibleCatalogue }
  | { quoi: "houblon"; entree: HoublonCatalogue }
  | { quoi: "levure"; entree: LevureCatalogue }
  | { quoi: "divers"; entree: DiversCatalogue };

/** `unite` : l'unité de couleur réglée, pour les malts. */
export function decrireEntree(e: EntreeCatalogue, unite: UniteCouleur = "EBC"): string {
  switch (e.quoi) {
    case "fermentescible": {
      const f = e.entree;
      // « rendement estimé » : la source n'en donnait pas (ticket n° 8).
      return `${formaterCouleurDuMalt(f.color, unite)} · rendement ${f.rendementEstime ? "estimé " : ""}${formaterNombre(f.yield.fine_grind.value, 0)} % · ${f.max_in_batch.value < 100 ? `${formaterNombre(f.max_in_batch.value, 0)} % au plus` : "jusqu’à 100 %"}`;
    }
    case "houblon": return [`${formaterNombre(e.entree.alpha_acid.value, 1)}\u00a0% d’acides alpha`, e.entree.origin].filter(Boolean).join(" · ");
    case "levure": {
      const l = e.entree;
      return [l.producer, `atténuation ${formaterNombre(l.attenuation.value, 0)}\u00a0%`, l.temperature_range ? `${formaterNombre(l.temperature_range.minimum.value, 0)} à ${formaterNombre(l.temperature_range.maximum.value, 0)}\u00a0°C` : "", l.form === "dry" ? "sèche" : "liquide"].filter(Boolean).join(" · ");
    }
    case "divers": return LIBELLES_DIVERS[e.entree.type];
  }
}
