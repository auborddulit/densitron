// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le traitement de l'eau dans l'éditeur. Deux façons de faire, comme le prototype :
//   - automatique : Densitron calcule les sels et l'acide à chaque modification, et les écrit à l'enregistrement ;
//   - à la main : le traitement écrit dans la recette fait foi, chaque sel et l'acide se règlent un à un.
// Le choix et le rapport sulfates / chlorures voulu (le curseur malté ↔ amer) ne sont pas du BeerJSON : ils se gardent
// à côté de la recette, sur l'appareil (depot.ts), jamais dans son fichier.

import type { RecetteBeerJson } from "./beerjson.ts";
import { analyserRecette, PH_VISE, type Contexte } from "./analyse.ts";
import type { TraitementEau } from "./eau.ts";
import type { EauDepart } from "./reference.ts";
import { changerEauDepart, changerPhVise, ecrireTraitement, lirePhVise, lireTraitement, retirerTraitement } from "./traitement.ts";
import { ecrireEauDesPaliers } from "./volumes.ts";

export interface ReglagesEau {
  auto: boolean;
  /** Rapport sulfates / chlorures voulu ; null : celui du style. */
  rapport: number | null;
}

/** Sans réglage gardé : automatique si la recette n'écrit pas de traitement, à la main sinon. */
export const reglagesParDefaut = (r: RecetteBeerJson): ReglagesEau => ({ auto: lireTraitement(r) === null, rapport: null });

export const contexteEau = (g: ReglagesEau, contexte: Contexte = {}): Contexte => ({ ...contexte, eauAuto: g.auto, rapport: g.rapport });

/** Le curseur malté ↔ amer, de 0 à 100 : rapport de 0,25 à 9, sur une échelle logarithmique (prototype). */
export const positionDuRapport = (r: number): number => (Math.log(Math.max(0.25, Math.min(9, r)) / 0.25) / Math.log(36)) * 100;
export const rapportDeLaPosition = (p: number): number => Math.round(0.25 * 36 ** (p / 100) * 10) / 10;
export function libelleRapport(r: number): string {
  return r < 0.5 ? "Très malté" : r < 0.8 ? "Malté" : r <= 1.3 ? "Équilibré" : r <= 3 ? "Amer" : "Très amer";
}

/** Écrit dans la recette le traitement que donne l'analyse (calculé ou déjà écrit), aux volumes du moment. */
function ecrireSelon(r: RecetteBeerJson, g: ReglagesEau, contexte: Contexte, changer?: (t: TraitementEau) => TraitementEau): RecetteBeerJson {
  const a = analyserRecette(r, contexteEau(g, contexte));
  const v = a.calcul.volumes;
  if (!a.eau || !v) return r;
  const t = changer ? changer(a.eau.traitement) : a.eau.traitement;
  return ecrireTraitement(r, t, { empatage: v.eauEmpatage, rincage: v.eauRincage }, a.eau.depart);
}

/** « Ajuster à la main » : le traitement calculé s'écrit dans la recette, et devient réglable. */
export const passerALaMain = (g: ReglagesEau, contexte: Contexte = {}) => (r: RecetteBeerJson): RecetteBeerJson =>
  ecrireSelon(r, { ...g, auto: true }, contexte);

/** « Revenir au calcul automatique » : le traitement écrit s'efface ; il sera recalculé et réécrit à l'enregistrement. */
export const revenirAuCalcul = () => (r: RecetteBeerJson): RecetteBeerJson => retirerTraitement(r);

/** Un réglage à la main : `changer` reçoit le traitement écrit et rend le nouveau. */
export const modifierTraitement = (changer: (t: TraitementEau) => TraitementEau, contexte: Contexte = {}) => (r: RecetteBeerJson): RecetteBeerJson =>
  ecrireSelon(r, { auto: false, rapport: null }, contexte, changer);

/**
 * À l'enregistrement : le traitement (calculé, ou celui réglé à la main) s'écrit aux volumes définitifs de la recette,
 * pour que le fichier dise exactement ce qu'il faut ajouter. Chaque palier par infusion reçoit son eau et sa
 * température, telles que l'écran les montre, et le pH visé s'écrit toujours, même à 5,4 (ticket n° 47). Sans
 * matériel, les volumes ne se calculent pas : les paliers ne changent pas.
 */
export function finaliserEau(r: RecetteBeerJson, g: ReglagesEau, contexte: Contexte = {}): RecetteBeerJson {
  const traitee = ecrireSelon(r, g, contexte);
  const v = analyserRecette(traitee, contexteEau(g, contexte)).calcul.volumes;
  const avecEau = v ? ecrireEauDesPaliers(traitee, v) : traitee;
  return changerPhVise(contexte.phVise ?? lirePhVise(r) ?? PH_VISE)(avecEau);
}

/**
 * « Reprendre mon eau » (ticket n° 85) : la recette calculée pour une autre eau que la vôtre la reprend, par le même
 * geste que le choix de l'eau de départ (`changerEauDepart`). Réglée à la main, elle repasse en plus au calcul
 * automatique (`revenirAuCalcul`, décidé le 4 décembre 2026) : les sels réglés valaient pour l'ancienne eau. L'annonce
 * porte « Annuler », qui remet l'eau d'avant, et ses sels réglés à la main s'il y en avait, comme le retrait d'un
 * ingrédient.
 */
export interface Reprise {
  modifier: (r: RecetteBeerJson) => RecetteBeerJson;
  /** Les réglages de l'eau après le geste : toujours le calcul automatique. */
  reglages: ReglagesEau;
  annonce: string;
  annuler: (r: RecetteBeerJson) => RecetteBeerJson;
  /** Les réglages d'avant, que « Annuler » remet. */
  reglagesAvant: ReglagesEau;
  remis: string;
}

export function reprendreMonEau(recette: RecetteBeerJson, g: ReglagesEau, votre: EauDepart, contexte: Contexte = {}): Reprise {
  const ancienne = recette.ingredients.water_additions?.[0];
  const sels = g.auto ? null : lireTraitement(recette);
  const choisir = changerEauDepart(votre.nom, votre.ions);
  const remettreEau = (r: RecetteBeerJson): RecetteBeerJson => {
    if (!ancienne) return r;
    const x = structuredClone(r);
    x.ingredients.water_additions = [structuredClone(ancienne), ...(x.ingredients.water_additions ?? []).slice(1)];
    return x;
  };
  return {
    modifier: g.auto ? choisir : (r) => revenirAuCalcul()(choisir(r)),
    reglages: { ...g, auto: true },
    annonce: "Votre eau reprise, sels recalculés",
    annuler: (r) => (sels ? modifierTraitement(() => sels, contexte)(remettreEau(r)) : remettreEau(r)),
    reglagesAvant: g,
    remis: "Eau et sels d’avant remis",
  };
}
