// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Amertume de chaque houblon, calculée par le moteur (computeIbu : Tinseth ou Rager à l'ébullition, cinétique de
// Malowicki et Shellhammer sous 100 °C), avec ce que Densitron ajoute :
//   - le hopstand prend la température de son étape d'ébullition ;
//   - le premier moût compte comme une ébullition complète, majorée (Brewtarget : 10 % ; Preis et Mitter, Brauwelt
//     1995, mesuraient +4 et +20 % d'IBU ; Hahn et Shellhammer, ASBC 2017, une différence négligeable) ;
//   - le houblon à l'empâtage compte pour une part d'une ébullition complète (Justus, MBAA Technical Quarterly 55(3),
//     2018 : 9,1 % de rendement contre 44,0 % à 60 minutes, soit environ 20 % ; Brewtarget compte 0) ;
//   - à cru ou au conditionnement : aucune amertume comptée ;
//   - le point d'ébullition de la brasserie (ticket n° 98) : en altitude, le moût bout sous 100 °C ; le moteur corrige
//     l'ébullition, le premier moût et l'empâtage par le rapport de Malowicki, et le hopstand garde sa température.

import { isMass, toGrams, toLiters } from "#adapters";
import { computeIbu } from "#calc";
import type { AjoutHoublon, RecetteBeerJson } from "./beerjson.ts";
import { dureeEbullition, momentAjout, type MomentAjout } from "./ajouts.ts";

export interface ReglagesAmertume {
  methode: "Tinseth" | "Rager";
  /** Majoration du premier moût, en % (0 à 20). */
  premierMout: number;
  /** Part d'une ébullition complète pour le houblon à l'empâtage, en % (0 à 30). */
  houblonEmpatage: number;
  /** Le point d'ébullition de la brasserie, en °C (85 à 100) ; absent : 100. */
  pointEbullition?: number;
}

export const REGLAGES_AMERTUME: ReglagesAmertume = { methode: "Tinseth", premierMout: 10, houblonEmpatage: 20, pointEbullition: 100 };
export const PLAGES_REGLAGES = { premierMout: [0, 20], houblonEmpatage: [0, 30], pointEbullition: [85, 100] } as const;

export interface AmertumeHoublon {
  ajout: AjoutHoublon;
  moment: MomentAjout;
  grammes: number;
  ibu: number;
}

export interface Amertume {
  ibu: number;
  houblons: AmertumeHoublon[];
}

/** `diSg` : la densité qui sert de référence au calcul (le moteur prend la DI, comme Werb). */
export function calculerAmertume(recette: RecetteBeerJson, diSg: number, reglages: ReglagesAmertume = REGLAGES_AMERTUME): Amertume {
  const duree = dureeEbullition(recette);
  const V = toLiters(recette.batch_size);
  const houblons = (recette.ingredients.hop_additions ?? []).map((ajout) => ({
    ajout,
    moment: momentAjout(recette, ajout.timing, { houblon: true }),
    grammes: isMass(ajout.amount) ? toGrams(ajout.amount) : 0,
  }));
  const contact = (m: MomentAjout): { time_min: number; temperature_c?: number; facteur: number } | null => {
    switch (m.etape) {
      case "ebullition": return { time_min: m.minutesAvantFin, facteur: 1 };
      case "hopstand": return { time_min: m.minutes, temperature_c: m.temperature, facteur: 1 };
      case "premier-mout": return { time_min: duree, facteur: 1 + reglages.premierMout / 100 };
      case "empatage": return { time_min: duree, facteur: reglages.houblonEmpatage / 100 };
      default: return null;
    }
  };
  const ibus = houblons.map((h) => {
    const c = contact(h.moment);
    if (!c || h.grammes <= 0 || c.facteur === 0) return 0;
    const r = computeIbu({
      method: reglages.methode,
      og: diSg,
      batch_size_l: V,
      ...(reglages.pointEbullition !== undefined && reglages.pointEbullition < 100 ? { boiling_point_c: reglages.pointEbullition } : {}),
      hops: [{ amount_g: h.grammes, alpha_acid_pct: h.ajout.alpha_acid?.value ?? 0, time_min: c.time_min, form: h.ajout.form ?? "pellet", ...(c.temperature_c !== undefined ? { temperature_c: c.temperature_c } : {}) }],
    });
    return r.total_ibu * c.facteur;
  });
  const detail = houblons.map((h, i) => ({ ...h, ibu: ibus[i]! }));
  return { ibu: ibus.reduce((a, b) => a + b, 0), houblons: detail };
}
