// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La roue des minéraux de l'eau (prototype, « comme monEauDeBrassage ») : un graphique en étoile des six ions. Pour
// chacun, la plage conseillée par le style (un secteur), votre eau de départ (pointillés) et l'eau corrigée, dont le
// point dit si elle tombe dans la plage. Échelle en racine carrée jusqu'à 300 mg/L. Elle ne vaut qu'attachée à un
// style : elle s'affiche dans l'onglet Eau d'une recette, pas dans les Réglages (décidé le 3 décembre 2026).
// Ici, seulement la géométrie, dans un carré de 300 × 300 ; le dessin est dans interface/pages/.

import type { Ion, Ions } from "./eau.ts";

export const AXES_DE_LA_ROUE: readonly (readonly [Ion, string, number])[] = [
  ["cl", "Cl", -90], ["so4", "SO₄", -30], ["ca", "Ca", 30], ["mg", "Mg", 90], ["na", "Na", 150], ["hco3", "HCO₃", 210],
];
const C = 150, R = 112, MAX = 300;
const ech = (v: number) => R * Math.sqrt(Math.max(0, Math.min(v, MAX)) / MAX);
const pt = (angle: number, rayon: number): [number, number] => [C + rayon * Math.cos((angle * Math.PI) / 180), C + rayon * Math.sin((angle * Math.PI) / 180)];
const f1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

export interface Roue {
  /** Les cercles des graduations (25, 100, 200, 300 mg/L) et la place de leur étiquette. */
  graduations: { valeur: number; r: string; x: string; y: string }[];
  /** Pour chaque ion, le secteur de la plage conseillée (chemin SVG). */
  plages: { ion: Ion; d: string }[];
  /** Le nom de chaque axe, et sa place. */
  axes: { ion: Ion; nom: string; x: string; y: string }[];
  /** Les deux tracés : votre eau, l'eau corrigée (points SVG). */
  monEau: string;
  corrigee: string;
  /** Les points de l'eau corrigée, et ce qu'ils disent. */
  points: { ion: Ion; x: string; y: string; etat: "ok" | "limite" | "hors" }[];
}

/** `regleesParLePh` : les ions qui ne se jugent pas (les bicarbonates, quand l'acide tient le pH). */
export function roueDeLEau(avant: Ions, apres: Ions, plages: Record<Ion, readonly [number, number]>, regleesParLePh: Ion[] = []): Roue {
  const secteur = (a: number, r1: number, r2: number) => {
    const [x1, y1] = pt(a - 24, r2), [x2, y2] = pt(a + 24, r2), [x3, y3] = pt(a + 24, r1), [x4, y4] = pt(a - 24, r1);
    return `M${f1(x1)} ${f1(y1)}A${f1(r2)} ${f1(r2)} 0 0 1 ${f1(x2)} ${f1(y2)}L${f1(x3)} ${f1(y3)}A${f1(r1)} ${f1(r1)} 0 0 0 ${f1(x4)} ${f1(y4)}Z`;
  };
  const trace = (ions: Ions) => AXES_DE_LA_ROUE.map(([k, , a]) => pt(a, ech(ions[k])).map(f1).join(",")).join(" ");
  const dedans = (k: Ion, v: number) => v >= plages[k][0] - 0.5 && v <= plages[k][1] + 0.5;
  const proche = (k: Ion, v: number) => { const [a, z] = plages[k]; return v >= a - Math.max(5, a * 0.1) && v <= z + Math.max(5, z * 0.1); };
  return {
    graduations: [25, 100, 200, 300].map((valeur) => ({ valeur, r: f1(ech(valeur)), x: f1(C + 3), y: f1(C - ech(valeur) + 14) })),
    plages: AXES_DE_LA_ROUE.map(([k, , a]) => ({ ion: k, d: secteur(a, Math.max(2, ech(plages[k][0])), Math.max(ech(plages[k][1]), ech(plages[k][0]) + 3)) })),
    axes: AXES_DE_LA_ROUE.map(([k, nom, a]) => { const [x, y] = pt(a, R + 20); return { ion: k, nom, x: f1(x), y: f1(y + 5) }; }),
    monEau: trace(avant),
    corrigee: trace(apres),
    points: AXES_DE_LA_ROUE.map(([k, , a]) => {
      const [x, y] = pt(a, ech(apres[k]));
      return { ion: k, x: f1(x), y: f1(y), etat: dedans(k, apres[k]) || regleesParLePh.includes(k) ? "ok" : proche(k, apres[k]) ? "limite" : "hors" };
    }),
  };
}
