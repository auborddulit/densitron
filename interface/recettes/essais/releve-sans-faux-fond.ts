// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le relevé des volumes et des températures de l'empâtage des recettes d'exemple, avec un volume sous le faux fond et
// une perte de la cuve d'empâtage nuls (ticket n° 105) : les recettes de `releve-a-100.ts`, sur chacun des deux
// matériels d'essai, au niveau de la mer et à 95 °C (où l'eau des infusions est plafonnée), avec l'eau écrite sur les
// paliers. `volumes-sans-faux-fond.json` est ce relevé fait avant le ticket ; il se refait par
// `node interface/recettes/essais/releve-sans-faux-fond.ts`, ce qu'on ne fait que si un calcul change exprès.

import { writeFileSync } from "node:fs";
import { MATERIELS_ESSAI } from "../essais.ts";
import { lireMateriel } from "../materiel.ts";
import { calculerVolumes, ecrireEauDesPaliers, paliersDe } from "../volumes.ts";
import { recettesDuReleve } from "./releve-a-100.ts";

/** Les volumes, la température de l'eau d'empâtage et l'eau écrite sur les paliers, sans faux fond ni perte. */
export function releveSansFauxFond(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const m of MATERIELS_ESSAI) {
    const materiel = { ...lireMateriel(m), pertesCuveEmpatage: 0, volumeSousFauxFond: 0 };
    for (const [nom, r] of recettesDuReleve()) {
      for (const pointEbullition of [100, 95]) {
        const volumes = calculerVolumes(r, materiel, pointEbullition);
        const paliers = paliersDe(ecrireEauDesPaliers(r, volumes)).map(({ palier }) => [palier.amount ?? null, palier.infuse_temperature ?? null]);
        out[`${nom} · ${m.name} · ${pointEbullition} °C`] = { volumes, paliers };
      }
    }
  }
  return JSON.parse(JSON.stringify(out)) as Record<string, unknown>;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL("./volumes-sans-faux-fond.json", import.meta.url), `${JSON.stringify(releveSansFauxFond(), null, 1)}\n`);
}
