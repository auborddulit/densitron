// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Partager une recette (prototype, « Partager », étape 7) : deux fichiers. Le Markdown se lit (Gitea, GitHub, un
// forum) ; le BeerJSON s'importe dans un autre logiciel. Ni votre matériel ni votre commune n'y figurent : l'eau donne
// le profil visé, après traitement. Les notes restent privées, sauf si on les joint.
//
// Et la mise à l'échelle : une copie de la recette pour un autre volume, sur le même matériel (un seul matériel,
// décidé le 3 décembre 2026) ; les grains, houblons, levures et sels suivent le volume.

import { applyScale, toLiters, type BeerJsonRecipe } from "#adapters";
import { computeScale } from "#calc";
import type { RecetteBeerJson } from "./beerjson.ts";
import { analyserRecette, type Contexte } from "./analyse.ts";
import { formaterCouleur, formaterLitres, formaterNombre, formaterPlato, preparerFiche, type Ligne } from "./fiche.ts";
import { contenuDuFichier } from "./fichiers.ts";
import { LICENCES, type Licence } from "./reglages.ts";

export interface OptionsPartage { licence: Licence; notes: boolean }

const URL_LICENCE: Record<Licence, string | null> = {
  cc0: "https://creativecommons.org/publicdomain/zero/1.0/deed.fr",
  "cc-by": "https://creativecommons.org/licenses/by/4.0/deed.fr",
  "cc-by-sa": "https://creativecommons.org/licenses/by-sa/4.0/deed.fr",
  aucune: null,
};

/** Une cellule de tableau Markdown : sans barre verticale ni retour à la ligne. */
const cellule = (t: string) => t.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim() || "—";
const tableau = (tete: string[], lignes: string[][]) =>
  [tete, tete.map(() => "---"), ...lignes].map((l) => `| ${l.map(cellule).join(" | ")} |`).join("\n");
const lignes = (l: Ligne[]) => l.map((x) => [x.nom, x.detail, x.valeur]);

/** La recette en Markdown, à lire. */
export function markdownDePartage(recette: RecetteBeerJson, contexte: Contexte, o: OptionsPartage): string {
  const f = preparerFiche(recette, { ...contexte, materiels: [] });
  const a = analyserRecette(recette, contexte);
  const x = a.calcul;
  const V = formaterLitres(toLiters(recette.batch_size));
  const reglages = contexte.reglages;
  const parties: string[] = [
    `# ${recette.name}`,
    [recette.style ? `${recette.style.name} · ${recette.style.style_guide ?? "BJCP"}${recette.style.category_number !== undefined ? ` ${recette.style.category_number}${recette.style.style_letter ?? ""}` : ""}` : "Sans style"].join(""),
    tableau(["DI", "DF", "Alcool", "Amertume", "Couleur"], [[
      formaterPlato(x.densites.di), formaterPlato(x.densites.df), `${formaterNombre(x.densites.alcool, 1)} %`,
      `${formaterNombre(x.amertume.ibu, 0)} IBU (${reglages?.methode ?? "Tinseth"})`,
      `${formaterCouleur(x.couleur.ebc, contexte.uniteCouleur)} (${reglages?.couleur ?? "Morey"})`,
    ]]),
    `Quantités pour ${V} en fermenteur, rendement de ${formaterNombre(recette.efficiency.brewhouse?.value ?? 75, 0)} %. Les parts et les IBU suffisent pour refaire la recette sur un autre matériel.`,
    "## Fermentescibles",
    tableau(["Ingrédient", "Détail", "Part", `Pour ${V}`], f.recette.fermentescibles.map((x) => [x.nom, x.detail, x.part ?? "", x.valeur])),
  ];
  if (f.empatage.paliers.length) parties.push("## Empâtage", f.empatage.paliers.map((p) => `- ${p.nom}${p.valeur ? ` : ${p.valeur}` : ""}`).join("\n"));
  if (f.recette.houblons.length) parties.push("## Houblons", tableau(["Houblon", "Ajout", `Pour ${V}`], lignes(f.recette.houblons)));
  if (f.recette.divers.length) parties.push("## Divers", tableau(["Ingrédient", "Ajout", `Pour ${V}`], lignes(f.recette.divers)));
  if (a.eau) {
    const w = a.eau.resultat.empatage;
    parties.push("## Eau", `Eau d’empâtage visée, après traitement, en mg/L : calcium ${formaterNombre(w.ca, 0)}, magnésium ${formaterNombre(w.mg, 0)}, sodium ${formaterNombre(w.na, 0)}, sulfates ${formaterNombre(w.so4, 0)}, chlorures ${formaterNombre(w.cl, 0)}, bicarbonates ${formaterNombre(w.hco3, 0)}. pH d’empâtage visé : ${formaterNombre(a.eau.phVise, 1)}.`);
  }
  if (f.fermentation.levures.length || f.fermentation.etapes.length) {
    parties.push("## Fermentation", [...f.fermentation.levures, ...f.fermentation.etapes].map((l) => `- ${l.nom}${l.detail ? ` (${l.detail})` : ""}${l.valeur ? ` : ${l.valeur}` : ""}`).join("\n"));
    if (f.fermentation.carbonatation) parties.push(`Gaz carbonique : ${f.fermentation.carbonatation}.`);
  }
  if (o.notes && recette.notes?.trim()) parties.push("## Notes", recette.notes.trim());
  const url = URL_LICENCE[o.licence];
  parties.push("---", url ? `Recette sous licence [${LICENCES[o.licence].split(" :")[0]}](${url}). Faite avec Densitron.` : "Faite avec Densitron.");
  return `${parties.join("\n\n")}\n`;
}

/** Le nom de l'eau d'un fichier partagé : l'eau idéale après traitement, pas une eau de départ. */
export const NOM_PROFIL_VISE = "Profil visé";

/**
 * Une recette importée d'un fichier partagé par Densitron porte le profil visé de celui qui l'a partagée. Ce n'est pas
 * une eau de départ : on le retire, et la recette prend votre eau (Réglages › Votre eau). Décidé le 3 décembre 2026.
 */
export function sansProfilVise(recette: RecetteBeerJson): { recette: RecetteBeerJson; retire: boolean } {
  const eaux = recette.ingredients.water_additions ?? [];
  const autres = eaux.filter((w) => w.name !== NOM_PROFIL_VISE);
  if (autres.length === eaux.length) return { recette, retire: false };
  const x = structuredClone(recette);
  if (autres.length) x.ingredients.water_additions = autres;
  else delete x.ingredients.water_additions;
  return { recette: x, retire: true };
}

/**
 * La recette en BeerJSON, à importer ailleurs : sans l'eau de votre commune (remplacée par le profil visé, après
 * traitement), et sans notes sauf si on les joint.
 */
export function beerjsonDePartage(recette: RecetteBeerJson, contexte: Contexte, o: OptionsPartage): string {
  const a = analyserRecette(recette, contexte);
  const { notes: _notes, ...sans } = recette;
  const { water_additions: _eau, ...ingredients } = sans.ingredients;
  const w = a.eau?.resultat.empatage;
  const mgl = (value: number) => ({ unit: "mg/l" as const, value: Math.round(value) });
  const partagee: RecetteBeerJson = {
    ...sans,
    ingredients: w
      ? { ...ingredients, water_additions: [{ name: NOM_PROFIL_VISE, calcium: mgl(w.ca), magnesium: mgl(w.mg), sodium: mgl(w.na), sulfate: mgl(w.so4), chloride: mgl(w.cl), bicarbonate: mgl(w.hco3) }] }
      : ingredients,
    ...(o.notes && recette.notes ? { notes: recette.notes } : {}),
  };
  return `${JSON.stringify(contenuDuFichier(partagee), null, 2)}\n`;
}

/** Une copie de la recette pour un autre volume, au même rendement : tout ce qui se pèse suit le volume. */
export function mettreALEchelle(recette: RecetteBeerJson, volume: number): RecetteBeerJson {
  const rendement = recette.efficiency.brewhouse?.value ?? 75;
  const echelle = computeScale({ from_batch_size_l: toLiters(recette.batch_size), to_batch_size_l: volume, from_efficiency_pct: rendement, to_efficiency_pct: rendement });
  const r = applyScale(recette as unknown as BeerJsonRecipe, echelle) as unknown as RecetteBeerJson;
  const k = echelle.volume_factor;
  const arrondi = (v: number) => Math.round(v * 1000) / 1000;
  return {
    ...r,
    name: `${recette.name} · ${formaterNombre(volume, Number.isInteger(volume) ? 0 : 1)}\u00a0L`,
    batch_size: { unit: "l", value: arrondi(volume) },
    ingredients: {
      ...r.ingredients,
      fermentable_additions: r.ingredients.fermentable_additions.map((f) => ({ ...f, amount: { ...f.amount, value: arrondi(f.amount.value) } })),
      ...(r.ingredients.hop_additions ? { hop_additions: r.ingredients.hop_additions.map((h) => ({ ...h, amount: { ...h.amount, value: arrondi(h.amount.value) } })) } : {}),
      ...(r.ingredients.miscellaneous_additions
        ? { miscellaneous_additions: r.ingredients.miscellaneous_additions.map((d) => ({ ...d, amount: { ...d.amount, value: arrondi(d.amount.value * k) } })) }
        : {}),
    },
  };
}
