// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce qui diffère entre deux versions d'une recette, pour choisir laquelle garder après un conflit (prototype, écran
// « Deux versions ») : le nom, le style, le volume, les chiffres et les ingrédients, ligne par ligne.

import type { RecetteBeerJson } from "./beerjson.ts";
import { formaterGrammes, formaterMasse, preparerCarte } from "./fiche.ts";
import { toGrams, toKilograms, isMass } from "#adapters";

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
