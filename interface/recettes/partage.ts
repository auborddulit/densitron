// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Partager une recette (prototype, « Partager », étape 7) : deux fichiers. Le Markdown se lit (Gitea, GitHub, un
// forum) ; le BeerJSON s'importe dans un autre logiciel. Ni votre matériel ni votre commune n'y figurent. Les notes
// restent privées, sauf si on les joint.
//
// La fiche Markdown décrit la bière, pas la brasserie (ticket n° 106) : quelqu'un d'autre doit pouvoir la refaire chez
// lui. Elle donne les cibles qui se mesurent (DI, DF, IBU et couleur avec leur méthode, profil d'eau visé, pH, volumes
// de CO₂) et les gestes tels quels (variétés, souche, parts, moments, températures, durées, paliers) ; les résultats de
// la brasserie (kilos, grammes, sels, acide, sucre de refermentation, sachets) n'y figurent pas, même comme repère. Les
// doses se rapportent au volume de la recette. L'amertume est celle que Densitron calcule, au point d'ébullition de la
// brasserie (ticket n° 98), que la fiche ne dit pas.
//
// Le BeerJSON garde ses quantités, mais pas d'eau : une eau ajoutée y est une eau utilisée, pas une eau visée.
//
// Et la mise à l'échelle : une copie de la recette pour un autre volume, sur le même matériel (un seul matériel,
// décidé le 3 décembre 2026) ; les grains, houblons, levures et sels suivent le volume.

import { applyScale, isMass, isVolume, toCelsius, toGrams, toLiters, toMinutes, type BeerJsonRecipe } from "#adapters";
import { computeScale } from "#calc";
import type { AjoutFermentescible, RecetteBeerJson } from "./beerjson.ts";
import { dureeEbullition, momentAjout, type MomentAjout } from "./ajouts.ts";
import { analyserRecette, type Contexte } from "./analyse.ts";
import { grainsEmpates, lireFermentescibles, type FermentescibleLu } from "./densites.ts";
import { IONS } from "./eau.ts";
import { comparerMoments, formaterCouleur, formaterCouleurDuMalt, formaterNombre, formaterPlato, SYMBOLES } from "./fiche.ts";
import { contenuDuFichier } from "./fichiers.ts";
import { LICENCES, type Licence } from "./reglages.ts";
import { indicesTraitement } from "./traitement.ts";
import { paliersDe } from "./volumes.ts";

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

/** Un nombre français sans zéros inutiles : « 1 », « 0,9 », « 12,5 ». */
const nombreCourt = (v: number, decimales: number): string =>
  new Intl.NumberFormat("fr-FR", { maximumFractionDigits: decimales }).format(Math.abs(v) < 0.5 / 10 ** decimales ? 0 : v);
/** Une dose par litre de bière : au centième sous 10, au dixième au-delà (au millième sous 0,1). */
const formaterDose = (parLitre: number, unite: string): string =>
  `${nombreCourt(parLitre, parLitre >= 10 ? 1 : parLitre >= 0.1 ? 2 : 3)}\u00a0${unite}/L`;
const jours = (n: number): string => `${formaterNombre(n, 0)}\u00a0jour${Math.round(n) > 1 ? "s" : ""}`;

/**
 * Le nom d'un ingrédient sans le fabricant placé devant : « Thomas Fawcett - Munich Malt » devient « Munich Malt ». Un
 * nom sans tiret entre deux espaces (« Château Pilsen 2RS ») reste tel quel.
 */
export function nomSansFabricant(nom: string): string {
  const m = /^\s*\S.*?\s[-–]\s+(\S.*)$/.exec(nom);
  return (m ? m[1]! : nom).trim();
}

/**
 * Des valeurs arrondies à l'entier, dont la somme fait `total` : chacune prend sa partie entière, et ce qui manque va
 * aux plus grands restes. C'est ainsi que les parts font 100 % et que les IBU des ajouts font l'amertume affichée.
 */
function repartir(valeurs: number[], total: number): number[] {
  const bas = valeurs.map((v) => Math.floor(v + 1e-9));
  let reste = total - bas.reduce((s, x) => s + x, 0);
  const ordre = valeurs.map((v, i) => ({ i, r: v - bas[i]! })).sort((a, b) => b.r - a.r);
  for (const { i } of ordre) {
    if (reste <= 0) break;
    bas[i]!++;
    reste--;
  }
  return bas;
}

/** Le moment d'un ajout, tel quel, pour quelqu'un qui brasse ailleurs : « 60 min avant la fin », « hopstand à 80 °C, 20 min »… */
export function momentDePartage(m: MomentAjout): string {
  switch (m.etape) {
    case "empatage": return "à l’empâtage";
    case "infusion": return `infusé ${formaterNombre(m.minutes, 0)}\u00a0min`;
    case "premier-mout": return "premier moût";
    case "ebullition": return m.minutesAvantFin === 0 ? "à la fin de l’ébullition" : `${formaterNombre(m.minutesAvantFin, 0)}\u00a0min avant la fin`;
    case "hopstand": return `hopstand à ${formaterNombre(m.temperature, 0)}\u00a0°C, ${formaterNombre(m.minutes, 0)}\u00a0min`;
    case "conditionnement": return "au conditionnement";
    case "fermentation": {
      const d = m.declencheur;
      return ["en fermentation",
        d?.type === "jour" ? `au jour ${formaterNombre(d.jour, 0)}` : d?.type === "densite" ? `à ${formaterPlato(d.plato)}` : d?.type === "ph" ? `à pH\u00a0${nombreCourt(d.ph, 2)}` : "",
        m.jours !== undefined ? `${jours(m.jours)} de contact` : ""].filter(Boolean).join(", ");
    }
  }
}

const FORMES: Record<string, string> = { pellet: "pellets", leaf: "fleurs", "leaf (wet)": "fleurs fraîches", plug: "fleurs pressées", powder: "poudre", extract: "extrait" };
const TYPES_PALIER: Record<string, string> = { infusion: "infusion", temperature: "chauffe", decoction: "décoction" };
/** Ce qui s'ajoute au conditionnement pour refermenter : un résultat de la brasserie, dont la fiche ne dit que le geste. */
const SUCRES = new Set<AjoutFermentescible["type"]>(["sugar", "honey", "extract", "dry extract"]);
const FRUITS = new Set<AjoutFermentescible["type"]>(["fruit", "juice"]);

/** La recette en Markdown, à lire : la bière, pas la brasserie (ticket n° 106). */
export function markdownDePartage(recette: RecetteBeerJson, contexte: Contexte, o: OptionsPartage): string {
  const a = analyserRecette(recette, contexte);
  const x = a.calcul;
  const V = toLiters(recette.batch_size);
  const unite = contexte.uniteCouleur ?? "EBC";
  const methode = contexte.reglages?.methode ?? "Tinseth";
  const parts: string[] = [
    `# ${recette.name}`,
    recette.style ? `${recette.style.name} · ${recette.style.style_guide ?? "BJCP"}${recette.style.category_number !== undefined ? ` ${recette.style.category_number}${recette.style.style_letter ?? ""}` : ""}` : "Sans style",
    tableau(["DI", "DF", "Alcool", "Amertume", "Couleur"], [[
      formaterPlato(x.densites.di), formaterPlato(x.densites.df), `${formaterNombre(x.densites.alcool, 1)}\u00a0%`,
      `${formaterNombre(x.amertume.ibu, 0)}\u00a0IBU (${methode})`,
      `${formaterCouleur(x.couleur.ebc, unite)} (${contexte.reglages?.couleur ?? "Morey"})`,
    ]]),
  ];

  // ── Malts : le nom sans fabricant, la couleur et la part ; les grains infusés à part ; les fruits en g/L.
  const lus = lireFermentescibles(recette);
  const amorcage = lus.filter((f) => f.moment.etape === "conditionnement" && SUCRES.has(f.ajout.type));
  const avecPart = lus.filter((f) => !amorcage.includes(f) && !FRUITS.has(f.ajout.type));
  const principaux = avecPart.filter((f) => f.moment.etape !== "infusion");
  const infuses = avecPart.filter((f) => f.moment.etape === "infusion");
  const total = avecPart.reduce((s, f) => s + f.kg, 0);
  const dixiemes = repartir(avecPart.map((f) => (total > 0 ? (1000 * f.kg) / total : 0)), total > 0 ? 1000 : 0);
  const part = (f: FermentescibleLu) => `${nombreCourt(dixiemes[avecPart.indexOf(f)]! / 10, 1)}\u00a0%`;
  const couleur = (f: FermentescibleLu) => (f.ajout.color ? formaterCouleurDuMalt(f.ajout.color, unite).replace(/\u00a0(EBC|SRM)$/, "") : "—");
  const aLExtrait = grainsEmpates(lus).length === 0 && avecPart.some((f) => f.ajout.type === "extract" || f.ajout.type === "dry extract");
  const tousGrains = principaux.every((f) => f.ajout.type === "grain" || f.ajout.type === "other");
  const avecMoment = principaux.some((f) => f.moment.etape !== "empatage");
  parts.push(`## Malts · DI ${formaterPlato(x.densites.di)}, couleur ${formaterCouleur(x.couleur.ebc, unite)} (${contexte.reglages?.couleur ?? "Morey"})`);
  if (aLExtrait) parts.push("Recette à l’extrait.");
  if (principaux.length) {
    parts.push(tableau([tousGrains ? "Malt" : "Ingrédient", unite, "Part", ...(avecMoment ? ["Quand"] : [])],
      principaux.map((f) => [nomSansFabricant(f.ajout.name), couleur(f), part(f), ...(avecMoment ? [momentDePartage(f.moment)] : [])])));
  }
  if (infuses.length) {
    parts.push("Grains infusés, avant l’ébullition :", tableau(["Grain", unite, "Part", "Durée"],
      infuses.map((f) => [nomSansFabricant(f.ajout.name), couleur(f), part(f), f.moment.etape === "infusion" ? `${formaterNombre(f.moment.minutes, 0)}\u00a0min` : ""])));
  }
  if (avecPart.length) parts.push(`Chez l’auteur : ${[...principaux, ...infuses].map((f) => f.ajout.name.trim()).join(", ")}.`);
  const fruits = recette.ingredients.fermentable_additions.filter((f) => FRUITS.has(f.type) && (isMass(f.amount) || isVolume(f.amount)));
  if (fruits.length) {
    parts.push("Fruits et jus :", tableau(["Ingrédient", "Quand", "Dose"], fruits.map((f) => [
      f.name, momentDePartage(momentAjout(recette, f.timing)),
      isMass(f.amount) ? formaterDose(toGrams(f.amount) / V, "g") : formaterDose((toLiters(f.amount as never) * 1000) / V, "mL"),
    ])));
  }

  // ── Brassage : les paliers et l'ébullition, tels quels.
  const paliers = paliersDe(recette);
  parts.push("## Brassage");
  if (paliers.length) {
    parts.push(tableau(["Palier", "Type", "Température", "Durée"], paliers.map(({ palier: p }) => [
      p.name, TYPES_PALIER[p.type] ?? p.type, `${nombreCourt(toCelsius(p.step_temperature), 1)}\u00a0°C`, `${formaterNombre(toMinutes(p.step_time), 0)}\u00a0min`,
    ])));
  }
  parts.push(`Ébullition : ${formaterNombre(dureeEbullition(recette), 0)}\u00a0min.`);

  // ── Houblons : dose par litre, alpha du lot de l'auteur et IBU de chaque ajout, dont la somme fait l'amertume.
  const houblons = [...x.amertume.houblons].sort((p, q) => comparerMoments(p.moment, q.moment));
  if (houblons.length) {
    const amer = (m: MomentAjout) => m.etape === "ebullition" || m.etape === "hopstand" || m.etape === "premier-mout" || m.etape === "empatage";
    const ibus = repartir(houblons.map((h) => (amer(h.moment) ? h.ibu : 0)), Math.round(x.amertume.ibu));
    parts.push(`## Houblons · ${formaterNombre(x.amertume.ibu, 0)}\u00a0IBU (${methode}), doses par litre de bière`,
      tableau(["Houblon", "Quand", "Dose", "Alpha", "IBU"], houblons.map((h, i) => {
        const forme = h.ajout.form ? FORMES[h.ajout.form] : undefined;
        return [
          `${h.ajout.name}${forme ? `, ${forme}` : ""}`,
          momentDePartage(h.moment),
          h.grammes > 0 ? formaterDose(h.grammes / V, "g") : "—",
          h.ajout.alpha_acid ? `${nombreCourt(h.ajout.alpha_acid.value, 1)}\u00a0%` : "—",
          amer(h.moment) ? String(ibus[i]) : "—",
        ];
      })));
  }

  // ── Divers : en g/L, avec leur moment ; ni sel ni acide, l'eau visée suffit.
  const traitement = indicesTraitement(recette);
  const divers = (recette.ingredients.miscellaneous_additions ?? []).filter((d, i) => !traitement.has(i) && d.type !== "water agent");
  if (divers.length) {
    parts.push("## Divers · doses par litre de bière", tableau(["Divers", "Quand", "Dose"], divers.map((d) => {
      const q = d.amount as { unit: string; value: number };
      const dose = isMass(d.amount) ? formaterDose(toGrams(d.amount) / V, "g")
        : isVolume(d.amount) ? formaterDose((toLiters(d.amount) * 1000) / V, "mL")
        : formaterDose(q.value / V, q.unit === "each" ? "unité" : q.unit);
      return [d.name, d.timing ? momentDePartage(momentAjout(recette, d.timing)) : "", dose];
    })));
  }

  // ── Eau : le profil visé, après traitement (le rinçage s'il est traité), le rapport et le pH.
  if (a.eau) {
    const { traitement: t, resultat: w, phVise } = a.eau;
    const rincage = (x.volumes?.eauRincage ?? 0) > 0 && (Object.values(t.rincage).some((g) => (g ?? 0) > 0) || t.acideRincage > 0);
    const ligne = (nom: string, ions: typeof w.empatageTraitee) => [nom, ...IONS.map(([k]) => formaterNombre(ions[k], 0))];
    const e = w.empatageTraitee;
    parts.push("## Eau", "En mg/L, après traitement :",
      tableau(["Eau", ...IONS.map(([k]) => SYMBOLES[k])], [ligne("Empâtage", e), ...(rincage ? [ligne("Rinçage", w.rincageTraitee)] : [])]),
      `${e.cl > 0 ? `Rapport sulfates/chlorures : ${formaterNombre(e.so4 / e.cl, 1)}. ` : ""}pH d’empâtage visé : ${nombreCourt(phVise, 2)}.`);
  }

  // ── Levure et fermentation : la souche, les étapes, le gaz carbonique.
  const levures = recette.ingredients.culture_additions ?? [];
  if (levures.length) {
    parts.push("## Levure", levures.map((l) => {
      const precisions = [l.producer, l.product_id].filter((v): v is string => !!v?.trim());
      return `- ${l.name}${precisions.length ? ` (${precisions.join(", ")})` : ""}`;
    }).join("\n"));
  }
  const etapes = recette.fermentation?.fermentation_steps ?? [];
  if (etapes.length || recette.carbonation || amorcage.length) {
    parts.push("## Fermentation");
    if (etapes.length) {
      parts.push(tableau(["Étape", "Température", "Durée"], etapes.map((e) => [
        e.name, e.start_temperature ? `${nombreCourt(toCelsius(e.start_temperature), 1)}\u00a0°C` : "", e.step_time ? jours(toMinutes(e.step_time) / 1440) : "",
      ])));
    }
    if (recette.carbonation) parts.push(`Carbonatation : ${formaterNombre(recette.carbonation, 1)} volumes de CO₂.`);
    if (amorcage.length) parts.push(`Refermentation au conditionnement (${amorcage.map((f) => f.ajout.name).join(", ")}).`);
  }

  if (o.notes && recette.notes?.trim()) parts.push("## Notes", recette.notes.trim());
  const url = URL_LICENCE[o.licence];
  parts.push("---", url ? `Recette sous licence [${LICENCES[o.licence].split(" :")[0]}](${url}). Faite avec Densitron.` : "Faite avec Densitron.");
  return `${parts.join("\n\n")}\n`;
}

/**
 * Le nom de l'eau qu'écrivait le partage en BeerJSON avant le ticket n° 106 : l'eau idéale après traitement, pas une
 * eau de départ. Le partage ne l'écrit plus ; l'import la retire toujours des fichiers d'avant.
 */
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
 * La recette en BeerJSON, à importer ailleurs : avec ses quantités, sans notes sauf si on les joint, et sans eau. Ni
 * celle de votre commune, ni le profil visé : en BeerJSON, une eau ajoutée est une eau utilisée, et un autre logiciel
 * la prendrait pour l'eau du brassage. L'eau visée voyage par la fiche Markdown (ticket n° 106).
 */
export function beerjsonDePartage(recette: RecetteBeerJson, _contexte: Contexte, o: OptionsPartage): string {
  const { notes: _notes, ...sans } = recette;
  const { water_additions: _eau, ...ingredients } = sans.ingredients;
  const partagee: RecetteBeerJson = { ...sans, ingredients, ...(o.notes && recette.notes ? { notes: recette.notes } : {}) };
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
