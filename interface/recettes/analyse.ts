// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Tout ce qui se calcule d'une recette, une seule fois : le matériel retenu, les chiffres, les volumes et le
// traitement de l'eau. La fiche et les points d'attention lisent ce même résultat ; l'éditeur le refait à chaque
// modification.

import type { MaterielBeerJson, RecetteBeerJson } from "./beerjson.ts";
import { calculerRecette, REGLAGES_CALCUL, type CalculRecette, type ReglagesCalcul } from "./calculs.ts";
import {
  PRODUITS_PAR_DEFAUT, calculerEau, objectifEau, rangeeDe, traitementAutomatique,
  type Produits, type RangeeChoisie,
} from "./eau.ts";
import { lireMateriel, type ParametresMateriel } from "./materiel.ts";
import { choisirMateriel, eauDepart, type EauDepart } from "./reference.ts";
import { lirePhVise, lireTraitement } from "./traitement.ts";
import { CONCENTRATIONS_PAR_DEFAUT, concentrationPermise, type Concentrations } from "./eau.ts";
import type { ReglagesAlertes, UniteCouleur } from "./reglages.ts";

/** pH d'empâtage visé quand la recette n'en écrit pas. */
export const PH_VISE = 5.4;

export interface Contexte {
  materiels?: MaterielBeerJson[];
  /**
   * Le volume sous le faux fond de chaque matériel (Réglages, une valeur par matériel, ticket n° 105) ; un matériel
   * absent compte 0.
   */
  sousFauxFond?: ReadonlyMap<MaterielBeerJson, number>;
  /** L'eau imposée (Hub'eau, analyse saisie dans l'éditeur), avant celle de la recette. */
  eau?: EauDepart;
  /** Votre eau (réglages) : celle des recettes qui n'écrivent pas la leur. */
  eauParDefaut?: EauDepart | null;
  produits?: Produits;
  /** La concentration de vos acides (Réglages › Produits pour l'eau) ; absente : celles par défaut. */
  acides?: Concentrations;
  /** Le calcium minimum que le calcul des sels atteint, en mg/L (Réglages › Produits pour l'eau) ; absent : 50. */
  calciumMinimum?: number;
  reglages?: ReglagesCalcul;
  phVise?: number;
  /**
   * Traitement de l'eau calculé (vrai) ou celui écrit dans la recette (faux). Par défaut : celui de la recette s'il y en
   * a un, le calcul sinon.
   */
  eauAuto?: boolean;
  /** Rapport sulfates / chlorures voulu (le curseur malté ↔ amer) ; null ou absent : celui du style. */
  rapport?: number | null;
  /** Les règles d'alerte désactivées et les seuils réglés (Réglages › Alertes). */
  alertes?: ReglagesAlertes;
  /** L'unité de couleur affichée : EBC (par défaut) ou SRM. */
  uniteCouleur?: UniteCouleur;
}

export interface AnalyseEau {
  depart: EauDepart;
  phVise: number;
  /** Vrai quand le traitement vient du calcul, faux quand il est celui écrit dans la recette. */
  auto: boolean;
  rangee: RangeeChoisie;
  objectif: ReturnType<typeof objectifEau>;
  traitement: ReturnType<typeof traitementAutomatique>;
  resultat: ReturnType<typeof calculerEau>;
}

export interface Analyse {
  materielBj: MaterielBeerJson | null;
  materiel: ParametresMateriel | null;
  calcul: CalculRecette;
  /** Null sans matériel, sans grain empâté ou sans eau de départ (ni dans la recette, ni dans vos réglages). */
  eau: AnalyseEau | null;
  /** Pourquoi l'eau ne se calcule pas ; null quand elle se calcule. */
  sansEau: "materiel" | "grain" | "eau" | null;
  /** Les réglages des alertes du contexte. */
  alertes: ReglagesAlertes;
  uniteCouleur: UniteCouleur;
  /** Le point d'ébullition de la brasserie, en °C (Réglages › Avancé) : 100 sans réglage. */
  pointEbullition: number;
}

export function analyserRecette(recette: RecetteBeerJson, contexte: Contexte = {}): Analyse {
  const materielBj = choisirMateriel(recette, contexte.materiels);
  const materiel = materielBj ? { ...lireMateriel(materielBj), volumeSousFauxFond: contexte.sousFauxFond?.get(materielBj) ?? 0 } : null;
  const calcul = calculerRecette(recette, materiel, contexte.reglages ?? REGLAGES_CALCUL);
  const v = calcul.volumes;
  let eau: AnalyseEau | null = null;
  const depart = contexte.eau ?? eauDepart(recette, contexte.eauParDefaut ?? null);
  const sansEau = !v ? "materiel" : v.grainKg <= 0 ? "grain" : !depart ? "eau" : null;
  if (v && v.grainKg > 0 && depart) {
    const phVise = contexte.phVise ?? lirePhVise(recette) ?? PH_VISE;
    const ecrit = lireTraitement(recette);
    const auto = contexte.eauAuto ?? ecrit === null;
    const lager = (recette.ingredients.culture_additions ?? []).some((l) => l.type === "lager");
    const rangee = rangeeDe(recette, { di: calcul.densites.di, ibu: calcul.amertume.ibu, srm: calcul.couleur.srm }, lager);
    const objectif = objectifEau(recette, rangee, contexte.rapport ?? null);
    // Le traitement calculé emploie l'acide à la concentration du bidon ; celui de la recette garde la concentration
    // que son nom annonce, et prend celle du bidon quand il n'en dit rien.
    const acides = contexte.acides ?? CONCENTRATIONS_PAR_DEFAUT;
    const traitement = auto || !ecrit
      ? traitementAutomatique(recette, v.eauEmpatage, v.eauRincage, depart.ions, objectif, contexte.produits ?? PRODUITS_PAR_DEFAUT, phVise, undefined, acides, contexte.calciumMinimum)
      : { ...ecrit, concentration: ecrit.concentration ?? concentrationPermise(ecrit.acide, acides[ecrit.acide]) };
    const resultat = calculerEau(recette, v.eauEmpatage, v.eauRincage, depart.ions, traitement, phVise);
    eau = { depart, phVise, auto: auto || !ecrit, rangee, objectif, traitement, resultat };
  }
  return { materielBj, materiel, calcul, eau, sansEau, alertes: contexte.alertes ?? {}, uniteCouleur: contexte.uniteCouleur ?? "EBC", pointEbullition: contexte.reglages?.pointEbullition ?? 100 };
}
