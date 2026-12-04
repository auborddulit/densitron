// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les onglets Empâtage et Eau de l'éditeur. Empâtage : température du grain, rapport eau / grain, paliers (ajout,
// retrait, type, température, durée), puis les volumes et les points d'attention de l'empâtage. Eau : ce qu'il faut
// ajouter (calculé, ou réglé à la main), l'eau de départ, le goût visé (curseur malté ↔ amer), la vérification et le
// pH visé. Modèle : le prototype. Tout ce qui s'affiche vient de `recettes/editeur.ts`.

import { useState } from "react";
import { ChampNombre, ListeAlertes, type Annoncer } from "../composants.tsx";
import type { Contexte } from "../recettes/analyse.ts";
import { FenetreHubeau } from "./Hubeau.tsx";
import { RoueEau } from "./RoueEau.tsx";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import * as e from "../recettes/edition.ts";
import type { EditeurAffiche } from "../recettes/editeur.ts";
import { IONS, type Ion, type Ions, type TraitementEau } from "../recettes/eau.ts";
import { modifierTraitement, passerALaMain, rapportDeLaPosition, reprendreMonEau, revenirAuCalcul, type ReglagesEau } from "../recettes/reglages-eau.ts";
import { changerEauDepart, changerPhVise, EAUX_DE_DEPART } from "../recettes/traitement.ts";
import { formaterNombre, MESSAGE_SANS_MATERIEL, MESSAGES_SANS_EAU } from "../recettes/fiche.ts";
import { Courses, Lignes, PhAttendu, PourquoiCeProfil, Section } from "./FicheRecette.tsx";

type Modifier = (m: (r: RecetteBeerJson) => RecetteBeerJson) => void;

// ── Empâtage ──────────────────────────────────────────────────────────────────────────────────────────────────────
const TYPES: [string, string][] = [["infusion", "Infusion"], ["temperature", "Chauffe"], ["decoction", "Décoction"]];

export function OngletEmpatageEdition({ ed, surModifier }: { ed: EditeurAffiche; surModifier: Modifier }) {
  const m = ed.empatage;
  if (!m) {
    return (
      <section className="carte pad">
        <p>Cette recette n’a pas d’empâtage.</p>
        <button type="button" className="bouton secondaire" onClick={() => surModifier(e.creerEmpatage())}>Créer l’empâtage</button>
      </section>
    );
  }
  const seul = m.paliers.length <= 1;
  return (
    <>
      <p className="discret">{ed.totalGrain} de fermentescibles.</p>
      <section className="carte pad">
        <h2 className="souligne">Départ</h2>
        <div className="grille2">
          <ChampNombre etiquette="Grain (°C)" valeur={m.grain} decimales={0} min={0} max={40} surValeur={(v) => surModifier(e.changerTemperatureGrain(v))} />
          <ChampNombre etiquette="Eau / grain (L/kg)" valeur={m.rapport} decimales={2} min={1.5} max={8} surValeur={(v) => surModifier(e.changerRapportEauGrain(v))} />
        </div>
      </section>
      <section className="carte pad">
        <h2 className="souligne">Paliers</h2>
        <ul className="lignes-edition">
          {m.paliers.map((p) => (
            <li key={p.indice} className="palier-edit">
              <div className="entete-section">
                <label className="champ grand">Nom
                  <input value={p.nom} onChange={(ev) => surModifier(e.changerPalier(p.indice, { nom: ev.target.value }))} />
                </label>
                {!seul && <button type="button" className="retirer" aria-label={`Retirer le palier ${p.nom}`} onClick={() => surModifier(e.retirerPalier(p.indice))}>Retirer</button>}
              </div>
              <div className="rangee-palier">
                <label className="champ">Type
                  <select value={p.type} onChange={(ev) => surModifier(e.changerPalier(p.indice, { type: ev.target.value as e.TypePalier }))}>
                    {TYPES.filter(([k]) => k !== "decoction" || p.type === "decoction").map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                  </select>
                </label>
                <ChampNombre etiquette="°C" valeur={p.temperature} decimales={1} min={20} max={100} surValeur={(v) => surModifier(e.changerPalier(p.indice, { temperature: v }))} />
                <ChampNombre etiquette="min" valeur={p.duree} decimales={0} min={0} max={600} surValeur={(v) => surModifier(e.changerPalier(p.indice, { duree: v }))} />
              </div>
              {p.consigne && <p className="petit">{p.consigne}</p>}
            </li>
          ))}
        </ul>
        <button type="button" className="lien" onClick={() => surModifier(e.ajouterPalier())}>+ Ajouter un palier</button>
      </section>
      {ed.fiche.empatage.sansMateriel ? (
        <p className="statut info">{MESSAGE_SANS_MATERIEL}</p>
      ) : (
        <>
          <Section titre="Volumes et températures"><Lignes lignes={ed.fiche.empatage.volumes} /></Section>
          {m.alertes.length ? <ListeAlertes alertes={m.alertes} /> : ed.fiche.empatage.cuves.map((c) => <p key={c} className="statut bon" role="status">{c}</p>)}
        </>
      )}
    </>
  );
}

// ── Eau ───────────────────────────────────────────────────────────────────────────────────────────────────────────
interface ProprietesEau {
  /** La recette en cours : « Reprendre mon eau » garde son eau et ses sels, pour « Annuler ». */
  recette: RecetteBeerJson;
  ed: EditeurAffiche; reglages: ReglagesEau; surModifier: Modifier; surReglages: (g: ReglagesEau) => void;
  /** Les réglages et le matériel : votre eau, vos produits. */
  contexte: Contexte;
  /** Hub'eau joignable (dans l'appli, ou par le relais local). */
  hubeau: boolean;
  annoncer: Annoncer;
}

export function OngletEauEdition({ recette, ed, reglages, surModifier, surReglages, contexte, hubeau, annoncer }: ProprietesEau) {
  const [commune, setCommune] = useState(false);
  const w = ed.eau, f = ed.fiche.eau;
  if (!w || !f) {
    if (ed.fiche.sansEau !== MESSAGES_SANS_EAU.eau) return <p className="vide carte">{ed.fiche.sansEau ?? MESSAGES_SANS_EAU.grain}</p>;
    // Aucune eau de départ : on la choisit ici pour cette recette, ou une fois pour toutes dans Réglages.
    const zero: Ions = { ca: 0, mg: 0, na: 0, so4: 0, cl: 0, hco3: 0 };
    return (
      <section className="carte pad">
        <p>Aucune eau de départ : l’eau ne se calcule pas. Choisissez-la pour cette recette, ou une fois pour toutes dans Réglages › Votre eau.</p>
        <div className="actions debut">
          <button type="button" className="bouton compact" onClick={() => setCommune(true)}>Eau de votre commune</button>
          {EAUX_DE_DEPART.map((e) => <button key={e.nom} type="button" className="bouton compact secondaire" onClick={() => surModifier(changerEauDepart(e.nom, e.ions))}>{e.nom}</button>)}
          <button type="button" className="bouton compact secondaire" onClick={() => surModifier(changerEauDepart("Analyse saisie", zero))}>Saisir une analyse</button>
        </div>
        <FenetreHubeau ouverte={commune} disponible={hubeau} surFermer={() => setCommune(false)}
          surChoisir={(eau, manquants) => { setCommune(false); surModifier(changerEauDepart(eau.nom, eau.ions)); annoncer(manquants ? `Profil de l’eau repris de Hub’eau. À compléter à la main : ${manquants}.` : "Profil de l’eau repris de Hub’eau."); }} />
      </section>
    );
  }
  const changerTraitement = (changer: (t: TraitementEau) => TraitementEau) => surModifier(modifierTraitement(changer, contexte));
  const choisirEau = (nom: string) => {
    const e2 = [...(contexte.eauParDefaut ? [contexte.eauParDefaut] : []), ...EAUX_DE_DEPART].find((x) => x.nom === nom);
    if (e2) surModifier(changerEauDepart(e2.nom, e2.ions));
  };
  const corrigerIon = (k: Ion, v: number) => {
    const nom = w.depart.choix === "saisie" ? w.depart.nom : `${w.depart.nom}, corrigée`;
    surModifier(changerEauDepart(nom, { ...w.depart.ions, [k]: v }));
  };
  /** « Reprendre mon eau » (ticket n° 85) : sans confirmation, l'annonce porte « Annuler ». */
  const reprendre = () => {
    if (!contexte.eauParDefaut) return;
    const r = reprendreMonEau(recette, reglages, contexte.eauParDefaut, contexte);
    surModifier(r.modifier);
    surReglages(r.reglages);
    annoncer(r.annonce, false, { libelle: "Annuler", faire: () => { surModifier(r.annuler); surReglages(r.reglagesAvant); annoncer(r.remis); } });
  };
  const viserRapport = (rapport: number | null) => {
    surReglages({ ...reglages, rapport });
    // À la main, déplacer le curseur repropose les sels (comme le prototype) ; le réglage reste à la main.
    if (!w.auto) surModifier(passerALaMain({ auto: true, rapport }, contexte));
  };

  return (
    <>
      <p className="discret">Densitron calcule ce qu’il faut ajouter à votre eau pour qu’elle convienne au style. Les sels et l’acide s’écrivent dans la recette.</p>
      <section className="carte pad reponse" aria-labelledby="titre-ajouter">
        <h2 id="titre-ajouter" className="souligne">À ajouter</h2>
        {w.auto ? (
          <>
            <div className="grille-courses">
              {f.aAjouter.map((a) => (
                <div key={a.titre} className="courses">
                  <h3>{a.titre}</h3>
                  {a.lignes.length ? <ul>{a.lignes.map((l) => <li key={l.nom}><span className="quantite">{l.valeur}</span><span>{l.nom}</span></li>)}</ul> : <p className="petit">Rien à ajouter.</p>}
                </div>
              ))}
            </div>
            {w.recalcul && (
              <div>
                <p className="statut info">{w.recalcul.texte}</p>
                <Courses groupes={w.recalcul.avant} />
              </div>
            )}
            <button type="button" className="lien" onClick={() => { surModifier(passerALaMain(reglages, contexte)); surReglages({ ...reglages, auto: false }); }}>Ajuster à la main</button>
          </>
        ) : (
          <>
            <p className="statut info">Réglé à la main : ces quantités s’écriront telles quelles dans la recette.</p>
            <button type="button" className="lien" onClick={() => { surModifier(revenirAuCalcul()); surReglages({ ...reglages, auto: true }); }}>Revenir au calcul automatique</button>
            {w.manuel.map((eauX) => (
              <div key={eauX.ou} className="carte reglage-sels">
                <h3>{eauX.titre}</h3>
                <ul className="lignes-edition">
                  {eauX.sels.map((s) => (
                    <li key={s.sel} className="sel-edit">
                      <span className="grand"><span>{s.nom}</span><span className="petit">{s.formule}</span></span>
                      <span className="pas-a-pas">
                        <button type="button" className="pas" aria-label={`Moins de ${s.nom.toLowerCase()}`} onClick={() => changerTraitement((t) => ({ ...t, [eauX.ou]: { ...t[eauX.ou], [s.sel]: Math.max(0, Math.round((s.grammes - s.pas) * 10) / 10) } }))}>−</button>
                        <ChampNombre compact etiquette={`${s.nom}, en grammes, ${eauX.ou === "empatage" ? "eau d’empâtage" : "eau de rinçage"}`} valeur={s.grammes} decimales={1} min={0} max={100000} unite="g" surValeur={(v) => changerTraitement((t) => ({ ...t, [eauX.ou]: { ...t[eauX.ou], [s.sel]: v } }))} />
                        <button type="button" className="pas" aria-label={`Plus de ${s.nom.toLowerCase()}`} onClick={() => changerTraitement((t) => ({ ...t, [eauX.ou]: { ...t[eauX.ou], [s.sel]: Math.round((s.grammes + s.pas) * 10) / 10 } }))}>+</button>
                      </span>
                    </li>
                  ))}
                  <li className="sel-edit">
                    <span className="grand"><span>{w.acide}</span></span>
                    <ChampNombre compact etiquette={`${w.acide}, en millilitres, ${eauX.ou === "empatage" ? "eau d’empâtage" : "eau de rinçage"}`} valeur={eauX.acide} decimales={1} min={0} max={100000} unite="mL"
                      surValeur={(v) => changerTraitement((t) => (eauX.ou === "empatage" ? { ...t, acideEmpatage: v } : { ...t, acideRincage: v }))} />
                  </li>
                </ul>
              </div>
            ))}
          </>
        )}
        <PhAttendu w={f} />
        {f.aucunProduit && <p className="discret">{f.aucunProduit}</p>}
      </section>
      {f.remarques.map((r) => <p key={r} className="statut attente">{r}</p>)}
      {f.autreEau && contexte.eauParDefaut && (
        <div className="statut info">
          <p>{f.autreEau}</p>
          <div className="actions debut"><button type="button" className="bouton compact" onClick={reprendre}>Reprendre mon eau</button></div>
        </div>
      )}

      <ol className="etapes">
        <li>
          <section className="carte pad">
            <h2>Votre eau</h2>
            <p><b>{w.depart.nom}</b> : eau {f.depart.durete}.</p>
            <label className="champ">Eau de départ
              <select value={w.depart.choix} onChange={(ev) => choisirEau(ev.target.value)}>
                {w.depart.choixPossibles.map((n) => <option key={n} value={n}>{n}</option>)}
                {w.depart.choix === "saisie" && <option value="saisie">{w.depart.nom}</option>}
              </select>
            </label>
            {w.depart.choix === "saisie" && (
              <label className="champ">Nom de cette eau
                <input value={w.depart.nom} onChange={(ev) => surModifier(changerEauDepart(ev.target.value || "Analyse saisie", w.depart.ions))} />
              </label>
            )}
            <p className="petit">Analyse utilisée, en mg/L ; la corriger crée une analyse saisie. Votre eau habituelle se règle dans Réglages.</p>
            <button type="button" className="bouton compact secondaire" onClick={() => setCommune(true)}>Eau de votre commune</button>
            <FenetreHubeau ouverte={commune} disponible={hubeau} surFermer={() => setCommune(false)}
              surChoisir={(eau, manquants) => { setCommune(false); surModifier(changerEauDepart(eau.nom, eau.ions)); annoncer(manquants ? `Profil de l’eau repris de Hub’eau. À compléter à la main : ${manquants}.` : "Profil de l’eau repris de Hub’eau."); }} />
            <div className="grille3">
              {IONS.map(([k, nom]) => (
                <ChampNombre key={k} etiquette={nom} valeur={w.depart.ions[k]} decimales={1} min={0} max={2000} surValeur={(v) => corrigerIon(k, v)} />
              ))}
            </div>
          </section>
        </li>
        <li>
          <section className="carte pad">
            <h2>Ce que demande le style</h2>
            <PourquoiCeProfil w={f} />
            <Lignes lignes={[...f.style.plages, { nom: "Acidifier", detail: "", valeur: f.style.acidifier }]} />
            <p className="petit">{f.style.source}</p>
            <div className="equilibre">
              <span className="petit">Plus malté</span>
              <input type="range" min="0" max="100" step="1" value={Math.round(w.rapport.position)} aria-label="Goût visé, de malté à amer" aria-valuetext={`${w.rapport.libelle}, rapport ${formaterNombre(w.rapport.vise, 1)}`}
                onChange={(ev) => viserRapport(rapportDeLaPosition(Number(ev.target.value)))} />
              <span className="petit">Plus amer</span>
            </div>
            <p className="centre"><b>{w.rapport.libelle}</b> · sulfates / chlorures <b>{formaterNombre(w.rapport.vise, 1)}</b></p>
            <p className="centre petit">{w.rapport.suitLeStyle ? "C’est la recommandation du style." : `Le style recommande ${formaterNombre(w.rapport.recommande, 1)}.`}</p>
            {!w.rapport.suitLeStyle && <button type="button" className="lien centre-bloc" onClick={() => viserRapport(null)}>Revenir à la recommandation</button>}
          </section>
        </li>
        <li>
          <section className="carte pad">
            <h2>Vérifier l’eau obtenue</h2>
            <p className="petit">Eau d’empâtage après traitement, comparée aux plages du style. Les bicarbonates ne se visent pas : l’acide les ajuste pour tenir le pH.</p>
            {f.bilan && <p>{f.bilan}</p>}
            <RoueEau roue={f.roue} verification={f.verification} />
            <table className="eau">
              <thead><tr><th scope="col">mg/L</th><th scope="col">Votre eau</th><th scope="col">Traitée</th><th scope="col">Style</th></tr></thead>
              <tbody>
                {f.verification.map((v) => (
                  <tr key={v.ion}>
                    <th scope="row"><span aria-hidden="true" title={v.ion}>{v.symbole}</span><span className="masque">{v.ion}</span></th>
                    <td>{v.depart}</td>
                    <td className={v.etat}><b>{v.traitee}</b> <span className="petit">{v.etat === "ok" ? "✓" : v.etat === "limite" ? "limite" : "hors plage"}</span></td>
                    <td className="petit">{v.plage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details>
              <summary className="lien">Comment le pH est estimé</summary>
              <Lignes lignes={[
                { nom: "pH des malts, à l’eau distillée", detail: "", valeur: w.estimation.phDistille },
                { nom: "Alcalinité résiduelle, après les sels", detail: "en CaCO₃", valeur: w.estimation.alcaliniteResiduelle },
                { nom: "pH sans acide", detail: "", valeur: w.estimation.phSansAcide },
              ]} />
              <ChampNombre etiquette="pH visé" valeur={w.phVise} decimales={2} min={4.8} max={6} surValeur={(v) => surModifier(changerPhVise(v))} />
              <p className="petit">Modèle simplifié de Troester. Mesurez le pH au brassage : c’est la mesure qui fait foi.</p>
            </details>
          </section>
        </li>
      </ol>
    </>
  );
}
