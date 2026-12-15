// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'aide du réglage du point d'ébullition (Réglages › Avancé, ticket n° 98) : la température à laquelle l'eau pure bout
// à une altitude donnée, dans l'atmosphère standard. La pression suit la formule barométrique de l'atmosphère standard
// internationale (ISO 2533) ; la température d'ébullition, l'équation d'Antoine de l'eau, valable de 1 à 100 °C. Elle
// donne 100 °C au niveau de la mer et 96,7 °C à 1 000 m. L'altitude n'est pas gardée : seule la température l'est.

import { PLAGES_REGLAGES } from "./amertume.ts";

/** Les altitudes que le champ accepte, en mètres. */
export const PLAGE_ALTITUDE = [0, 5000] as const;

/** La pression de l'atmosphère standard à une altitude donnée, en pascals. */
const pression = (metres: number) => 101325 * Math.pow(1 - 2.25577e-5 * metres, 5.25588);

/** Le point d'ébullition de l'eau pure à une altitude, en °C au dixième, dans la plage du réglage. */
export function pointEbullitionALAltitude(metres: number): number {
  const mmHg = pression(Math.min(Math.max(metres, -1000), 10000)) / 133.322368;
  const t = 1730.63 / (8.07131 - Math.log10(mmHg)) - 233.426;
  const [bas, haut] = PLAGES_REGLAGES.pointEbullition;
  return Math.min(haut, Math.max(bas, Math.round(t * 10) / 10));
}
