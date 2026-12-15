// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Réglages › Alertes (prototype, étape 7) : les 18 règles, par groupe ; chacune s'active ou non, et ses seuils se
// règlent. Une alerte se lit, elle n'empêche jamais d'enregistrer. Le compte des recettes concernées se refait avec
// les réglages du moment. Liste compacte (décidé le 3 décembre 2026) : une ligne par règle (nom, seuil, Oui/Non), qui
// s'ouvre au toucher sur l'explication et les seuils ; un filtre garde celles qui concernent une de vos recettes.

import { useState } from "react";
import { ChampNombre } from "../composants.tsx";
import { formaterNombre } from "../recettes/fiche.ts";
import { REGLES, regleActive, seuilsDe, type Groupe } from "../recettes/alertes.ts";
import type { ReglageRegle, ReglagesAlertes } from "../recettes/reglages.ts";

interface Proprietes {
  reglages: ReglagesAlertes;
  surRegle: (id: string, f: (r: ReglageRegle) => ReglageRegle) => void;
  /** Combien de recettes chaque règle concerne aujourd'hui, avec les réglages du moment. */
  concernees: Record<string, number>;
  surRetour: () => void;
}

export function Alertes({ reglages, surRegle, concernees, surRetour }: Proprietes) {
  const groupes = [...new Set(REGLES.map((r) => r.groupe))] as Groupe[];
  const [filtre, setFiltre] = useState(false);
  const [ouverts, setOuverts] = useState<Set<string>>(() => new Set());
  const basculer = (id: string) => setOuverts((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Le filtre garde les règles actives qui concernent au moins une recette aujourd'hui.
  const visibles = REGLES.filter((r) => !filtre || (regleActive(r, reglages) && (concernees[r.id] ?? 0) > 0));
  return (
    <section className="alertes-reglages">
      <nav className="entete-section">
        <button type="button" className="lien" onClick={surRetour}>‹ Réglages</button>
      </nav>
      <h1>Alertes</h1>
      <p className="statut info">
        Chaque recette est vérifiée à chaque modification. Une alerte se lit, elle n’empêche jamais d’enregistrer.{" "}
        <span className="badge mauvais">À corriger</span> : la recette ne se brassera pas comme prévu.{" "}
        <span className="badge attente">À vérifier</span> : un choix à confirmer. <span className="badge info">Hors style</span> : un simple signalement.
        {" "}Dans la liste des recettes, <span className="signe attente" aria-hidden="true">⚠&nbsp;1</span> compte les points à corriger ou à vérifier, et <span className="signe info" aria-hidden="true">≠</span> signale une recette hors style.
      </p>
      <button type="button" className="pastille filtre-alertes" aria-pressed={filtre} onClick={() => setFiltre(!filtre)}>Concerne une de mes recettes</button>
      {visibles.length === 0 && <p className="vide carte">Aucune règle ne concerne vos recettes aujourd’hui.</p>}
      {groupes.filter((g) => visibles.some((r) => r.groupe === g)).map((g) => (
        <section key={g}>
          <h2 className="souligne">{g}</h2>
          <ul className="carte lignes-edition regles">
            {visibles.filter((r) => r.groupe === g).map((r) => {
              const actif = regleActive(r, reglages);
              const s = seuilsDe(r, reglages);
              const n = concernees[r.id] ?? 0;
              const ouvert = ouverts.has(r.id);
              const seuil = r.seuils.map((x) => `${formaterNombre(s[x.cle] ?? x.valeur, x.decimales)}\u00a0${x.unite}`).join(" · ");
              const resume = [actif ? seuil : "désactivée", actif && n ? `${n} recette${n > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
              return (
                <li key={r.id} className={`houblon-ligne${ouvert ? " ouvert" : ""}`}>
                  <div className="tete">
                    <button type="button" className="ouvrir-ligne" aria-expanded={ouvert} aria-controls={`regle-${r.id}`} onClick={() => basculer(r.id)}>
                      <span className="grand"><span>{r.nom}</span>{resume && <span className="petit">{resume}</span>}</span>
                      <span className="chevron" aria-hidden="true">{ouvert ? "▴" : "▾"}</span>
                    </button>
                    <span className="segment" role="group" aria-label={`Activer la règle ${r.nom}`}>
                      <button type="button" aria-pressed={actif} onClick={() => surRegle(r.id, (x) => ({ ...x, actif: true }))}>Oui</button>
                      <button type="button" aria-pressed={!actif} onClick={() => surRegle(r.id, (x) => ({ ...x, actif: false }))}>Non</button>
                    </span>
                  </div>
                  {ouvert && (
                    <div id={`regle-${r.id}`} className="sous-ligne">
                      <p className="discret">{r.explication}</p>
                      {actif && r.seuils.length > 0 && (
                        <div className="grille2">
                          {r.seuils.map((x) => (
                            <ChampNombre key={x.cle} etiquette={`${x.nom} (${x.unite})`} valeur={s[x.cle] ?? x.valeur} decimales={x.decimales} min={x.min} max={x.max}
                              surValeur={(v) => surRegle(r.id, (y) => ({ ...y, seuils: { ...y.seuils, [x.cle]: v } }))} />
                          ))}
                        </div>
                      )}
                      <span className="petit">{!actif ? "Règle désactivée." : n ? `Concerne ${n} recette${n > 1 ? "s" : ""} aujourd’hui.` : "Ne concerne aucune recette aujourd’hui."}</span>
                      {actif && r.seuils.some((x) => s[x.cle] !== x.valeur) && (
                        <button type="button" className="lien" onClick={() => surRegle(r.id, ({ seuils: _s, ...y }) => y)}>Revenir aux seuils par défaut</button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </section>
  );
}
