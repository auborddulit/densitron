// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Choisir un dossier du Nextcloud en y naviguant (retours de test du 3 décembre 2026) : à la connexion, et pour changer
// de dossier. On ouvre un dossier, on remonte, on en crée un. Le dossier dit s'il contient déjà des fichiers Densitron ;
// ses dossiers internes (recettes, materiel) ne s'affichent pas. L'action (choisir, déplacer ici, utiliser) vient de
// l'écran qui s'en sert.

import { useEffect, useState, type ReactNode } from "react";
import { pendant } from "../chargement.ts";
import { ENTREES_DENSITRON, parentDe, type ContenuDossier } from "../nextcloud/dossiers.ts";
import { Attente } from "../Tourbillon.tsx";

export interface ProprietesChoixDossier {
  /** Le dossier ouvert au départ ; s'il n'existe pas, la racine. */
  depart: string;
  lister: (dossier: string) => Promise<ContenuDossier>;
  /** Crée `nom` dans `parent` ; rend le chemin du nouveau dossier. */
  creer: (parent: string, nom: string) => Promise<string>;
  /** Les actions, pour le dossier ouvert et ce qu'il contient. */
  children: (dossier: string, contenu: ContenuDossier) => ReactNode;
}

const NOMS: Record<string, string> = { recettes: "recettes", materiel: "matériel", "reglages-densitron.json": "réglages" };
export const nomDuDossier = (d: string) => (d ? d : "la racine du Nextcloud");

export function ChoixDossier({ depart, lister, creer, children }: ProprietesChoixDossier) {
  const [courant, setCourant] = useState(depart);
  const [contenu, setContenu] = useState<ContenuDossier | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [nouveau, setNouveau] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  /** La liste du dossier ouvert se lit : l'indicateur compact paraît (ticket n° 56). */
  const [lecture, setLecture] = useState(false);
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  useEffect(() => {
    let fini = false;
    setContenu(null); setErreur(null);
    pendant(lister(courant), (v) => { if (!fini) setLecture(v); }).then((c) => { if (!fini) setContenu(c); }).catch((e: unknown) => {
      if (fini) return;
      // Le dossier proposé n'existe pas encore : on part de la racine.
      if (courant === depart && courant !== "" && /n’existe pas/.test(message(e))) setCourant("");
      else setErreur(message(e));
    });
    return () => { fini = true; setLecture(false); };
  }, [courant]);

  const morceaux = courant ? courant.split("/") : [];
  const creerIci = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (nouveau === null) return;
    setEnCours(true); setErreur(null);
    try {
      const chemin = await creer(courant, nouveau);
      setNouveau(null);
      setCourant(chemin);
    } catch (e) { setErreur(message(e)); } finally { setEnCours(false); }
  };

  return (
    <div className="choix-dossier">
      <nav className="fil" aria-label="Dossier ouvert">
        <button type="button" className="lien" onClick={() => setCourant("")} aria-current={courant === "" ? "location" : undefined}>Nextcloud</button>
        {morceaux.map((m, i) => (
          <span key={i}><span aria-hidden="true"> › </span><button type="button" className="lien" onClick={() => setCourant(morceaux.slice(0, i + 1).join("/"))} aria-current={i === morceaux.length - 1 ? "location" : undefined}>{m}</button></span>
        ))}
      </nav>
      {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
      {lecture && <Attente texte="Lecture du dossier…" />}
      {contenu && (
        <>
          <ul className="lignes carte dossiers">
            {courant !== "" && <li><button type="button" className="ligne-bouton" onClick={() => setCourant(parentDe(courant))}><span className="grand">‹ Remonter</span></button></li>}
            {contenu.sousDossiers.filter((d) => !(contenu.densitron.includes(d) && (ENTREES_DENSITRON as readonly string[]).includes(d))).map((d) => (
              <li key={d}><button type="button" className="ligne-bouton" onClick={() => setCourant(courant ? `${courant}/${d}` : d)}><span className="grand">{d}</span><span aria-hidden="true">›</span></button></li>
            ))}
            {contenu.sousDossiers.length === 0 && courant === "" && <li><span className="grand discret">Aucun dossier.</span></li>}
          </ul>
          {contenu.densitron.length > 0 && (
            <p className="statut info" role="status">Ce dossier contient déjà des fichiers Densitron : {contenu.densitron.map((n) => NOMS[n] ?? n).join(", ")}.</p>
          )}
          {nouveau === null ? (
            <button type="button" className="lien" onClick={() => setNouveau("")}>+ Nouveau dossier ici</button>
          ) : (
            <form className="formulaire" onSubmit={creerIci}>
              <label className="champ">Nom du nouveau dossier
                <input autoCapitalize="sentences" value={nouveau} onChange={(e) => setNouveau(e.target.value)} required autoFocus />
              </label>
              <div className="actions debut">
                <button type="submit" className="bouton compact" disabled={enCours}>Créer et ouvrir</button>
                <button type="button" className="bouton compact secondaire" onClick={() => setNouveau(null)}>Annuler</button>
              </div>
            </form>
          )}
          {children(courant, contenu)}
        </>
      )}
    </div>
  );
}
