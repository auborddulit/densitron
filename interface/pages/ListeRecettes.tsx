// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La liste des recettes, en cartes : recherche par nom, style ou ingrédient, filtre par statut (« Afficher »), tri
// par « Récentes » (à l'ouverture), par nom ou par style. Chaque carte porte son statut, sa version et ses points d'attention.

import { useMemo, useState } from "react";
import { Fenetre } from "../composants.tsx";
import type { Contexte } from "../recettes/analyse.ts";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import { Logo } from "../Tourbillon.tsx";
import { Importer } from "./Importer.tsx";
import { filtrerEtTrier, preparerCarte } from "../recettes/fiche.ts";
import type { FichierRecette } from "../recettes/fichiers.ts";
import { badgesCarte, filtrerParStatut, FILTRES, marqueVersion, signeDuBadge, TRIS, type Badge, type Filtre, type Tri } from "../recettes/liste.ts";

interface Proprietes {
  recettes: FichierRecette[];
  surOuvrir: (fichier: string) => void;
  active?: string | undefined;
  /** La liste à côté d'une fiche, sur grand écran : sans le grand titre. */
  compacte?: boolean;
  /** Créer une recette : vide (null), ou copie de celle de ce fichier. */
  surNouvelle?: (depuis: string | null) => void;
  /** La ligne d'état de la synchronisation, en haut de la liste ; l'appuyer ouvre l'écran du Nextcloud ou du conflit. */
  synchro?: { texte: string; niveau: string; surAppui: () => void; /** Elle tourne : l'indicateur compact (ticket n° 56). */ enCours?: boolean };
  /** Les badges de la synchronisation, par fichier : « À envoyer », « Deux versions ». */
  marques?: Record<string, Badge[]>;
  /** La date de modification de chaque recette, par fichier, en millisecondes : le tri « Récentes ». */
  dates?: Record<string, number | null>;
  /** Les réglages et le matériel : chiffres, unités et alertes des cartes. */
  contexte?: Contexte;
  surImporter?: (recettes: RecetteBeerJson[], signalements: string) => void;
  surReglages?: () => void;
}

/** L'icône des réglages : une roue dentée, dessinée en couleur du texte. */
export const IconeReglages = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

export function ListeRecettes({ recettes, surOuvrir, active, compacte = false, surNouvelle, synchro, marques = {}, dates = {}, contexte, surImporter, surReglages }: Proprietes) {
  const [importer, setImporter] = useState(false);
  const [nouvelle, setNouvelle] = useState(false);
  const [depuis, setDepuis] = useState("");
  const [recherche, setRecherche] = useState("");
  const [tri, setTri] = useState<Tri>(TRIS[0][0]);
  const [filtre, setFiltre] = useState<Filtre>("actives");
  const cartes = useMemo(() => new Map(recettes.map((r) => [r.fichier, { ...preparerCarte(r.recette, contexte), badges: badgesCarte(r, contexte), version: marqueVersion(r.fichier) }])), [recettes, contexte]);
  const visibles = filtrerEtTrier(filtrerParStatut(recettes, filtre), recherche, tri, (r) => dates[r.fichier] ?? null);

  return (
    <section className="liste">
      <header className="entete-section">
        {compacte ? <h2 className="titre-liste">Recettes</h2> : <h1>Recettes</h1>}
        <span className="actions-entete">
          {surReglages && <button type="button" className="icone" aria-label="Réglages" onClick={surReglages}><IconeReglages /></button>}
          {surNouvelle && <button type="button" className="bouton compact" onClick={() => { setDepuis(""); setNouvelle(true); }}>+ Nouvelle recette</button>}
        </span>
      </header>
      {synchro && (
        <>
          <button type="button" className="etat-synchro" onClick={synchro.surAppui}>
            {synchro.enCours ? <Logo endroit="indicateur" /> : <i className={synchro.niveau} aria-hidden="true" />}
            <span>{synchro.texte}</span>
          </button>
          {/* L'attente s'annonce aussi aux lecteurs d'écran ; la région reste en place pour être entendue. */}
          <p className="masque" role="status">{synchro.enCours ? "Synchronisation en cours" : ""}</p>
        </>
      )}
      <label>
        <span className="masque">Rechercher une recette</span>
        <input className="saisie" type="search" placeholder="Rechercher par nom, style ou ingrédient" value={recherche} onChange={(e) => setRecherche(e.target.value)} />
      </label>
      <label className="champ en-ligne">
        <span>Afficher</span>
        <select className="saisie" value={filtre} onChange={(e) => setFiltre(e.target.value as Filtre)}>
          {FILTRES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
      </label>
      <div className="pastilles" role="group" aria-label="Trier">
        {TRIS.map(([t, texte]) => (
          <button key={t} type="button" className="pastille" aria-pressed={tri === t} onClick={() => setTri(t)}>
            {texte}
          </button>
        ))}
        {surImporter && <button type="button" className="pastille a-droite" onClick={() => setImporter(true)}>Importer</button>}
      </div>
      {visibles.length === 0 ? (
        <p className="vide carte">{recherche.trim() ? `Aucune recette ne correspond à « ${recherche} ».` : "Aucune recette dans ce classement."}</p>
      ) : (
        <ul className="recettes">
          {visibles.map(({ fichier }) => {
            const c = cartes.get(fichier)!;
            return (
              <li key={fichier}>
                <button type="button" className={`carte recette${fichier === active ? " active" : ""}`} aria-current={fichier === active ? "page" : undefined} onClick={() => surOuvrir(fichier)}>
                  <span className="infos">
                    <span className="nom">{c.nom}{c.version && <span className="discret"> {c.version}</span>}</span>
                    <span className="petit">{c.style}</span>
                    <span className="chiffres">
                      {c.chiffres} · <span className="rond-biere" style={{ background: c.teinte }} aria-hidden="true" /> {c.ebc}
                    </span>
                  </span>
                  <span className="marques">
                    {[c.badges[0]!, ...(marques[fichier] ?? [])].map((b) => <span key={b.texte} className={`badge ${b.niveau}`}>{b.texte}</span>)}
                    {c.badges.length > 1 && (
                      <span className="signes">
                        {c.badges.slice(1).map(signeDuBadge).map((s) => (
                          <span key={s.texte} className={`signe ${s.niveau}`} title={s.texte}>
                            <span aria-hidden="true">{s.symbole}{s.nombre && `\u00a0${s.nombre}`}</span><span className="masque">{s.texte}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {surImporter && <Importer ouverte={importer} surFermer={() => setImporter(false)} surImporter={(r, signalements) => { setImporter(false); surImporter(r, signalements); }} />}
      {surNouvelle && (
        <Fenetre ouverte={nouvelle} titre="Nouvelle recette" surFermer={() => setNouvelle(false)}>
          <label className="champ">Partir de
            <select value={depuis} onChange={(e) => setDepuis(e.target.value)}>
              <option value="">Une recette vide</option>
              {[...recettes].sort((a, b) => a.recette.name.localeCompare(b.recette.name, "fr")).map((r) => (
                <option key={r.fichier} value={r.fichier}>Une copie de « {r.recette.name} »</option>
              ))}
            </select>
          </label>
          <div className="actions">
            <button type="button" className="bouton" onClick={() => { setNouvelle(false); surNouvelle(depuis || null); }}>Créer</button>
            <button type="button" className="bouton secondaire" onClick={() => setNouvelle(false)}>Annuler</button>
          </div>
        </Fenetre>
      )}
    </section>
  );
}
