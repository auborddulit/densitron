// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les autres actions d'une recette (prototype, bouton « ⋯ » de la fiche, étape 7) : dupliquer, mettre à l'échelle d'un
// autre volume, comparer avec une autre version (ticket n° 6, seulement s'il y en a une), partager (Markdown et
// BeerJSON), exporter en BeerXML, supprimer. Une recette en production ne se
// supprime pas : il faut d'abord l'archiver (décidé le 3 décembre 2026). Supprimer ne touche qu'une version.

import { useMemo, useState } from "react";
import { toLiters } from "#adapters";
import { ChampNombre, Fenetre } from "../composants.tsx";
import { analyserRecette, type Contexte } from "../recettes/analyse.ts";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import { beerxmlDe, nomBeerXml } from "../recettes/beerxml.ts";
import { formaterLitres } from "../recettes/fiche.ts";
import type { Statut } from "../recettes/fichiers.ts";
import { beerjsonDePartage, markdownDePartage } from "../recettes/partage.ts";
import { LICENCES, type Licence } from "../recettes/reglages.ts";
import { telecharger } from "../telecharger.ts";

interface Proprietes {
  recette: RecetteBeerJson;
  fichier: string;
  statut: Statut;
  contexte: Contexte;
  licence: Licence;
  surDupliquer: () => void;
  surEchelle: (volume: number) => void;
  surSupprimer: () => void;
  /** « Comparer avec une autre version » ; absent pour une recette qui n'a qu'une version. */
  surComparer?: (() => void) | undefined;
  annoncer: (texte: string, alerte?: boolean) => void;
}

type Fenetre = "menu" | "echelle" | "partage" | "suppression" | null;

export function ActionsRecette(p: Proprietes) {
  const [ouverte, setOuverte] = useState<Fenetre>(null);
  const [volume, setVolume] = useState(() => toLiters(p.recette.batch_size));
  const [licence, setLicence] = useState<Licence>(p.licence);
  const [notes, setNotes] = useState(false);
  const fermer = () => setOuverte(null);
  const base = p.fichier.replace(/\.beerjson$/, "");
  const md = useMemo(() => (ouverte === "partage" ? markdownDePartage(p.recette, p.contexte, { licence, notes }) : ""), [ouverte, p.recette, p.contexte, licence, notes]);
  // Sans eau de départ (ni dans la recette, ni dans vos réglages), la fiche n'a pas de profil visé à donner.
  const avecEau = useMemo(() => ouverte === "partage" && analyserRecette(p.recette, p.contexte).eau !== null, [ouverte, p.recette, p.contexte]);
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(md);
      p.annoncer("Markdown copié.");
    } catch {
      p.annoncer("Copie refusée : sélectionnez le texte de l’aperçu.", true);
    }
  };
  const telechargerFichier = (nom: string, texte: string, type: string) => {
    void telecharger(nom, texte, type).then((r) => p.annoncer(r.texte, r.alerte));
  };
  const enProduction = p.statut === "production";

  return (
    <>
      <button type="button" className="icone" aria-label={`Autres actions : dupliquer, mettre à l’échelle${p.surComparer ? ", comparer avec une autre version" : ""}, partager, exporter, supprimer`} onClick={() => setOuverte("menu")}>⋯</button>
      <Fenetre ouverte={ouverte === "menu"} titre={p.recette.name} surFermer={fermer}>
        <div className="actions colonne">
          <button type="button" className="bouton secondaire" onClick={() => { fermer(); p.surDupliquer(); }}>Dupliquer</button>
          <button type="button" className="bouton secondaire" onClick={() => setOuverte("echelle")}>Mettre à l’échelle d’un autre volume</button>
          {p.surComparer && <button type="button" className="bouton secondaire" onClick={() => { fermer(); p.surComparer?.(); }}>Comparer avec une autre version</button>}
          <button type="button" className="bouton secondaire" onClick={() => { setLicence(p.licence); setNotes(false); setOuverte("partage"); }}>Partager la recette</button>
          <button type="button" className="bouton secondaire" onClick={() => { fermer(); telechargerFichier(nomBeerXml(p.fichier), beerxmlDe(p.recette), "application/xml"); }}>Exporter en BeerXML</button>
          <button type="button" className="bouton danger" onClick={() => setOuverte("suppression")}>Supprimer</button>
          <button type="button" className="lien centre-bloc" onClick={fermer}>Fermer</button>
        </div>
      </Fenetre>
      <Fenetre ouverte={ouverte === "echelle"} titre="Mettre à l’échelle" surFermer={fermer}>
        <p className="discret">Crée une copie de « {p.recette.name} » pour un autre volume, au même rendement : les grains, les houblons, la levure et les sels suivent le volume ; les chiffres restent les mêmes. La copie s’ouvre dans l’éditeur.</p>
        <ChampNombre etiquette="Volume en fermenteur (L)" valeur={volume} decimales={1} min={1} max={100000} surValeur={setVolume} />
        <div className="actions">
          <button type="button" className="bouton" onClick={() => { fermer(); p.surEchelle(volume); }}>Créer la copie à {formaterLitres(volume)}</button>
          <button type="button" className="bouton secondaire" onClick={fermer}>Annuler</button>
        </div>
      </Fenetre>
      <Fenetre ouverte={ouverte === "partage"} titre={`Partager « ${p.recette.name} »`} surFermer={fermer}>
        <p className="discret">Deux fichiers : le Markdown décrit la bière, pour la refaire ailleurs (Gitea, GitHub, un forum) ; le BeerJSON s’importe dans un autre logiciel, avec vos quantités. Ni votre matériel ni votre commune n’y figurent, et le BeerJSON ne contient pas d’eau{avecEau ? " : le Markdown donne le profil visé, après traitement." : "."}</p>
        <label className="champ">Licence
          <select value={licence} onChange={(e) => setLicence(e.target.value as Licence)}>
            {Object.entries(LICENCES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </label>
        <div className="sel">
          <button type="button" className="interrupteur" role="switch" aria-checked={notes} aria-label="Joindre les notes" onClick={() => setNotes((x) => !x)} />
          <span className="grand"><span>Joindre les notes</span><span className="petit">{p.recette.notes ? "Elles restent privées si ce n’est pas coché." : "Cette recette n’a pas de notes."}</span></span>
        </div>
        <pre className="apercu-md" tabIndex={0} aria-label="Aperçu du Markdown">{md}</pre>
        <div className="actions colonne">
          <button type="button" className="bouton" onClick={() => { void copier(); }}>Copier le Markdown</button>
          <button type="button" className="bouton secondaire" onClick={() => telechargerFichier(`${base}.md`, md, "text/markdown")}>Télécharger {base}.md</button>
          <button type="button" className="bouton secondaire" onClick={() => telechargerFichier(`${base}.beerjson`, beerjsonDePartage(p.recette, p.contexte, { licence, notes }), "application/json")}>Télécharger {base}.beerjson</button>
        </div>
        <div className="actions separees"><button type="button" className="bouton secondaire" onClick={fermer}>Fermer</button></div>
      </Fenetre>
      <Fenetre ouverte={ouverte === "suppression"} titre={enProduction ? `« ${p.recette.name} » est en production` : `Supprimer « ${p.recette.name} » ?`} surFermer={fermer}>
        {enProduction ? (
          <>
            <p>Une recette en production ne se supprime pas : archivez-la d’abord, depuis sa carte de statut. Ses autres versions ne changent pas.</p>
            <div className="actions"><button type="button" className="bouton secondaire" onClick={fermer}>Fermer</button></div>
          </>
        ) : (
          <>
            <p>Seule cette version est supprimée ; les autres versions de la recette restent. Le fichier part dans la corbeille de Nextcloud, d’où il se récupère pendant 30 jours.</p>
            <div className="actions">
              <button type="button" className="bouton danger" onClick={() => { fermer(); p.surSupprimer(); }}>Supprimer</button>
              <button type="button" className="bouton secondaire" onClick={fermer}>Annuler</button>
            </div>
          </>
        )}
      </Fenetre>
    </>
  );
}
