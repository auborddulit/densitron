// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le dessin de la roue des minéraux (prototype) : la géométrie vient de interface/recettes/roue.ts, les couleurs des
// jetons seulement. Le texte de remplacement dit, ion par ion, ce que le dessin montre.

import type { Roue } from "../recettes/roue.ts";

const MOTS = { ok: "dans la plage", limite: "en limite", hors: "hors plage" } as const;

export function RoueEau({ roue, verification }: { roue: Roue; verification: { ion: string; traitee: string; etat: "ok" | "limite" | "hors" }[] }) {
  const description = `Minéraux de l’eau : plages conseillées par le style, votre eau et l’eau corrigée. ${verification.map((v) => `${v.ion} ${v.traitee} mg/L, ${MOTS[v.etat]}`).join(" ; ")}.`;
  return (
    <figure className="roue">
      <svg className="radar" viewBox="0 0 300 300" role="img" aria-label={description}>
        {roue.graduations.map((g) => <circle key={g.valeur} cx="150" cy="150" r={g.r} className="grille-radar" />)}
        {roue.plages.map((p) => <path key={p.ion} d={p.d} className="plage-radar" />)}
        {/* Les graduations par-dessus les plages, pour rester lisibles. */}
        {roue.graduations.map((g) => <text key={g.valeur} x={g.x} y={g.y} className="graduation">{g.valeur}</text>)}
        {roue.axes.map((a) => <text key={a.ion} x={a.x} y={a.y} textAnchor="middle" className="axe-radar">{a.nom}</text>)}
        <polygon points={roue.monEau} className="mon-eau" />
        <polygon points={roue.corrigee} className="eau-corrigee" />
        {roue.points.map((p) => <circle key={p.ion} cx={p.x} cy={p.y} r="4.5" className={`point-${p.etat}`} />)}
      </svg>
      <figcaption className="legende-radar" aria-hidden="true">
        <span><span className="trait mon-eau-l" />Votre eau</span>
        <span><span className="trait corrigee-l" />Corrigée</span>
        <span><span className="carre" />Conseillé par le style</span>
      </figcaption>
    </figure>
  );
}
