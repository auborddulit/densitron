// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Densités en degrés Plato, la seule unité que Densitron affiche. Le moteur calcule en densité spécifique (1,054) ;
// ces deux fonctions font le passage, avec le polynôme de l'ASBC et son inverse.

/** °P d'un moût de densité spécifique `sg` (ASBC, polynôme du troisième degré). */
export const platoDepuisSg = (sg: number): number => -616.868 + 1111.14 * sg - 630.272 * sg * sg + 135.997 * sg * sg * sg;

/** Densité spécifique d'un moût à `p` °P (inverse usuel, à 0,0005 près sur 0 à 30 °P). */
export const sgDepuisPlato = (p: number): number => 1 + p / (258.6 - (p / 258.2) * 227.1);
