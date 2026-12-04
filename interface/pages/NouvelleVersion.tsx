// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La fenêtre « Enregistrer la version 4 ? » : avant de créer la version suivante d'une recette figée, ce qui change
// par rapport à la version d'où elle part. Ce qu'elle affiche se prépare dans `recettes/nouvelle-version.ts`.

import { Fenetre } from "../composants.tsx";
import { preparerNouvelleVersion, type VersionComparee } from "../recettes/nouvelle-version.ts";

interface Proprietes {
  /** La version figée et celle qu'on s'apprête à enregistrer ; null : la fenêtre est fermée. */
  versions: { avant: VersionComparee; apres: VersionComparee } | null;
  /** « Revenir à l'éditeur » : la fenêtre se ferme, rien n'est perdu. */
  surRetour: () => void;
  surEnregistrer: () => void;
}

export function NouvelleVersion({ versions, surRetour, surEnregistrer }: Proprietes) {
  const f = versions ? preparerNouvelleVersion(versions.avant, versions.apres) : null;
  return (
    <Fenetre ouverte={f !== null} titre={f?.titre ?? ""} surFermer={surRetour}>
      {f && (
        <>
          {f.sousTitre && <p className="discret">{f.sousTitre}</p>}
          {f.rien && <p>{f.rien}</p>}
          {f.parties.length > 0 && (
            <div className="changements" tabIndex={0} role="group" aria-label="Ce qui change">
              {f.parties.map((p) => (
                <section key={p.titre}>
                  <h3>{p.titre}</h3>
                  <ul>
                    {p.lignes.map((l, i) => (
                      <li key={`${l.libelle}-${i}`}>
                        <span className="marque" aria-hidden="true">{l.marque === "→" ? "" : l.marque}</span>
                        <span className="masque">{l.lu} : </span>
                        <b>{l.libelle}</b>
                        <span className="valeurs">
                          {l.avant && (l.marque === "→" ? <del>{l.avant}</del> : l.avant)}
                          {l.marque === "→" && <span aria-hidden="true"> → </span>}
                          {l.marque === "→" && <span className="masque"> devient </span>}
                          {l.apres}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
          <div className="actions">
            {f.enregistrer && <button type="button" className="bouton" onClick={surEnregistrer}>{f.enregistrer}</button>}
            <button type="button" className={`bouton${f.enregistrer ? " secondaire" : ""}`} onClick={surRetour}>{f.retour}</button>
          </div>
        </>
      )}
    </Fenetre>
  );
}
