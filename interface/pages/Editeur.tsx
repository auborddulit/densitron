// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'éditeur d'une recette : la barre (Annuler, Enregistrer, chiffres recalculés à chaque modification, badges des
// points d'attention), puis les cinq onglets, tous modifiables (Empâtage et Eau : EditeurEmpatageEau.tsx). Modèle :
// le prototype.
// Tout ce qui s'affiche vient de `recettes/editeur.ts` ; chaque saisie appelle une modification d'`edition.ts`.

import { useEffect, useMemo, useState } from "react";
import { ChampNombre, ListeAlertes } from "../composants.tsx";
import { ONGLETS, type Onglet, type QuoiAjouter } from "../navigation.ts";
import type { Declencheur, MomentAjout } from "../recettes/ajouts.ts";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import * as e from "../recettes/edition.ts";
import {
  LIBELLES_DECLENCHEUR, choixMoments, declencheurChoisi, libelleChoix, momentChoisi, preparerEditeur,
  type ChoixDeclencheur, type ChoixMoment, type Quoi,
} from "../recettes/editeur.ts";
import type { Contexte } from "../recettes/analyse.ts";
import { contexteEau, type ReglagesEau } from "../recettes/reglages-eau.ts";
import { STYLES } from "../recettes/styles.ts";
import { libelleMoment } from "../recettes/fiche.ts";
import { OngletEauEdition, OngletEmpatageEdition } from "./EditeurEmpatageEau.tsx";

interface Proprietes {
  recette: RecetteBeerJson;
  /** « Nouvelle recette », « Version 3 » ou « Modifier la recette ». */
  titre: string;
  onglet: Onglet;
  surOnglet: (o: Onglet) => void;
  surModifier: (m: e.Modification) => void;
  reglages: ReglagesEau;
  surReglages: (g: ReglagesEau) => void;
  surAjouter: (quoi: QuoiAjouter) => void;
  surAnnuler: () => void;
  surEnregistrer: () => void;
  /** Les réglages et le matériel. */
  contexte?: Contexte;
  hubeau?: boolean;
  annoncer?: (texte: string, alerte?: boolean) => void;
}

// ── Le moment d'un ajout ──────────────────────────────────────────────────────────────────────────────────────────
function ChampDeclencheur({ declencheur, optionnel, nom, surDeclencheur }: { declencheur?: Declencheur | undefined; optionnel: boolean; nom: string; surDeclencheur: (d: Declencheur | undefined) => void }) {
  const choix: ChoixDeclencheur = declencheur?.type ?? "";
  const options = (optionnel ? ["", "jour", "densite", "ph"] : ["jour", "densite", "ph"]) as ChoixDeclencheur[];
  return (
    <span className="declencheur">
      <select className="saisie" aria-label={`Quand ajouter ${nom}`} value={choix} onChange={(ev) => surDeclencheur(declencheurChoisi(ev.target.value as ChoixDeclencheur))}>
        {options.map((o) => <option key={o} value={o}>{LIBELLES_DECLENCHEUR[o]}</option>)}
      </select>
      {declencheur?.type === "jour" && <ChampNombre compact etiquette={`Jour de l’ajout de ${nom}`} valeur={declencheur.jour} decimales={0} max={60} surValeur={(v) => surDeclencheur({ type: "jour", jour: v })} />}
      {declencheur?.type === "densite" && <ChampNombre compact etiquette={`Densité de l’ajout de ${nom}, en degrés Plato`} valeur={declencheur.plato} decimales={1} max={40} unite="°P" surValeur={(v) => surDeclencheur({ type: "densite", plato: v })} />}
      {declencheur?.type === "ph" && <ChampNombre compact etiquette={`pH de l’ajout de ${nom}`} valeur={declencheur.ph} decimales={2} min={2} max={7} surValeur={(v) => surDeclencheur({ type: "ph", ph: v })} />}
    </span>
  );
}

function ChampsMoment({ moment, quoi, nom, choix, surMoment }: { moment: MomentAjout; quoi: Quoi; nom: string; choix: ChoixMoment[]; surMoment: (m: MomentAjout) => void }) {
  return (
    <div className="moment">
      {choix.length > 1 && (
        <label className="champ">Moment
          <select value={moment.etape} onChange={(ev) => surMoment(momentChoisi(ev.target.value as ChoixMoment, moment, quoi))}>
            {choix.map((c) => <option key={c} value={c}>{libelleChoix(c, quoi)}</option>)}
          </select>
        </label>
      )}
      {moment.etape === "infusion" && <ChampNombre etiquette="Infusé (min)" valeur={moment.minutes} decimales={0} min={1} max={240} surValeur={(v) => surMoment({ ...moment, minutes: v })} />}
      {moment.etape === "ebullition" && <ChampNombre etiquette="Minutes avant la fin" valeur={moment.minutesAvantFin} decimales={0} max={240} surValeur={(v) => surMoment({ ...moment, minutesAvantFin: v })} />}
      {moment.etape === "hopstand" && (
        <>
          <ChampNombre etiquette="Durée (min)" valeur={moment.minutes} decimales={0} max={240} surValeur={(v) => surMoment({ ...moment, minutes: v })} />
          <ChampNombre etiquette="Température (°C)" valeur={moment.temperature} decimales={0} min={40} max={99} surValeur={(v) => surMoment({ ...moment, temperature: v })} />
        </>
      )}
      {moment.etape === "fermentation" && (
        <>
          {quoi === "houblon" && <ChampNombre etiquette="Durée (jours)" valeur={moment.jours ?? null} decimales={0} min={1} max={60} surValeur={(v) => surMoment({ ...moment, jours: v })} />}
          <div className="champ">Quand
            <ChampDeclencheur declencheur={moment.declencheur} optionnel={quoi !== "fermentescible"} nom={nom}
              surDeclencheur={(d) => { const { declencheur: _d, ...reste } = moment; surMoment(d ? { ...reste, declencheur: d } : reste); }} />
          </div>
        </>
      )}
      {moment.etape === "premier-mout" && <p className="petit explication">Dans la chaudière dès le rinçage : il bout toute l’ébullition, amertume majorée de 10&nbsp;%.</p>}
      {moment.etape === "empatage" && quoi === "houblon" && <p className="petit explication">Dans la maische : amertume réduite à 20&nbsp;% de celle d’une ébullition entière.</p>}
    </div>
  );
}

// ── L'onglet Recette ──────────────────────────────────────────────────────────────────────────────────────────────
function OngletRecette({ recette, ed, surModifier, surAjouter }: { recette: RecetteBeerJson; ed: ReturnType<typeof preparerEditeur>; surModifier: Proprietes["surModifier"]; surAjouter: Proprietes["surAjouter"] }) {
  const g = ed.general;
  /** Les houblons dont les champs sont ouverts. */
  const [ouverts, setOuverts] = useState<Set<number>>(() => new Set());
  const basculer = (i: number) => setOuverts((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  return (
    <>
      {/* « Rien à signaler » se lit déjà dans la barre : la section ne s'affiche que s'il y a quelque chose. */}
      {ed.alertes.length > 0 && (
        <section id="points-attention" className="section">
          <h2 className="souligne">Points d’attention</h2>
          <ListeAlertes alertes={ed.alertes} />
        </section>
      )}

      <section className="carte pad">
        <h2 className="souligne">Général</h2>
        <label className="champ">Nom
          <input value={g.nom} aria-invalid={!g.nom.trim() || undefined} onChange={(ev) => surModifier(e.changerNom(ev.target.value))} />
        </label>
        <label className="champ">Style
          <select value={g.style ?? ""} onChange={(ev) => surModifier(e.changerStyle(ev.target.value || null))}>
            <option value="">Sans style</option>
            {g.style && !STYLES.some((s) => s.code === g.style) && <option value={g.style}>{recette.style?.name} ({g.style})</option>}
            {STYLES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.nom} (BJCP 2021)</option>)}
          </select>
        </label>
        <div className="grille2">
          <ChampNombre etiquette="Volume final (L)" valeur={g.volume} decimales={1} min={0.5} max={100000} surValeur={(v) => surModifier(e.changerVolume(v))} />
          <ChampNombre etiquette="Rendement (%)" valeur={g.rendement} decimales={1} min={20} max={100} surValeur={(v) => surModifier(e.changerRendement(v))} />
          <ChampNombre etiquette="Ébullition (min)" valeur={g.ebullition} decimales={0} min={0} max={300} surValeur={(v) => surModifier(e.changerEbullition(v))} />
        </div>
        <p className="petit">Matériel : {g.materiel}.</p>
      </section>

      <section className="carte pad">
        <div className="entete-section"><h2 className="souligne">Fermentescibles</h2><span className="discret">{ed.totalGrain}</span></div>
        {ed.fermentescibles.length === 0 ? <p className="vide">Aucun fermentescible.</p> : (
          <ul className="carte lignes-edition">
            {ed.fermentescibles.map((f, i) => (
              <li key={i} className="ligne-edit">
                <div className="tete">
                  <span className="grand"><span>{f.nom}</span><span className="petit">{f.detail}</span></span>
                  <ChampNombre compact etiquette={`Quantité de ${f.nom}, en ${f.unite === "kg" ? "kilogrammes" : "litres"}`} valeur={f.quantite} decimales={3} min={0.001} unite={f.unite} surValeur={(v) => surModifier(e.changerQuantiteFermentescible(i, v))} />
                  <button type="button" className="retirer" aria-label={`Retirer ${f.nom}`} onClick={() => surModifier(e.retirerFermentescible(i))}>Retirer</button>
                </div>
                {(f.choix.length > 1 || f.moment.etape !== "empatage") && (
                  // Le moment vaut pour ce fermentescible seulement : rattaché à sa ligne (liste de relecture, 3 décembre 2026).
                  <fieldset className="sous-ligne">
                    <legend className="petit">Moment de {f.nom}</legend>
                    <ChampsMoment moment={f.moment} quoi="fermentescible" nom={f.nom} choix={f.choix} surMoment={(m) => surModifier(e.changerMomentFermentescible(i, m))} />
                  </fieldset>
                )}
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="lien" onClick={() => surAjouter("fermentescible")}>+ Ajouter un fermentescible</button>
      </section>

      <section className="carte pad">
        <div className="entete-section"><h2 className="souligne">Houblons</h2><span className="discret">{ed.amertume}</span></div>
        {ed.houblons.length === 0 ? <p className="vide">Aucun houblon.</p> : (
          <ul className="carte lignes-edition">
            {ed.houblons.map((h, i) => {
              // Une ligne compacte (nom, moment, grammes) ; un appui ouvre les autres champs (décidé le 3 décembre 2026).
              const ouvert = ouverts.has(i);
              return (
                <li key={i} className={`houblon-ligne${ouvert ? " ouvert" : ""}`}>
                  <div className="tete">
                    <button type="button" className="ouvrir-ligne" aria-expanded={ouvert} aria-controls={`houblon-${i}`} onClick={() => basculer(i)}>
                      <span className="grand"><span>{h.nom}</span><span className="petit">{libelleMoment(h.moment)} · {h.ibu}</span></span>
                      <span className="chevron" aria-hidden="true">{ouvert ? "▴" : "▾"}</span>
                    </button>
                    <ChampNombre compact etiquette={`Quantité de ${h.nom}, en grammes`} valeur={h.grammes} decimales={1} min={0.1} unite="g" surValeur={(v) => surModifier(e.changerQuantiteHoublon(i, v))} />
                  </div>
                  {ouvert && (
                    <div id={`houblon-${i}`} className="sous-ligne">
                      <ChampNombre etiquette="Acides alpha (%)" valeur={h.alpha} decimales={2} min={0} max={30} surValeur={(v) => surModifier(e.changerAlphaHoublon(i, v))} />
                      <ChampsMoment moment={h.moment} quoi="houblon" nom={h.nom} choix={choixMoments("houblon")} surMoment={(m) => surModifier(e.changerMomentHoublon(i, m))} />
                      <div className="pied"><button type="button" className="retirer" aria-label={`Retirer ${h.nom}`} onClick={() => { setOuverts(new Set()); surModifier(e.retirerHoublon(i)); }}>Retirer</button></div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <button type="button" className="lien" onClick={() => surAjouter("houblon")}>+ Ajouter un houblon</button>
      </section>

      <section className="carte pad">
        <h2 className="souligne">Divers</h2>
        {ed.divers.length === 0 ? <p className="vide">Aucun divers.</p> : (
          <ul className="carte lignes-edition">
            {ed.divers.map((d) => (
              <li key={d.indice} className="houblon-edit">
                <div className="tete"><span>{d.nom}</span><span className="petit">{d.detail}</span></div>
                <div className="grille2">
                  <ChampNombre etiquette={`Quantité (${d.unite})`} valeur={d.quantite} decimales={2} min={0.01} surValeur={(v) => surModifier(e.changerQuantiteDivers(d.indice, v))} />
                </div>
                {d.moment
                  ? <ChampsMoment moment={d.moment} quoi="divers" nom={d.nom} choix={choixMoments("divers")} surMoment={(m) => surModifier(e.changerMomentDivers(d.indice, m))} />
                  : <button type="button" className="lien" onClick={() => surModifier(e.changerMomentDivers(d.indice, { etape: "ebullition", minutesAvantFin: 10 }))}>Donner un moment</button>}
                <div className="pied"><button type="button" className="retirer" aria-label={`Retirer ${d.nom}`} onClick={() => surModifier(e.retirerDivers(d.indice))}>Retirer</button></div>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="lien" onClick={() => surAjouter("divers")}>+ Ajouter un divers</button>
      </section>

      <section className="carte pad">
        <h2 className="souligne">Levure</h2>
        <div className="entete-section">
          <span className="grand">
            <span>{ed.levure?.nom ?? "Aucune levure"}</span>
            {ed.levure && <span className="petit">{ed.levure.detail}</span>}
          </span>
          <button type="button" className="lien" onClick={() => surAjouter("levure")}>{ed.levure ? "Changer" : "Choisir"}</button>
        </div>
      </section>
    </>
  );
}

// ── L'onglet Fermentation ─────────────────────────────────────────────────────────────────────────────────────────
function OngletFermentation({ ed, surModifier }: { ed: ReturnType<typeof preparerEditeur>; surModifier: Proprietes["surModifier"] }) {
  return (
    <section className="carte pad">
      <h2 className="souligne">Fermentation</h2>
      {ed.fermentation.length === 0 && <p className="vide">Aucune étape.</p>}
      {ed.fermentation.map((et, i) => (
        <div key={i} className="rangee-saisie">
          <label className="champ">Étape<input value={et.nom} onChange={(ev) => surModifier(e.changerEtapeFermentation(i, { nom: ev.target.value }))} /></label>
          <ChampNombre etiquette="°C" valeur={et.temperature} decimales={1} min={-5} max={45} surValeur={(v) => surModifier(e.changerEtapeFermentation(i, { temperature: v }))} />
          <ChampNombre etiquette="Jours" valeur={et.jours} decimales={0} min={0} max={365} surValeur={(v) => surModifier(e.changerEtapeFermentation(i, { jours: v }))} />
          <button type="button" className="retirer" aria-label={`Retirer l’étape ${et.nom}`} onClick={() => surModifier(e.retirerEtapeFermentation(i))}>Retirer</button>
        </div>
      ))}
      <button type="button" className="lien" onClick={() => surModifier(e.ajouterEtapeFermentation())}>+ Ajouter une étape</button>
      <ChampNombre etiquette="Carbonatation (vol. de CO₂)" valeur={ed.carbonatation} decimales={2} min={0} max={5} surValeur={(v) => surModifier(e.changerCarbonatation(v))} />
    </section>
  );
}

// ── L'éditeur ─────────────────────────────────────────────────────────────────────────────────────────────────────
export function Editeur({ recette, titre, onglet, surOnglet, surModifier, reglages, surReglages, surAjouter, surAnnuler, surEnregistrer, contexte = {}, hubeau = false, annoncer = () => {} }: Proprietes) {
  const ed = useMemo(() => preparerEditeur(recette, contexteEau(reglages, contexte)), [recette, reglages, contexte]);
  const [versAlertes, setVersAlertes] = useState(false);
  useEffect(() => {
    if (versAlertes && onglet === "recette") {
      document.getElementById("points-attention")?.scrollIntoView({ behavior: "smooth", block: "start" });
      setVersAlertes(false);
    }
  }, [versAlertes, onglet]);

  return (
    <article className="editeur">
      <div className="barre-edition">
        <div className="haut">
          <button type="button" className="lien" onClick={surAnnuler}>Annuler</button>
          <h1 className="titre-barre">{titre}</h1>
          <button type="button" className="bouton compact" onClick={surEnregistrer}>Enregistrer</button>
        </div>
        <div className="chiffres" aria-label="Chiffres recalculés à chaque modification">
          {ed.tuiles.map((t) => (
            <div className={`tuile${t.hors ? " hors" : ""}`} key={t.titre}><span className="petit">{t.titre}</span><b>{t.valeur}</b>{t.hors && <span className="masque"> hors du style</span>}</div>
          ))}
        </div>
        <div className="alertes-vives" aria-live="polite">
          {ed.resume.length === 0
            ? <span className="badge bon">Rien à signaler</span>
            : ed.resume.map((r) => (
              <button key={r.niveau} type="button" className={`badge ${r.niveau}`} onClick={() => { if (onglet !== "recette") surOnglet("recette"); setVersAlertes(true); }}>{r.texte}</button>
            ))}
        </div>
        <nav className="onglets" aria-label="Rubriques de la recette">
          {ONGLETS.map(([k, t]) => (
            <button key={k} type="button" aria-current={k === onglet ? "page" : undefined} onClick={() => surOnglet(k)}>{t}</button>
          ))}
        </nav>
      </div>
      {onglet === "recette" && <OngletRecette recette={recette} ed={ed} surModifier={surModifier} surAjouter={surAjouter} />}
      {onglet === "empatage" && <OngletEmpatageEdition ed={ed} surModifier={surModifier} />}
      {onglet === "eau" && <OngletEauEdition ed={ed} reglages={reglages} surModifier={surModifier} surReglages={surReglages} contexte={contexte} hubeau={hubeau} annoncer={annoncer} />}
      {onglet === "fermentation" && <OngletFermentation ed={ed} surModifier={surModifier} />}
      {onglet === "notes" && (
        <section className="carte pad">
          <h2 className="souligne">Notes</h2>
          <label className="champ"><span className="masque">Notes de la recette</span>
            <textarea rows={6} value={ed.notes} onChange={(ev) => surModifier(e.changerNotes(ev.target.value))} />
          </label>
        </section>
      )}
    </article>
  );
}
