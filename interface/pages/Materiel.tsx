// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un matériel (prototype, étape 7) : une fiche par cuve ; chacune dit ce que la cuve contient et ce qu'elle perd en
// route. Un aperçu en direct montre ce que donnerait une recette type (3 décembre 2026). Enregistré dans Brassage/materiel/, au format BeerJSON (une entrée par cuve).

import { useMemo, useState } from "react";
import { apercuDuMateriel } from "../recettes/apercu-materiel.ts";
import { ChampNombre, Fenetre } from "../composants.tsx";
import { MATERIEL_NEUF, NOTE_EAU_CHAUDE, verifierMateriel, type ParametresMateriel } from "../recettes/materiel.ts";

interface Proprietes {
  /** Le matériel à modifier ; null pour un nouveau. */
  depart: ParametresMateriel | null;
  chemin: string | null;
  surEnregistrer: (p: ParametresMateriel) => void;
  surSupprimer: (() => void) | null;
  surRetour: () => void;
  annoncer: (texte: string, alerte?: boolean) => void;
  /** Le point d'ébullition des réglages, pour l'aperçu. */
  pointEbullition: number;
}

type CleNombre = { [K in keyof ParametresMateriel]: ParametresMateriel[K] extends number | null ? K : never }[keyof ParametresMateriel];

export function Materiel({ depart, chemin, surEnregistrer, surSupprimer, surRetour, annoncer, pointEbullition }: Proprietes) {
  const [p, setP] = useState<ParametresMateriel>(depart ?? MATERIEL_NEUF);
  const [suppression, setSuppression] = useState(false);
  // Ce que donnerait une recette type avec ces cuves, recalculé à chaque saisie.
  const apercu = useMemo(() => apercuDuMateriel(p, pointEbullition), [p, pointEbullition]);
  const champ = (etiquette: string, cle: CleNombre, decimales = 0, max = 100000) => (
    <ChampNombre etiquette={etiquette} valeur={p[cle]} decimales={decimales} min={0} max={max} surValeur={(v) => setP((x) => ({ ...x, [cle]: v }))} />
  );
  const enregistrer = () => {
    const v = verifierMateriel(p);
    if (!v.valide) { annoncer(v.message, true); return; }
    surEnregistrer(p);
  };
  const cuves: [string, string, React.ReactNode][] = [
    ["Cuve d’eau chaude", "facultative", <>{champ("Volume utile (L)", "volumeEauChaude")}{champ("Pertes (L)", "pertesEauChaude", 1)}</>],
    ["Cuve d’empâtage-filtration", "empâtage et filtration", <>{champ("Volume utile (L)", "volumeCuveEmpatage")}{champ("Pertes sous faux fond (L)", "pertesCuveEmpatage", 1)}{champ("Absorption du grain (L/kg)", "absorptionGrain", 2, 5)}</>],
    ["Chaudière-whirlpool", "ébullition et whirlpool", <>{champ("Volume utile (L)", "volumeChaudiere")}{champ("Évaporation (L/h)", "evaporation", 1)}{champ("Pertes au whirlpool (L)", "pertesChaudiere", 1)}</>],
    ["Fermenteur", "fermentation", <>{champ("Volume utile (L)", "volumeFermenteur")}{champ("Pertes (L)", "pertesFermenteur", 1)}</>],
  ];
  return (
    <section className="materiel">
      <nav className="entete-section">
        <button type="button" className="lien" onClick={surRetour}>‹ Réglages</button>
        <button type="button" className="bouton compact" onClick={enregistrer}>Enregistrer</button>
      </nav>
      <header>
        <h1>{p.nom.trim() || "Nouveau matériel"}</h1>
        <p className="discret">Une fiche par cuve. Chaque fiche dit ce que la cuve contient et ce qu’elle perd en route.</p>
      </header>
      <section className="carte pad">
        <label className="champ">Nom<input value={p.nom} onChange={(e) => setP({ ...p, nom: e.target.value })} /></label>
      </section>
      {cuves.map(([nom, role, champs]) => (
        <section key={nom} className="carte pad">
          <div className="entete-section"><h2 className="souligne">{nom}</h2><span className="petit">{role}</span></div>
          <div className="grille2">{champs}</div>
          {nom === "Cuve d’eau chaude" && <p className="petit">{NOTE_EAU_CHAUDE}</p>}
        </section>
      ))}
      {apercu && (
        <section className="carte pad apercu-materiel" aria-live="polite" aria-labelledby="titre-apercu">
          <h2 id="titre-apercu" className="souligne">Aperçu</h2>
          <p className="petit">{apercu.titre}</p>
          <ul className="liste-puces">{apercu.lignes.map((l) => <li key={l}>{l}</li>)}</ul>
          {apercu.alertes.map((a) => <p key={a} className="statut mauvais">{a}</p>)}
        </section>
      )}
      <p className="petit">Enregistré dans {chemin ?? "materiel/"} sur le Nextcloud, au format BeerJSON (une entrée par cuve). Les recettes prennent le plus petit matériel dont le fermenteur contient le lot.</p>
      {surSupprimer && <button type="button" className="lien danger-lien" onClick={() => setSuppression(true)}>Supprimer ce matériel</button>}
      <Fenetre ouverte={suppression} titre={`Supprimer « ${p.nom} » ?`} surFermer={() => setSuppression(false)}>
        <p>Le fichier part dans la corbeille de Nextcloud, d’où il se récupère pendant 30 jours. Les recettes ne changent pas ; leurs calculs prendront un autre matériel.</p>
        <div className="actions">
          <button type="button" className="bouton danger" onClick={() => { setSuppression(false); surSupprimer?.(); }}>Supprimer</button>
          <button type="button" className="bouton secondaire" onClick={() => setSuppression(false)}>Annuler</button>
        </div>
      </Fenetre>
    </section>
  );
}
