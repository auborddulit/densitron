// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'écran « Comparer avec une autre version » (ticket n° 6) : deux versions d'une recette côte à côte. Ce qu'il
// affiche (versions proposées, tableau, filtre) se prépare dans `recettes/versions.ts`.

import { useState } from "react";
import type { VersionComparee } from "../recettes/nouvelle-version.ts";
import { FILTRE_A_L_OUVERTURE, autresChoix, preparerTableau, type VersionDeLaFamille } from "../recettes/versions.ts";

interface Proprietes {
  nom: string;
  /** Les versions de la recette, la plus récente d'abord. */
  versions: VersionDeLaFamille[];
  /** Les deux versions montrées à l'ouverture. */
  depart: { a: string; b: string };
  /** Une version, avec le contexte de ses calculs ; null si elle a disparu entre-temps. */
  versionDe: (fichier: string) => VersionComparee | null;
  surRetour: () => void;
}

export function ComparerVersions({ nom, versions, depart, versionDe, surRetour }: Proprietes) {
  const [choix, setChoix] = useState(depart);
  const [seulement, setSeulement] = useState(FILTRE_A_L_OUVERTURE);
  const a = versionDe(choix.a), b = versionDe(choix.b);
  const t = a && b ? preparerTableau(a, b, seulement) : null;
  const selecteur = (cote: "a" | "b", etiquette: string) => (
    <label className="champ">{etiquette}
      <select value={choix[cote]} onChange={(e) => setChoix({ ...choix, [cote]: e.target.value })}>
        {autresChoix(versions, cote === "a" ? choix.b : choix.a).map((v) => <option key={v.fichier} value={v.fichier}>{v.libelle}</option>)}
      </select>
    </label>
  );

  return (
    <section className="comparer-versions">
      <nav className="entete-section">
        <button type="button" className="lien" onClick={surRetour}>‹ {nom}</button>
      </nav>
      <div className="section">
        <h1>Comparer les versions</h1>
        <p className="discret">« {nom} »</p>
      </div>
      <div className="grille2">
        {selecteur("a", "Première colonne")}
        {selecteur("b", "Seconde colonne")}
      </div>
      <div className="sel carte">
        <button type="button" className="interrupteur" role="switch" aria-checked={seulement} aria-label="Seulement ce qui diffère" onClick={() => setSeulement((x) => !x)} />
        <span className="grand"><span>Seulement ce qui diffère</span>{t && <span className="petit" role="status">{t.resume}</span>}</span>
      </div>
      {!t && <p className="statut attente">Cette version n’est plus sur l’appareil : choisissez-en une autre.</p>}
      {t?.vide && <p>{t.vide}</p>}
      {t?.parties.map((p) => (
        <section key={p.titre} className="section">
          <h2 className="souligne">{p.titre}</h2>
          <table className="carte tableau-versions">
            <thead><tr><th scope="col"><span className="masque">Élément</span></th><th scope="col">{t.colonnes[0]}</th><th scope="col">{t.colonnes[1]}</th></tr></thead>
            <tbody>
              {p.lignes.map((l, i) => (
                <tr key={`${l.libelle}-${i}`} className={l.differe ? "differe" : undefined}>
                  <th scope="row">{l.libelle}{l.differe && <span className="masque"> (diffère)</span>}</th>
                  <td data-colonne={t.colonnes[0]}>{l.a}</td>
                  <td data-colonne={t.colonnes[1]}>{l.b}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </section>
  );
}
