// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce qui diffère entre deux versions d'une recette, pour choisir laquelle garder après un conflit (prototype, écran
// « Deux versions ») : le nom, le style, le volume, les chiffres et les ingrédients, ligne par ligne.
//
// Et la comparaison complète de deux recettes (`comparer`), partie par partie, dans l'ordre de la fiche : chaque ligne
// dit sa nature (ajoutée, retirée, changée, identique). Elle montre ce que la fiche montre (`preparerFiche`), avec le
// contexte de chaque recette : ses réglages, et son goût visé, qui se garde à côté du fichier (`depot.ts`).

import type { RecetteBeerJson } from "./beerjson.ts";
import { SELS, nomDeLAcide, CONCENTRATIONS_PAR_DEFAUT, type Sel } from "./eau.ts";
import { comparerMoments, formaterGrammes, formaterLitres, formaterMasse, formaterNombre, libelleMoment, preparerCarte, preparerFiche, type Contexte, type FicheAffichee } from "./fiche.ts";
import { lireEauDepart, lireTraitement } from "./traitement.ts";
import { toGrams, toKilograms, toLiters, isMass } from "#adapters";

const quantite = (q: { unit: string; value: number }) => (isMass(q as never) ? (toKilograms(q as never) >= 1 ? formaterMasse(toKilograms(q as never)) : formaterGrammes(toGrams(q as never))) : `${q.value} ${q.unit}`);

function ingredients(r: RecetteBeerJson): string[] {
  const i = r.ingredients;
  return [
    ...i.fermentable_additions.map((f) => `${f.name} ${quantite(f.amount as never)}`),
    ...(i.hop_additions ?? []).map((h) => `${h.name} ${quantite(h.amount as never)}`),
    ...(i.culture_additions ?? []).map((c) => c.name),
    ...(i.miscellaneous_additions ?? []).map((m) => `${m.name} ${quantite(m.amount as never)}`),
  ];
}

/** Les lignes qui diffèrent : [ce qui diffère, version A, version B]. */
export function differences(a: RecetteBeerJson, b: RecetteBeerJson): [string, string, string][] {
  const ca = preparerCarte(a), cb = preparerCarte(b);
  const lignes: [string, string, string][] = [
    ["Nom", ca.nom, cb.nom],
    ["Style et volume", ca.style, cb.style],
    ["Chiffres", `${ca.chiffres} · ${ca.ebc}`, `${cb.chiffres} · ${cb.ebc}`],
  ];
  const ia = ingredients(a), ib = ingredients(b);
  const seulA = ia.filter((x) => !ib.includes(x)), seulB = ib.filter((x) => !ia.includes(x));
  if (seulA.length || seulB.length) lignes.push(["Ingrédients", seulA.join(", ") || "—", seulB.join(", ") || "—"]);
  if ((a.notes ?? "") !== (b.notes ?? "")) lignes.push(["Notes", a.notes ? "modifiées" : "aucune", b.notes ? "modifiées" : "aucune"]);
  const restes = lignes.filter(([, x, y]) => x !== y);
  return restes.length ? restes : [["Contenu", "identique en apparence", "détails différents (empâtage, eau, fermentation…)"]];
}

// ── La comparaison par parties ───────────────────────────────────────────────────────────────────────────────────────

/** Les parties, dans l'ordre de la fiche (décidé dans le ticket n° 4, le 4 décembre 2026). */
export const PARTIES = ["Recette", "Chiffres", "Malts", "Houblons", "Divers", "Levure", "Empâtage", "Fermentation", "Eau", "Notes"] as const;
export type Partie = (typeof PARTIES)[number];

export type Nature = "ajoutee" | "retiree" | "changee" | "identique";
/** Une ligne : ce qu'elle vaut dans chaque recette ; `a` est vide pour une ligne ajoutée, `b` pour une ligne retirée. */
export interface LigneComparee { libelle: string; a: string; b: string; nature: Nature }
export interface PartieComparee { titre: Partie; lignes: LigneComparee[] }

type Paire = [libelle: string, valeur: string];
const assembler = (...morceaux: string[]): string => morceaux.filter(Boolean).join(" · ");

/** Ce que la fiche montre d'une recette, partie par partie, en paires [libellé, valeur]. */
function lignesDe(r: RecetteBeerJson, f: FicheAffichee): Record<Partie, Paire[]> {
  const style = f.meta.split(" · ")[0]!;
  const sels = (sels: Partial<Record<Sel, number>>, ou: string): Paire[] =>
    (Object.entries(sels) as [Sel, number][]).filter(([, g]) => g > 0).map(([k, g]) => [`${SELS[k].nom}, ${ou}`, formaterGrammes(g)]);
  const acide = (nom: string, ml: number, ou: string): Paire[] => (ml > 0 ? [[`${nom}, ${ou}`, `${formaterNombre(ml, ml < 10 ? 1 : 0)}\u00a0mL`]] : []);
  let eau: Paire[];
  if (f.eau) {
    eau = [
      ["Eau de départ", f.eau.depart.nom],
      ["Goût visé", `${f.eau.rapport.libelle} · sulfates / chlorures ${formaterNombre(f.eau.rapport.vise, 1)}`],
      ...f.eau.aAjouter.flatMap((groupe, i) => groupe.lignes.map((l): Paire => [`${l.nom}, ${i === 0 ? "empâtage" : "rinçage"}`, l.valeur])),
    ];
  } else {
    // Sans matériel ou sans eau, rien ne se calcule : restent l'eau et les sels écrits dans la recette.
    const depart = lireEauDepart(r), t = lireTraitement(r);
    const nom = t ? nomDeLAcide(t.acide, t.concentration ?? CONCENTRATIONS_PAR_DEFAUT[t.acide]) : "";
    eau = [
      ...(depart ? [["Eau de départ", depart.nom] as Paire] : []),
      ...(t ? [...sels(t.empatage, "empâtage"), ...acide(nom, t.acideEmpatage, "empâtage"), ...sels(t.rincage, "rinçage"), ...acide(nom, t.acideRincage, "rinçage")] : []),
    ];
  }
  return {
    Recette: [["Nom", f.nom], ["Style", style], ["Volume", formaterLitres(toLiters(r.batch_size))]],
    Chiffres: f.tuiles.map((t) => [t.titre, t.valeur]),
    Malts: f.recette.fermentescibles.map((l) => [l.nom, assembler(l.valeur, l.detail)]),
    // Dans l'ordre du brassage, comme la fiche ; sans l'amertume de chaque ajout, que les chiffres disent déjà.
    Houblons: [...f.calcul.amertume.houblons].sort((x, y) => comparerMoments(x.moment, y.moment)).map((h) =>
      [h.ajout.name, assembler(formaterGrammes(h.grammes), h.ajout.alpha_acid ? `${formaterNombre(h.ajout.alpha_acid.value, 1)}\u00a0%` : "", libelleMoment(h.moment))]),
    Divers: f.recette.divers.map((l) => [l.nom, assembler(l.valeur, l.detail)]),
    Levure: f.recette.levures.map((l) => [l.nom, assembler(l.valeur, l.detail)]),
    Empâtage: [...f.empatage.depart.map((l): Paire => [l.nom, l.valeur]), ...f.empatage.paliers.map((l): Paire => [l.nom, l.valeur])],
    Fermentation: [...f.fermentation.etapes.map((l): Paire => [l.nom, l.valeur]), ...(f.fermentation.carbonatation ? [["Carbonatation", f.fermentation.carbonatation] as Paire] : [])],
    Eau: eau,
    Notes: f.notes ? [["Notes", f.notes]] : [],
  };
}

/** Apparie les lignes par leur libellé ; deux lignes du même libellé (deux ajouts d'un houblon) s'apparient dans l'ordre. */
function apparier(a: Paire[], b: Paire[]): LigneComparee[] {
  const reste = b.map(([libelle, valeur]) => ({ libelle, valeur, pris: false }));
  const lignes = a.map(([libelle, valeur]): LigneComparee => {
    const autre = reste.find((x) => !x.pris && x.libelle === libelle);
    if (!autre) return { libelle, a: valeur, b: "", nature: "retiree" };
    autre.pris = true;
    return { libelle, a: valeur, b: autre.valeur, nature: autre.valeur === valeur ? "identique" : "changee" };
  });
  return [...lignes, ...reste.filter((x) => !x.pris).map((x): LigneComparee => ({ libelle: x.libelle, a: "", b: x.valeur, nature: "ajoutee" }))];
}

/**
 * Deux recettes, partie par partie, dans l'ordre de la fiche. Une partie vide des deux côtés n'est pas rendue.
 * Chaque recette vient avec son contexte (réglages, goût visé) ; sans le second, elle prend celui de la première.
 */
export function comparer(a: RecetteBeerJson, b: RecetteBeerJson, contexteA: Contexte = {}, contexteB: Contexte = contexteA): PartieComparee[] {
  const la = lignesDe(a, preparerFiche(a, contexteA)), lb = lignesDe(b, preparerFiche(b, contexteB));
  return PARTIES.map((titre) => ({ titre, lignes: apparier(la[titre], lb[titre]) })).filter((p) => p.lignes.length > 0);
}
