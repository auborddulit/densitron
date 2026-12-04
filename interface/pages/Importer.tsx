// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Importer des recettes (prototype, étape 7) : un fichier BeerXML (.xml) ou BeerJSON (.json, .beerjson), exporté d'un
// autre logiciel. Chaque recette devient un fichier, en brouillon ; celle qui ne passerait pas le schéma BeerJSON est
// montrée avec sa raison, et ne s'importe pas.

import { useState } from "react";
import { toLiters } from "#adapters";
import { Fenetre } from "../composants.tsx";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import { annonceDesSignalements, lireImport, type Importee } from "../recettes/beerxml.ts";
import { formaterLitres } from "../recettes/fiche.ts";

interface Proprietes {
  ouverte: boolean;
  surFermer: () => void;
  /** `signalements` : ce que l'import a deviné ou corrigé dans ces recettes, en phrases, pour l'annonce (ticket n° 39). */
  surImporter: (recettes: RecetteBeerJson[], signalements: string) => void;
}

export function Importer({ ouverte, surFermer, surImporter }: Proprietes) {
  const [lu, setLu] = useState<{ nom: string; format: string; recettes: Importee[] } | null>(null);
  const [gardees, setGardees] = useState<Set<number>>(new Set());
  const [erreur, setErreur] = useState<string | null>(null);
  const fermer = () => { setLu(null); setErreur(null); surFermer(); };

  const choisir = async (f: File | undefined) => {
    setErreur(null); setLu(null);
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { setErreur("Ce fichier est trop gros pour un fichier de recettes."); return; }
    try {
      const texte = await f.text();
      const recettes = lireImport(texte);
      setLu({ nom: f.name, format: texte.trimStart().startsWith("<") ? "BeerXML" : "BeerJSON", recettes });
      setGardees(new Set(recettes.flatMap((x, i) => (x.erreur ? [] : [i]))));
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    }
  };
  const choisies = lu ? lu.recettes.filter((x, i) => gardees.has(i) && !x.erreur) : [];

  return (
    <Fenetre ouverte={ouverte} titre="Importer des recettes" surFermer={fermer}>
      <p>Un fichier BeerXML (.xml) ou BeerJSON (.json, .beerjson), exporté d’un autre logiciel. Chaque recette devient un fichier, en brouillon.</p>
      <label className="champ">Fichier
        <input type="file" accept=".xml,.json,.beerjson,application/xml,text/xml,application/json" onChange={(e) => { void choisir(e.target.files?.[0]); }} />
      </label>
      {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
      {lu && (
        <>
          <p className="discret">{lu.nom} · {lu.format} · {lu.recettes.length} recette{lu.recettes.length > 1 ? "s" : ""}</p>
          <fieldset className="carte choix-liste">
            <legend className="masque">Recettes à importer</legend>
            {lu.recettes.map((x, i) => (
              <label key={i}>
                <input type="checkbox" checked={gardees.has(i) && !x.erreur} disabled={!!x.erreur}
                  onChange={(e) => setGardees((g) => { const n = new Set(g); if (e.target.checked) n.add(i); else n.delete(i); return n; })} />
                <span className="grand">
                  <b>{x.recette.name || "Sans nom"}</b>
                  <span className="petit">{[x.recette.style?.name ?? "Sans style", x.recette.batch_size ? formaterLitres(toLiters(x.recette.batch_size)) : ""].filter(Boolean).join(" · ")}</span>
                  {!x.erreur && x.signalements.map((s, k) => <span key={k} className="petit">{s}.</span>)}
                  {x.erreur && <span className="petit texte-mauvais">Ne s’importe pas : {x.erreur.replace(/^Le fichier ne passerait pas le schéma BeerJSON, il n’est pas enregistré\. /, "")}</span>}
                </span>
              </label>
            ))}
          </fieldset>
        </>
      )}
      <div className="actions">
        <button type="button" className="bouton" disabled={choisies.length === 0} onClick={() => { surImporter(choisies.map((x) => x.recette), annonceDesSignalements(choisies)); setLu(null); }}>
          {choisies.length > 1 ? `Importer ${choisies.length} recettes en brouillon` : "Importer en brouillon"}
        </button>
        <button type="button" className="bouton secondaire" onClick={fermer}>Annuler</button>
      </div>
    </Fenetre>
  );
}
