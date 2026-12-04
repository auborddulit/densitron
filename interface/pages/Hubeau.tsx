// SPDX-License-Identifier: AGPL-3.0-or-later
//
// « Eau de votre commune » (prototype, étape 7) : Densitron interroge Hub'eau, montre les prélèvements des deux
// dernières années du réseau que vous choisissez, et reprend le dernier résultat de chaque ion ou leur moyenne. Rien
// d'autre ne part que le nom de la commune, puis le code du réseau. Sans réseau, ou dans un navigateur sans relais,
// l'analyse se saisit à la main. L'historique s'affiche aussi dans Réglages › Votre eau et dans l'onglet Eau.

import { useState } from "react";
import { pendant } from "../chargement.ts";
import { Fenetre } from "../composants.tsx";
import { Attente } from "../Tourbillon.tsx";
import { chercherReseaux, courbeDe, dateCourte, dateEnFrancais, eauDuHistorique, historiqueDuReseau, nomsDesIons, suiviDe, type Reseau } from "../hubeau/hubeau.ts";
import { demanderHubeau } from "../nextcloud/transport.ts";
import { IONS, type Ions } from "../recettes/eau.ts";
import { formaterNombre } from "../recettes/fiche.ts";
import type { EauDepart, PrelevementEau } from "../recettes/reference.ts";

interface Proprietes {
  ouverte: boolean;
  disponible: boolean;
  surFermer: () => void;
  /** L'eau choisie, et les ions qu'Hub'eau n'avait pas (à compléter), en mots ; "" s'il ne manque rien. */
  surChoisir: (eau: EauDepart, manquants: string) => void;
}

export function FenetreHubeau({ ouverte, disponible, surFermer, surChoisir }: Proprietes) {
  const [commune, setCommune] = useState("");
  const [reseaux, setReseaux] = useState<Reseau[] | null>(null);
  const [choisi, setChoisi] = useState<string>("");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  /** Les prélèvements du réseau choisi, et ce qu'on en reprend. */
  const [historique, setHistorique] = useState<PrelevementEau[] | null>(null);
  const [base, setBase] = useState<"dernier" | "moyenne">("dernier");
  const fermer = () => { setReseaux(null); setErreur(null); setChoisi(""); setHistorique(null); setBase("dernier"); surFermer(); };
  const reseau = reseaux?.find((x) => `${x.codeCommune}|${x.codeReseau}` === choisi);
  const dire = (e: unknown) => setErreur(e instanceof Error ? e.message : String(e));

  const chercher = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setErreur(null); setReseaux(null);
    try {
      const r = await pendant(chercherReseaux(demanderHubeau, commune), setEnCours);
      setReseaux(r);
      setChoisi(r[0] ? `${r[0].codeCommune}|${r[0].codeReseau}` : "");
    } catch (e) { dire(e); }
  };
  const voirLesAnalyses = async () => {
    if (!reseau) return;
    setErreur(null);
    try {
      const h = await pendant(historiqueDuReseau(demanderHubeau, reseau), setEnCours);
      eauDuHistorique(h, reseau, "dernier"); // sans calcium ni analyse, l'erreur se dit tout de suite
      setHistorique(h);
    } catch (e) { dire(e); }
  };
  const utiliser = () => {
    if (!reseau || !historique) return;
    try {
      const p = eauDuHistorique(historique, reseau, base);
      setReseaux(null); setHistorique(null); setBase("dernier");
      surChoisir(p.eau, nomsDesIons(p.manquants));
    } catch (e) { dire(e); }
  };

  return (
    <Fenetre ouverte={ouverte} titre={disponible ? "Eau de votre commune" : "Hub’eau n’est pas joignable ici"} surFermer={fermer}>
      {!disponible ? (
        <>
          <p>Hub’eau se joint depuis l’appli (ou le relais local). Saisissez l’analyse de votre eau à la main : elle figure sur la facture d’eau ou sur le site de l’agence régionale de santé.</p>
          <div className="actions"><button type="button" className="bouton secondaire" onClick={fermer}>Fermer</button></div>
        </>
      ) : (
        <>
          <p className="discret">Densitron interroge Hub’eau, le service public de données sur l’eau potable, et montre les analyses des deux dernières années de votre réseau : celles du contrôle sanitaire, publiées par le ministère chargé de la Santé sous Licence Ouverte. Rien d’autre ne part que le nom de la commune.</p>
          {historique && reseau ? (
            <>
              <p><b>{reseau.nom || reseau.codeReseau}</b> · {reseau.commune} ({reseau.codeCommune})</p>
              <HistoriqueEau historique={historique} ions={eauDuHistorique(historique, reseau, base).eau.ions} base={base} surBase={setBase} />
              {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
              <div className="actions">
                <button type="button" className="bouton" onClick={utiliser}>Utiliser {base === "moyenne" ? "la moyenne" : "le dernier"}</button>
                <button type="button" className="bouton secondaire" onClick={() => { setHistorique(null); setErreur(null); }}>Retour aux réseaux</button>
              </div>
            </>
          ) : (<>
          <form className="formulaire" onSubmit={chercher}>
            <label className="champ">Commune
              <input value={commune} onChange={(e) => setCommune(e.target.value)} autoComplete="address-level2" required />
            </label>
            <div className="actions debut">
              <button type="submit" className="bouton" disabled={enCours}>Chercher</button>
              <button type="button" className="bouton secondaire" onClick={fermer}>Annuler</button>
            </div>
            {/* L'indicateur compact, le temps de la recherche, réussie ou non (ticket n° 56). */}
            {enCours && !reseaux && <Attente texte="Recherche dans Hub’eau…" />}
          </form>
          {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
          {reseaux && reseaux.length === 0 && <p className="statut attente" role="status">Aucun réseau trouvé pour « {commune.trim()} ». Vérifiez l’orthographe, ou saisissez votre eau à la main.</p>}
          {reseaux && reseaux.length > 0 && (
            <>
              <fieldset className="carte choix-liste">
                <legend className="masque">Votre réseau de distribution</legend>
                {reseaux.map((r) => {
                  const k = `${r.codeCommune}|${r.codeReseau}`;
                  return (
                    <label key={k}>
                      <input type="radio" name="reseau" checked={choisi === k} onChange={() => setChoisi(k)} />
                      <span className="grand"><span>{r.nom || r.codeReseau}</span><span className="petit">{r.commune} ({r.codeCommune}){r.quartier && r.quartier !== r.commune ? ` · ${r.quartier}` : ""} · analysé en {r.annee || "?"}</span></span>
                    </label>
                  );
                })}
              </fieldset>
              <div className="actions debut"><button type="button" className="bouton" disabled={enCours || !choisi} onClick={() => { void voirLesAnalyses(); }}>Voir les analyses</button></div>
              {enCours && <Attente texte="Lecture des analyses dans Hub’eau…" />}
            </>
          )}
          </>)}
        </>
      )}
    </Fenetre>
  );
}

const NOMS_COURTS: Record<string, string> = { ca: "Ca", mg: "Mg", na: "Na", so4: "SO₄", cl: "Cl", hco3: "HCO₃" };

/**
 * L'historique Hub'eau d'une eau (prototype) : pour chaque ion, la valeur utilisée, la courbe de ses prélèvements (le
 * pointillé est la valeur utilisée), son minimum, son maximum et sa moyenne ; puis tous les prélèvements, dépliables.
 * Avec `surBase`, on choisit d'en reprendre le dernier résultat ou la moyenne ; sans, il se lit seulement.
 */
export function HistoriqueEau({ historique, ions, base, surBase }: { historique: PrelevementEau[]; ions: Ions; base?: "dernier" | "moyenne" | undefined; surBase?: ((b: "dernier" | "moyenne") => void) | undefined }) {
  if (!historique.length) return null;
  const n = historique.length;
  const du = dateEnFrancais(historique[0]!.date), au = dateEnFrancais(historique[n - 1]!.date);
  return (
    <div className="historique-eau">
      <p className="petit">Historique Hub’eau : {n} prélèvement{n > 1 ? "s" : ""}{n > 1 ? `, du ${du} au ${au}` : `, le ${au}`}. La courbe montre chaque prélèvement ; le pointillé, la valeur utilisée.</p>
      {surBase && (
        <span className="segment large" role="group" aria-label="Analyse à reprendre">
          <button type="button" aria-pressed={base !== "moyenne"} onClick={() => surBase("dernier")}>Le dernier</button>
          <button type="button" aria-pressed={base === "moyenne"} onClick={() => surBase("moyenne")}>La moyenne des {n}</button>
        </span>
      )}
      <ul className="carte ions-historique">
        {IONS.map(([k, nom]) => {
          const s = suiviDe(historique, k);
          const c = s ? courbeDe(s.valeurs, ions[k]) : null;
          return (
            <li key={k} className="ion-historique">
              <span className="nom">{nom}</span>
              <span className="valeur">{formaterNombre(ions[k], 0)}<span className="petit"> mg/L</span></span>
              {s && c ? (
                <svg className="courbe-ion" viewBox="0 0 120 32" width="120" height="32" role="img" aria-label={`${nom} : ${s.valeurs.map((v) => formaterNombre(v, 0)).join(", ")} mg/L`}>
                  <line className="utilisee" x1="0" x2="120" y1={c.repere} y2={c.repere} />
                  <polyline points={c.points} />
                </svg>
              ) : <span className="petit">jamais analysé</span>}
              <span className="petit">{s ? <>{formaterNombre(s.min, 0) === formaterNombre(s.max, 0) ? `toujours ${formaterNombre(s.min, 0)}` : `${formaterNombre(s.min, 0)} à ${formaterNombre(s.max, 0)}`}<br />moy. {formaterNombre(s.moyenne, 0)}</> : "—"}</span>
            </li>
          );
        })}
      </ul>
      <details>
        <summary className="lien">Tous les prélèvements</summary>
        <div className="carte table-prelevements">
          <table>
            <thead><tr><th scope="col">Date</th>{IONS.map(([k]) => <th key={k} scope="col">{NOMS_COURTS[k]}</th>)}</tr></thead>
            <tbody>
              {[...historique].reverse().map((p) => (
                <tr key={p.date}><th scope="row">{dateCourte(p.date)}</th>{IONS.map(([k]) => <td key={k}>{p.ions[k] === undefined ? "—" : formaterNombre(p.ions[k]!, 0)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
