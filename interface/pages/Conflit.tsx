// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'écran « Deux versions » (prototype) : une recette a changé sur le Nextcloud pendant qu'on la modifiait ailleurs.
// Rien n'a été écrasé : la version de l'autre appareil attend à côté, en copie de conflit. On choisit celle à garder ;
// l'autre part dans la corbeille de Nextcloud, d'où elle se récupère. Deux tuiles disent la date de chaque version
// (`datesDuConflit`, interface/nextcloud/affichage.ts), pour aider à choisir.

import { useMemo } from "react";
import type { DatesDuConflit } from "../nextcloud/affichage.ts";
import type { Conflit as ConflitSynchro } from "../nextcloud/synchro.ts";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import { differences } from "../recettes/comparaison.ts";
import type { ChoixConflit } from "../nextcloud/synchro.ts";

interface Proprietes {
  recette: RecetteBeerJson;
  conflit: ConflitSynchro;
  /** La date de chaque version, déjà écrite. */
  dates: DatesDuConflit;
  enLigne: boolean;
  enCours: boolean;
  surRetour: () => void;
  surChoisir: (choix: ChoixConflit) => void;
}

/** « du téléphone », « de l’ordinateur ». */
const deLAppareil = (a: string) => (/^[aeiouéèh]/i.test(a) ? `de l’${a}` : `du ${a}`);
const majuscule = (a: string) => a.charAt(0).toLocaleUpperCase("fr-FR") + a.slice(1);
const date = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

export function Conflit({ recette, conflit, dates, enLigne, enCours, surRetour, surChoisir }: Proprietes) {
  const ecarts = useMemo(() => differences(recette, conflit.recette), [recette, conflit.recette]);
  const autre = `${conflit.appareil}, ${date(conflit.date)}`;
  return (
    <section className="conflit">
      <nav className="entete-section seul-telephone">
        <button type="button" className="lien" onClick={surRetour}>‹ Recettes</button>
      </nav>
      <div className="section">
        <span className="badge mauvais centre-debut">Deux versions</span>
        <h1>« {recette.name} » a changé ailleurs pendant qu’on la modifiait</h1>
        <p className="discret">Rien n’a été écrasé. Choisissez la version à garder ; l’autre part dans la corbeille de Nextcloud, d’où elle se récupère.</p>
      </div>
      <div className="grille2">
        <div className="tuile"><span className="petit">Nextcloud</span><span>{dates.nextcloud}</span></div>
        <div className="tuile"><span className="petit">{majuscule(conflit.appareil)}</span><span>{dates.appareil}</span></div>
      </div>
      <section className="section">
        <h2 className="souligne">Ce qui diffère</h2>
        <table className="eau carte comparaison">
          <thead><tr><th scope="col"><span className="masque">Élément</span></th><th scope="col">Nextcloud</th><th scope="col">{autre}</th></tr></thead>
          <tbody>
            {ecarts.map(([nom, a, b]) => (
              <tr key={nom}><th scope="row">{nom}</th><td>{a}</td><td>{b}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
      {!enLigne && <p className="statut attente">Le choix demande le Nextcloud : reconnectez-vous, puis revenez ici.</p>}
      <div className="actions debut">
        <button type="button" className="bouton" disabled={!enLigne || enCours} onClick={() => surChoisir("nextcloud")}>Garder celle du Nextcloud</button>
        <button type="button" className="bouton secondaire" disabled={!enLigne || enCours} onClick={() => surChoisir("copie")}>Garder celle {deLAppareil(conflit.appareil)}</button>
        <button type="button" className="bouton secondaire" disabled={!enLigne || enCours} onClick={() => surChoisir("les-deux")}>Garder les deux, en deux recettes</button>
      </div>
    </section>
  );
}
