// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ajouter un fermentescible, un houblon ou un divers, ou choisir la levure : le petit catalogue intégré, une
// recherche, et la saisie libre d'un ingrédient qui n'y est pas. Avant d'ajouter, on voit ce que l'ajout change
// aux chiffres et les points d'attention qu'il ferait apparaître. Des filtres (ticket n° 10) se combinent avec la
// recherche : des pastilles, et un bouton qui ouvre la liste des fabricants, des pays ou des laboratoires ; ils se
// calculent dans recettes/choix.ts et reviennent à « Tous » à chaque ouverture. Vos fournisseurs (Réglages, ticket
// n° 11) restreignent le catalogue ; le lien « Tout le catalogue » montre le reste, le temps de cette ouverture.
// Modèle : le prototype.

import { useMemo, useState } from "react";
import type { Contexte } from "../recettes/analyse.ts";
import { ChampNombre, Fenetre, MOT_DU_NIVEAU } from "../composants.tsx";
import type { QuoiAjouter } from "../navigation.ts";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import { DIVERS, FERMENTESCIBLES, HOUBLONS, LEVURES, NOMBRE_COURANTS, quantiteParDefaut, type TypeDivers } from "../recettes/catalogue.ts";
import { boutonDuChoix, filtresActifs, filtresDeMesFournisseurs, listeDuBouton, nombreDuCatalogue, pastillesDuChoix, porteeDuChoix, SANS_FILTRE, sectionsDuChoix, type Filtres } from "../recettes/choix.ts";
import * as e from "../recettes/edition.ts";
import { GENRES_FERMENTESCIBLE, LIBELLES_GENRE, decrireEntree, effetAjout, type EntreeCatalogue } from "../recettes/editeur.ts";
import { formaterNombre, sansAccents } from "../recettes/fiche.ts";
import { REGLAGES_PAR_DEFAUT, type Fournisseurs } from "../recettes/reglages.ts";

interface Proprietes {
  quoi: QuoiAjouter;
  recette: RecetteBeerJson;
  surAjouter: (m: e.Modification) => void;
  surFermer: () => void;
  contexte?: Contexte;
  /** Les noms déjà employés dans vos recettes, du plus employé au moins employé : ils viennent en tête. */
  utilises?: string[];
  /** Vos fournisseurs, des Réglages : rien de coché, tout le catalogue. */
  fournisseurs?: Fournisseurs;
}

const TITRES: Record<QuoiAjouter, string> = { fermentescible: "Ajouter un fermentescible", houblon: "Ajouter un houblon", divers: "Ajouter un divers", levure: "Choisir une levure" };

function entrees(quoi: QuoiAjouter): EntreeCatalogue[] {
  switch (quoi) {
    case "fermentescible": return FERMENTESCIBLES.map((entree) => ({ quoi, entree }));
    case "houblon": return HOUBLONS.map((entree) => ({ quoi, entree }));
    case "levure": return LEVURES.map((entree) => ({ quoi, entree }));
    case "divers": return DIVERS.map((entree) => ({ quoi, entree }));
  }
}

/** Un ingrédient saisi à la main : ce que BeerJSON garde de lui dans la recette (un fermentescible : `e.SaisieFermentescible`). */
interface Libre extends e.SaisieFermentescible { nom: string; alpha: number; attenuation: number; typeDivers: TypeDivers }

function modification(quoi: QuoiAjouter, choix: EntreeCatalogue | Libre, quantite: number): e.Modification {
  if ("entree" in choix) {
    switch (choix.quoi) {
      case "fermentescible": return e.ajouterFermentescible(choix.entree, quantite);
      case "houblon": return e.ajouterHoublon(choix.entree, quantite);
      case "levure": return e.choisirLevure(choix.entree);
      case "divers": return e.ajouterDivers(choix.entree, quantite);
    }
  }
  switch (quoi) {
    case "fermentescible": return e.ajouterFermentescible(e.fermentescibleSaisi(choix.nom, choix.genre, choix.ebc, choix.rendement), quantite);
    case "houblon": return e.ajouterHoublon({ name: choix.nom, alpha_acid: { unit: "%", value: choix.alpha } }, quantite);
    case "levure": return e.choisirLevure({ name: choix.nom, type: "ale", attenuation: { unit: "%", value: choix.attenuation } });
    case "divers": return e.ajouterDivers({ name: choix.nom, type: choix.typeDivers }, quantite);
  }
}

export function ChoixIngredient({ quoi, recette, surAjouter, surFermer, contexte = {}, utilises = [], fournisseurs = REGLAGES_PAR_DEFAUT.fournisseurs }: Proprietes) {
  const [recherche, setRecherche] = useState("");
  const [filtres, setFiltres] = useState<Filtres>(SANS_FILTRE);
  const [tout, setTout] = useState(false);
  const portee = useMemo(() => porteeDuChoix(quoi, fournisseurs, tout), [quoi, fournisseurs, tout]);
  const changerDePortee = () => {
    if (tout) setFiltres((f) => filtresDeMesFournisseurs(f, porteeDuChoix(quoi, fournisseurs, false).mes));
    setTout(!tout);
  };
  const [listeOuverte, setListeOuverte] = useState(false);
  const [choix, setChoix] = useState<EntreeCatalogue | Libre | null>(null);
  const [quantite, setQuantite] = useState<number>(() => (quoi === "levure" ? 0 : quantiteParDefaut(quoi, recette)));
  const liste = useMemo(() => entrees(quoi), [quoi]);
  const q = sansAccents(recherche.trim());
  const sections = useMemo(() => sectionsDuChoix(liste, NOMBRE_COURANTS[quoi], utilises, recherche, filtres, portee.mes), [liste, quoi, utilises, recherche, filtres, portee]);
  const pastilles = pastillesDuChoix(quoi, filtres);
  const bouton = boutonDuChoix(quoi, filtres);
  const lignes = useMemo(() => (listeOuverte ? listeDuBouton(liste, filtres, portee.mes) : []), [listeOuverte, liste, filtres, portee]);
  const existe = liste.some((x) => sansAccents(x.entree.name) === q);
  const effet = useMemo(() => (choix ? effetAjout(recette, modification(quoi, choix, quantite), contexte) : null), [recette, choix, quantite, quoi, contexte]);
  const unite = quoi === "fermentescible" ? "kg" : "g";
  const nomChoisi = choix ? ("entree" in choix ? choix.entree.name : choix.nom) : "";

  return (
    <article className="choix-ingredient">
      <div className="entete-section barre-choix">
        <button type="button" className="lien" onClick={surFermer}>Fermer</button>
        <h1 className="titre-barre">{TITRES[quoi]}</h1>
        <span className="espace" aria-hidden="true" />
      </div>
      <label>
        <span className="masque">Rechercher un ingrédient</span>
        <input className="saisie" type="search" placeholder="Rechercher" value={recherche} onChange={(ev) => setRecherche(ev.target.value)} />
      </label>
      {(pastilles.length > 0 || bouton) && (
        <div className="filtres-choix">
          {pastilles.length > 0 && (
            <div className="pastilles pastilles-defile" role="group" aria-label="Filtrer">
              {pastilles.map((p, i) => (
                <button key={p.texte} type="button" className={`pastille${i > 0 && pastilles[i - 1]!.groupe !== p.groupe && p.groupe === "type" ? " nouveau-groupe" : ""}`}
                  aria-pressed={p.choisie} onClick={() => setFiltres(p.appui)}>{p.texte}</button>
              ))}
            </div>
          )}
          {(bouton || portee.lien) && (
            <div className="rangee-filtre">
              {bouton && (
                <button type="button" className="bouton-filtre" aria-haspopup="dialog" onClick={() => setListeOuverte(true)}>
                  {bouton.titre} : <b>{bouton.valeur}</b> <span aria-hidden="true">▾</span>
                </button>
              )}
              {portee.lien && <button type="button" className="lien" onClick={changerDePortee}>{portee.lien}</button>}
            </div>
          )}
        </div>
      )}
      <Fenetre ouverte={listeOuverte} titre={bouton?.titre ?? ""} surFermer={() => setListeOuverte(false)}>
        <ul className="liste-filtre">
          {lignes.map((l) => (
            <li key={l.texte}>
              <button type="button" aria-pressed={l.choisie} onClick={() => { setFiltres(l.appui); setListeOuverte(false); }}>
                <span className="grand">{l.choisie && <span aria-hidden="true">✓ </span>}{l.texte}</span>
                <span className="nombre">{formaterNombre(l.nombre, 0)}</span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="lien centre-bloc" onClick={() => setListeOuverte(false)}>Fermer</button>
      </Fenetre>
      {sections.length === 0 && (
        <p className="vide carte">Rien ne correspond.{filtresActifs(filtres) && <> <button type="button" className="lien" onClick={() => setFiltres(SANS_FILTRE)}>Retirer les filtres</button></>}
          {portee.mes && <> <button type="button" className="lien" onClick={changerDePortee}>Tout le catalogue</button></>}</p>
      )}
      {sections.map((s) => (
        <section key={s.titre} className="section-choix" aria-labelledby={`choix-${s.titre}`}>
          <h2 id={`choix-${s.titre}`} className="petit titre-choix">{s.titre}{s.titre.startsWith("Catalogue") ? ` · ${formaterNombre(nombreDuCatalogue(liste, NOMBRE_COURANTS[quoi], filtres, portee.mes), 0)} entrées${portee.mes ? " de vos fournisseurs ou sans marque" : ""}, aux noms des fournisseurs` : ""}</h2>
          <ul className="carte resultats">
            {s.entrees.map((x, i) => {
              const actif = choix !== null && "entree" in choix && choix.entree === x.entree;
              return (
                <li key={`${i} ${x.entree.name}`}>
                  <button type="button" className={`resultat${actif ? " actif" : ""}`} aria-pressed={actif} onClick={() => setChoix(x)}>
                    <span className="grand"><span>{x.entree.name}</span><span className="petit">{decrireEntree(x, contexte?.uniteCouleur)}</span></span>
                  </button>
                </li>
              );
            })}
            {s.autres > 0 && <li className="petit vide">{s.autres} autres : précisez la recherche.</li>}
          </ul>
        </section>
      ))}
      {q && !existe && (
        <button type="button" className="lien" onClick={() => setChoix({ nom: recherche.trim(), ...e.saisieDeDepart(), alpha: 8, attenuation: 78, typeDivers: "other" })}>
          + Créer « {recherche.trim()} »
        </button>
      )}

      {choix && effet ? (
        <section className="carte pad panneau-ajout" aria-label={`Ajouter ${nomChoisi}`}>
          <div className="grand">
            <b>{nomChoisi}</b>
            {"entree" in choix
              ? <span className="petit">{decrireEntree(choix, contexte?.uniteCouleur)}{quoi === "houblon" ? ", à l’ébullition 10 min (modifiable ensuite)" : ""}</span>
              : <span className="petit">Saisi à la main : il entre dans cette recette seulement.</span>}
          </div>
          {!("entree" in choix) && (
            <div className="grille2">
              {quoi === "fermentescible" && <>
                <label className="champ">Genre
                  <select value={choix.genre} onChange={(ev) => setChoix({ ...choix, ...e.saisieAvecGenre(choix, ev.target.value as e.GenreFermentescible) })}>
                    {GENRES_FERMENTESCIBLE.map((g) => <option key={g} value={g}>{LIBELLES_GENRE[g]}</option>)}
                  </select>
                </label>
                <ChampNombre etiquette="Couleur (EBC)" valeur={choix.ebc} decimales={0} max={3000} surValeur={(v) => setChoix({ ...choix, ...e.saisieAvecCouleur(choix, v) })} />
                <ChampNombre etiquette="Rendement (%)" valeur={choix.rendement} decimales={0} max={100} surValeur={(v) => setChoix({ ...choix, ...e.saisieAvecRendement(choix, v) })} />
              </>}
              {quoi === "houblon" && <ChampNombre etiquette="Acides alpha (%)" valeur={choix.alpha} decimales={1} max={30} surValeur={(v) => setChoix({ ...choix, alpha: v })} />}
              {quoi === "levure" && <ChampNombre etiquette="Atténuation (%)" valeur={choix.attenuation} decimales={0} min={40} max={100} surValeur={(v) => setChoix({ ...choix, attenuation: v })} />}
              {quoi === "divers" && (
                <label className="champ">Sorte
                  <select value={choix.typeDivers} onChange={(ev) => setChoix({ ...choix, typeDivers: ev.target.value as TypeDivers })}>
                    <option value="spice">Épice</option><option value="flavor">Arôme</option><option value="fining">Clarifiant</option>
                    <option value="herb">Plante</option><option value="wood">Bois</option><option value="water agent">Traitement de l’eau</option><option value="other">Autre</option>
                  </select>
                </label>
              )}
            </div>
          )}
          <div className="ajout-ligne">
            {quoi !== "levure" && <ChampNombre etiquette={`Quantité (${unite})`} valeur={quantite} decimales={3} min={0.001} surValeur={setQuantite} />}
            <button type="button" className="bouton" onClick={() => surAjouter(modification(quoi, choix, quantite))}>{quoi === "levure" ? "Choisir cette levure" : "Ajouter"}</button>
          </div>
          <p className="discret" aria-live="polite">Après ajout : {effet.changements.length ? effet.changements.join(", ") : "chiffres inchangés"}.</p>
          {effet.nouvelles.length > 0 && (
            <ul className="alertes-vives">
              {effet.nouvelles.map((a, i) => <li key={i} className={`badge ${a.niveau}`}>{a.etiquette ?? MOT_DU_NIVEAU[a.niveau]} : {a.titre}</li>)}
            </ul>
          )}
        </section>
      ) : (
        <p className="carte pad panneau-ajout attente-choix">Choisissez un ingrédient : son effet sur la recette s’affiche ici.</p>
      )}
    </article>
  );
}
