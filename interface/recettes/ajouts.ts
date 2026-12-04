// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le moment de chaque ajout, lu dans un fichier BeerJSON 1.0. Le format n'a que quatre usages (empâtage, ébullition,
// fermentation, conditionnement) ; le reste se dit par l'étape d'ébullition à laquelle l'ajout renvoie, comme le fait
// Brewtarget :
//   - une étape avant l'ébullition proprement dite (montée en température, sous 100 °C) : houblon de premier moût,
//     grain infusé ;
//   - une étape après elle, sous 100 °C : hopstand, à la température de l'étape ;
//   - sans étape, ou à l'étape d'ébullition : minutes avant la fin (`time`, ou à défaut `duration`).
// Un ajout de fermentation se déclenche à un jour (`time`), à une densité (`specific_gravity`) ou à un pH (`pH`).
// L'extension `add_to_whirlpool` de Werb se lit comme un hopstand ; Densitron ne l'écrit jamais.

import { toCelsius, toMinutes, toSpecificGravity } from "#adapters";
import type { TimeType } from "#adapters";
import type { EtapeEbullition, Moment, RecetteBeerJson } from "./beerjson.ts";
import { platoDepuisSg } from "./unites.ts";

export type Declencheur = { type: "jour"; jour: number } | { type: "densite"; plato: number } | { type: "ph"; ph: number };

export type MomentAjout =
  | { etape: "empatage" }
  | { etape: "infusion"; minutes: number }
  | { etape: "premier-mout" }
  | { etape: "ebullition"; minutesAvantFin: number }
  | { etape: "hopstand"; minutes: number; temperature: number }
  | { etape: "fermentation"; declencheur?: Declencheur; jours?: number }
  | { etape: "conditionnement" };

/** Température du hopstand quand ni l'étape ni l'ajout n'en donnent : celle de Werb. */
export const HOPSTAND_PAR_DEFAUT_C = 80;

const jours = (t: TimeType): number => toMinutes(t) / 1440;

/** Où se place l'étape d'ébullition proprement dite parmi les étapes de la recette (numérotées à partir de 1). */
export function etapeEbullition(etapes: EtapeEbullition[] = []): number {
  const k = etapes.findIndex((e) => !e.start_temperature || toCelsius(e.start_temperature) >= 99.5);
  return k < 0 ? 1 : k + 1;
}

/** Durée de l'ébullition, en minutes. */
export function dureeEbullition(recette: RecetteBeerJson): number {
  const etapes = recette.boil?.boil_steps ?? [];
  const principale = etapes[etapeEbullition(etapes) - 1];
  if (recette.boil?.boil_time) return toMinutes(recette.boil.boil_time);
  return principale?.step_time ? toMinutes(principale.step_time) : 60;
}

function declencheurDe(m: Moment): Declencheur | undefined {
  if (m.specific_gravity) {
    const g = m.specific_gravity;
    return { type: "densite", plato: g.unit === "plato" ? g.value : platoDepuisSg(toSpecificGravity(g)) };
  }
  if (m.pH) return { type: "ph", ph: m.pH.value };
  if (m.time) return { type: "jour", jour: jours(m.time) };
  return undefined;
}

/**
 * Le moment d'un ajout. `grain` dit si l'ajout est un grain : à l'étape d'avant ébullition, un grain est infusé,
 * un houblon est de premier moût, le reste entre au début de l'ébullition.
 */
export function momentAjout(recette: RecetteBeerJson, m: Moment | undefined, { grain = false, houblon = false } = {}): MomentAjout {
  const usage = m?.use ?? (grain ? "add_to_mash" : "add_to_boil");
  if (usage === "add_to_mash") return { etape: "empatage" };
  if (usage === "add_to_package") return { etape: "conditionnement" };
  if (usage === "add_to_fermentation") {
    const d = m ? declencheurDe(m) : undefined;
    return { etape: "fermentation", ...(d ? { declencheur: d } : {}), ...(m?.duration ? { jours: jours(m.duration) } : {}) };
  }
  const minutes = m?.time ? toMinutes(m.time) : m?.duration ? toMinutes(m.duration) : undefined;
  if ((usage as string) === "add_to_whirlpool") {
    return { etape: "hopstand", minutes: minutes ?? 0, temperature: m?.temperature ? toCelsius(m.temperature) : HOPSTAND_PAR_DEFAUT_C };
  }
  // add_to_boil
  const etapes = recette.boil?.boil_steps ?? [];
  const ebu = etapeEbullition(etapes);
  const duree = dureeEbullition(recette);
  if (m?.step !== undefined && m.step < ebu) {
    if (grain) return { etape: "infusion", minutes: minutes ?? 30 };
    if (houblon) return { etape: "premier-mout" };
    return { etape: "ebullition", minutesAvantFin: duree };
  }
  if (m?.step !== undefined && m.step > ebu) {
    const etape = etapes[m.step - 1];
    const t = etape?.start_temperature ? toCelsius(etape.start_temperature) : HOPSTAND_PAR_DEFAUT_C;
    return { etape: "hopstand", minutes: m.duration ? toMinutes(m.duration) : etape?.step_time ? toMinutes(etape.step_time) : 0, temperature: t };
  }
  return { etape: "ebullition", minutesAvantFin: minutes ?? duree };
}

/**
 * Le timing BeerJSON d'un moment, pour écrire un fichier. `etapes` est la liste des étapes d'ébullition de la recette,
 * déjà complétée (voir `etapesEbullition`). Pour l'ébullition, `time` (minutes avant la fin, lecture de Werb et de
 * Brewtarget) et `duration` (durée dans la chaudière, lecture de la documentation BeerJSON) valent la même chose.
 */
export function timingDe(moment: MomentAjout, etapes: EtapeEbullition[]): Moment {
  const min = (v: number) => ({ unit: "min" as const, value: Math.round(v) });
  const ebu = etapeEbullition(etapes);
  switch (moment.etape) {
    case "empatage":
      return { use: "add_to_mash" };
    case "conditionnement":
      return { use: "add_to_package" };
    case "premier-mout":
      return { use: "add_to_boil", step: 1 };
    case "infusion":
      return { use: "add_to_boil", step: 1, duration: min(moment.minutes) };
    case "ebullition":
      return { use: "add_to_boil", step: ebu, time: min(moment.minutesAvantFin), duration: min(moment.minutesAvantFin) };
    case "hopstand": {
      const k = etapes.findIndex((e, i) => i + 1 > ebu && e.start_temperature && Math.round(toCelsius(e.start_temperature)) === Math.round(moment.temperature));
      return { use: "add_to_boil", step: k + 1, duration: min(moment.minutes) };
    }
    case "fermentation": {
      const d = moment.declencheur;
      return {
        use: "add_to_fermentation",
        ...(d?.type === "jour" ? { time: { unit: "day" as const, value: Math.round(d.jour) } } : {}),
        ...(d?.type === "densite" ? { specific_gravity: { unit: "plato" as const, value: Math.round(d.plato * 10) / 10 } } : {}),
        ...(d?.type === "ph" ? { pH: { unit: "pH" as const, value: Math.round(d.ph * 100) / 100 } } : {}),
        ...(moment.jours !== undefined ? { duration: { unit: "day" as const, value: Math.round(moment.jours) } } : {}),
      };
    }
  }
}

/**
 * Les étapes d'ébullition qu'il faut à une liste de moments : une montée en température s'il y a un premier moût ou une
 * infusion, l'ébullition, puis un hopstand par température. C'est ce que `timingDe` attend.
 */
export function etapesEbullition(dureeMin: number, moments: MomentAjout[]): EtapeEbullition[] {
  const min = (v: number) => ({ unit: "min" as const, value: Math.round(v) });
  const c = (v: number) => ({ unit: "C" as const, value: v });
  const avant = moments.some((m) => m.etape === "premier-mout" || m.etape === "infusion");
  const infusion = Math.max(30, ...moments.flatMap((m) => (m.etape === "infusion" ? [m.minutes] : [])));
  const stands = new Map<number, number>();
  for (const m of moments) if (m.etape === "hopstand") stands.set(Math.round(m.temperature), Math.max(stands.get(Math.round(m.temperature)) ?? 0, m.minutes));
  return [
    ...(avant ? [{ name: "Montée en température", start_temperature: c(70), end_temperature: c(100), step_time: min(infusion) }] : []),
    { name: "Ébullition", start_temperature: c(100), step_time: min(dureeMin) },
    ...[...stands].sort((a, b) => b[0] - a[0]).map(([t, d]) => ({ name: `Hopstand à ${t} °C`, start_temperature: c(t), step_time: min(d) })),
  ];
}
