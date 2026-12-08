// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'écran Réglages (prototype, étape 7) : le Nextcloud, les unités et les calculs, votre eau, les produits pour l'eau,
// les alertes, vos fournisseurs (ticket n° 11), le matériel, l'apparence et la licence proposée au partage. Les réglages sont partagés par tous vos
// appareils, par le Nextcloud ; la couleur d'accent reste propre à chaque appareil.

import { useMemo, useState } from "react";
import { ACCENTS, THEMES, type Accent, type Theme } from "../apparence.ts";
import { ChampNombre, Fenetre } from "../composants.tsx";
import { PLAGES_REGLAGES } from "../recettes/amertume.ts";
import { PLAGE_ALTITUDE, pointEbullitionALAltitude } from "../recettes/altitude.ts";
import { VERSION } from "../a-propos.ts";
import { FERMENTESCIBLES, LEVURES } from "../recettes/catalogue.ts";
import { fournisseursDuCatalogue } from "../recettes/choix.ts";
import type { EntreeCatalogue } from "../recettes/editeur.ts";
import { ACIDES, CALCIUM_MINIMUM, IONS, SELS, forceDeLAcide, type Acide, type Ion, type Ions, type Produits } from "../recettes/eau.ts";
import { formaterNombre } from "../recettes/fiche.ts";
import type { EauDepart } from "../recettes/reference.ts";
import { LICENCES, PLAGES_RECETTE_NOUVELLE, type CleSimple, type Licence, type ListeDeFournisseurs, type Reglages as LesReglages } from "../recettes/reglages.ts";
import { FenetreHubeau, HistoriqueEau } from "./Hubeau.tsx";
import { changerBase } from "../hubeau/hubeau.ts";

export interface MaterielListe { chemin: string; nom: string; lignes: string[]; aEnvoyer: boolean }

interface Proprietes {
  reglages: LesReglages;
  /** Changer un réglage ; la clé sert à la fusion entre appareils. */
  surReglage: <K extends CleSimple>(cle: K, valeur: LesReglages[K]) => void;
  /** Cocher ou décocher un fournisseur : une clé par fournisseur, pour la fusion entre appareils. */
  surFournisseur: (liste: ListeDeFournisseurs, nom: string, coche: boolean) => void;
  accent: Accent;
  surAccent: (a: Accent) => void;
  /** Le thème de cet appareil : celui du système, clair ou sombre. */
  theme: Theme;
  surTheme: (t: Theme) => void;
  nextcloud: { texte: string; surAppui: () => void };
  materiels: MaterielListe[];
  surMateriel: (chemin: string | null) => void;
  reglesDesactivees: number;
  totalRegles: number;
  surAlertes: () => void;
  surAPropos: () => void;
  surRetour: () => void;
  /** Hub'eau joignable : dans l'appli (ou par le relais local). */
  hubeau: boolean;
  annoncer: (texte: string, alerte?: boolean) => void;
  /** Dans l'appli de bureau : ouvrir Densitron dans un onglet du navigateur, par le relais local. */
  surNavigateur?: (() => void) | undefined;
  /** Sur l'ordinateur : comment l'appli s'ouvre (navigateur ou fenêtre), et la quitter. */
  bureau?: { mode: "onglet" | "fenetre"; surMode: (m: "onglet" | "fenetre") => void; surQuitter: () => void } | undefined;
}

function Segment<T extends string>({ nom, choix, valeur, surChoix }: { nom: string; choix: readonly T[]; valeur: T; surChoix: (v: T) => void }) {
  return (
    <span className="segment" role="group" aria-label={nom}>
      {choix.map((c) => <button key={c} type="button" aria-pressed={valeur === c} onClick={() => surChoix(c)}>{c}</button>)}
    </span>
  );
}

/**
 * Le point d'ébullition de la brasserie (ticket n° 98) : un seul champ, la température. « Calculer depuis l'altitude »
 * ouvre un champ en mètres qui propose la température ; l'altitude n'est pas gardée.
 */
function PointEbullition({ valeur, surValeur }: { valeur: number; surValeur: (v: number) => void }) {
  const [altitude, setAltitude] = useState<number | null | undefined>(undefined);
  const propose = altitude != null ? pointEbullitionALAltitude(altitude) : null;
  const [bas, haut] = PLAGES_REGLAGES.pointEbullition;
  return (
    <li className="reglage texte-large point-ebullition">
      <span className="grand">
        <span>Point d’ébullition</span>
        <span className="petit">La température à laquelle votre moût bout ({bas} à {haut} °C) : 100 °C au niveau de la mer, moins en altitude, où l’amertume baisse. Un hopstand ne le dépasse pas.</span>
        <button type="button" className="lien" aria-expanded={altitude !== undefined} onClick={() => setAltitude(altitude === undefined ? null : undefined)}>Calculer depuis l’altitude</button>
      </span>
      <ChampNombre compact etiquette="Point d’ébullition, en degrés Celsius" valeur={valeur} decimales={1} min={bas} max={haut} unite="°C" surValeur={(v) => surValeur(Math.round(v * 10) / 10)} />
      {altitude !== undefined && (
        <span className="altitude">
          <ChampNombre compact etiquette="Altitude de la brasserie, en mètres" valeur={altitude} decimales={0} min={PLAGE_ALTITUDE[0]} max={PLAGE_ALTITUDE[1]} unite="m" surValeur={setAltitude} />
          <span className="petit" aria-live="polite">{propose !== null ? `Eau pure, atmosphère standard : ${formaterNombre(propose, 1)}\u00a0°C` : "Votre altitude, en mètres"}</span>
          <button type="button" className="lien" disabled={propose === null} onClick={() => { if (propose !== null) { surValeur(propose); setAltitude(undefined); } }}>Prendre cette température</button>
        </span>
      )}
    </li>
  );
}

function VotreEau({ eau, surEau, hubeau, annoncer }: { eau: EauDepart | null; surEau: (e: EauDepart | null) => void; hubeau: boolean; annoncer: (t: string, a?: boolean) => void }) {
  const [commune, setCommune] = useState(false);
  const [saisie, setSaisie] = useState(false);
  const ions = (Object.fromEntries(IONS.map(([k]) => [k, eau?.ions[k] ?? 0])) as Ions);
  // Corriger une analyse venue d'ailleurs en fait une analyse saisie, qui garde son nom.
  const changerIon = (k: Ion, v: number) => surEau({ nom: eau && eau.source !== "Analyse saisie." ? `${eau.nom}, corrigée` : (eau?.nom ?? "Analyse saisie"), source: "Analyse saisie.", ions: { ...ions, [k]: v } });
  return (
    <section>
      <h2 className="souligne">Votre eau</h2>
      <p className="discret">L’eau de départ des recettes qui n’écrivent pas la leur. Elle reste sur votre Nextcloud ; elle n’entre dans aucun fichier recette partagé.</p>
      <div className="carte pad">
        {eau ? (
          <>
            <p><b>{eau.nom}</b></p>
            <p className="petit">{eau.source}</p>
            <p className="petit">{IONS.map(([k, n]) => `${n} ${formaterNombre(eau.ions[k], 0)}`).join(" · ")} mg/L</p>
          </>
        ) : (
          <>
            <p><b>Aucune eau choisie</b></p>
            <p className="petit">Sans elle, l’onglet Eau des recettes qui n’écrivent pas la leur ne calcule rien. Prenez celle de votre commune, ou saisissez une analyse.</p>
          </>
        )}
        <div className="actions debut">
          <button type="button" className="bouton compact" onClick={() => setCommune(true)}>Eau de votre commune</button>
          <button type="button" className="bouton compact secondaire" onClick={() => setSaisie((x) => !x)}>{saisie ? "Fermer la saisie" : "Saisir une analyse"}</button>
        </div>
        {eau?.historique?.length ? (
          <HistoriqueEau historique={eau.historique} ions={eau.ions} base={eau.base ?? "dernier"}
            surBase={(b) => { const e = changerBase(eau, b); if (e) { surEau(e); annoncer(b === "moyenne" ? "Votre eau reprend la moyenne des prélèvements." : "Votre eau reprend le dernier prélèvement."); } }} />
        ) : null}
        {saisie && (
          <div className="grille3">
            {IONS.map(([k, nom]) => <ChampNombre key={k} etiquette={`${nom} (mg/L)`} valeur={ions[k]} decimales={1} min={0} max={2000} surValeur={(v) => changerIon(k, v)} />)}
          </div>
        )}
      </div>
      <FenetreHubeau ouverte={commune} disponible={hubeau} surFermer={() => setCommune(false)}
        surChoisir={(e, manquants) => { setCommune(false); surEau(e); annoncer(manquants ? `Votre eau vient de Hub’eau. À compléter à la main : ${manquants}.` : "Votre eau vient de Hub’eau."); }} />
    </section>
  );
}

const LISTES_DE_FOURNISSEURS: [ListeDeFournisseurs, string, () => EntreeCatalogue[]][] = [
  ["fabricants", "Fabricants de fermentescibles", () => FERMENTESCIBLES.map((entree) => ({ quoi: "fermentescible", entree }))],
  ["laboratoires", "Laboratoires de levures", () => LEVURES.map((entree) => ({ quoi: "levure", entree }))],
];

/** Une liste à cocher, repliée : son titre dit ce qui est coché. */
function ListeDeFournisseurs({ titre, liste, coches, surCocher }: { titre: string; liste: () => EntreeCatalogue[]; coches: string[]; surCocher: (nom: string, coche: boolean) => void }) {
  const lignes = useMemo(() => fournisseursDuCatalogue(liste(), coches), [liste, coches]);
  const resume = coches.length === 0 ? "Aucun coché : tout le catalogue" : coches.join(", ");
  return (
    <details className="carte fournisseurs">
      <summary>
        <span className="grand"><span>{titre}</span><span className="petit">{resume}</span></span>
      </summary>
      <fieldset className="choix-liste">
        <legend className="masque">{titre}</legend>
        {lignes.map((l) => (
          <label key={l.nom}>
            <input type="checkbox" checked={l.coche} onChange={(e) => surCocher(l.nom, e.target.checked)} />
            <span className="grand">{l.nom}</span>
            <span className="nombre">{formaterNombre(l.nombre, 0)}</span>
          </label>
        ))}
      </fieldset>
    </details>
  );
}

export function Reglages(p: Proprietes) {
  const [quitter, setQuitter] = useState(false);
  const { reglages: r, surReglage } = p;
  const produits = [...Object.entries(SELS), ...Object.entries(ACIDES)] as [keyof Produits, { nom: string; formule?: string }][];
  return (
    <section className="reglages">
      <nav className="entete-section seul-telephone">
        <button type="button" className="lien" onClick={p.surRetour}>‹ Recettes</button>
      </nav>
      <h1>Réglages</h1>

      <section>
        <h2 className="souligne">Nextcloud</h2>
        <button type="button" className="carte pad lien-carte" onClick={p.nextcloud.surAppui}>
          <span>{p.nextcloud.texte}</span><span aria-hidden="true">›</span>
        </button>
      </section>

      {(p.bureau || p.surNavigateur) && (
        <section>
          <h2 className="souligne">Sur l’ordinateur</h2>
          {p.bureau && (
            <ul className="lignes carte">
              <li className="reglage texte-large">
                <span className="grand"><span>Densitron s’ouvre</span><span className="petit">Au prochain lancement. Dans le navigateur, l’appli reste en arrière-plan, avec son icône dans la barre du système.</span></span>
                <span className="segment" role="group" aria-label="Densitron s’ouvre">
                  <button type="button" aria-pressed={p.bureau.mode === "onglet"} onClick={() => p.bureau?.surMode("onglet")}>Navigateur</button>
                  <button type="button" aria-pressed={p.bureau.mode === "fenetre"} onClick={() => p.bureau?.surMode("fenetre")}>Fenêtre</button>
                </span>
              </li>
            </ul>
          )}
          <p className="discret">Dans un onglet, Densitron se range à côté de vos autres outils, avec la connexion de l’appli ; l’onglet se met en favori. L’appli doit rester lancée.</p>
          <div className="actions debut">
            {p.surNavigateur && <button type="button" className="bouton compact secondaire" onClick={p.surNavigateur}>Ouvrir dans le navigateur</button>}
            {p.bureau && <button type="button" className="bouton compact secondaire" onClick={() => setQuitter(true)}>Quitter Densitron</button>}
          </div>
          <Fenetre ouverte={quitter} titre="Quitter Densitron ?" surFermer={() => setQuitter(false)}>
            <p>L’appli s’arrête sur cet ordinateur : l’onglet ne peut plus joindre le Nextcloud jusqu’au prochain lancement. Ce qui n’est pas encore envoyé reste gardé et partira ensuite.</p>
            <div className="actions">
              <button type="button" className="bouton danger" onClick={() => { setQuitter(false); p.bureau?.surQuitter(); }}>Quitter</button>
              <button type="button" className="bouton secondaire" onClick={() => setQuitter(false)}>Annuler</button>
            </div>
          </Fenetre>
        </section>
      )}

      <section>
        <h2 className="souligne">Unités</h2>
        <ul className="lignes carte">
          <li className="reglage"><span className="grand">Densités</span><span className="valeur">degrés Plato (°P)</span></li>
          <li className="reglage"><span className="grand">Couleur</span><Segment nom="Couleur" choix={["EBC", "SRM"] as const} valeur={r.couleur} surChoix={(v) => surReglage("couleur", v)} /></li>
        </ul>
      </section>

      <VotreEau eau={r.eau} surEau={(e) => surReglage("eau", e)} hubeau={p.hubeau} annoncer={p.annoncer} />

      <section>
        <h2 className="souligne">Produits pour l’eau</h2>
        <p className="discret">Ceux que vous avez sous la main : l’assistant d’eau ne propose qu’eux. Pour un acide, indiquez la concentration écrite sur le bidon : la dose proposée en dépend.</p>
        <div className="carte">
          {produits.map(([k, v]) => {
            const acide = k in ACIDES ? (k as Acide) : null;
            return (
              <div key={k} className="sel">
                <button type="button" className="interrupteur" role="switch" aria-checked={!!r.produits[k]} aria-label={`J’ai : ${v.nom}`}
                  onClick={() => surReglage("produits", { ...r.produits, [k]: !r.produits[k] })} />
                <span className="grand">
                  <span>{v.nom.split(" (")[0]}</span>
                  {v.formule && <span className="petit">{v.formule}</span>}
                  {acide && <span className="petit">{formaterNombre(forceDeLAcide(acide, r.acides[acide]), 1)} mEq/mL</span>}
                </span>
                {acide && (
                  <ChampNombre compact etiquette={`Concentration de l’${v.nom.toLowerCase()}, en pour cent`} valeur={r.acides[acide]} decimales={1}
                    min={ACIDES[acide].plage[0]} max={ACIDES[acide].plage[1]} unite="%" surValeur={(x) => surReglage("acides", { ...r.acides, [acide]: x })} />
                )}
              </div>
            );
          })}
          <div className="sel">
            <span className="grand">
              <span>Calcium minimum</span>
              <span className="petit">Le calcul des sels monte le calcium jusque-là, de {CALCIUM_MINIMUM.plage[0]} à {CALCIUM_MINIMUM.plage[1]} mg/L, à l’empâtage comme au rinçage. {CALCIUM_MINIMUM.defaut} est le bas des plages de « Water ». Au-delà, sulfates et chlorures montent avec lui, au goût choisi : l’onglet Eau signale ce qui sort du style.</span>
            </span>
            <ChampNombre compact etiquette="Calcium minimum, en milligrammes par litre" valeur={r.calciumMinimum} decimales={0}
              min={CALCIUM_MINIMUM.plage[0]} max={CALCIUM_MINIMUM.plage[1]} unite="mg/L" surValeur={(x) => surReglage("calciumMinimum", x)} />
          </div>
        </div>
      </section>

      <section>
        <h2 className="souligne">Alertes</h2>
        <button type="button" className="carte pad lien-carte" onClick={p.surAlertes}>
          <span className="grand"><b>{p.totalRegles} règles</b><span className="petit">{p.reglesDesactivees ? `${p.reglesDesactivees} désactivée${p.reglesDesactivees > 1 ? "s" : ""} · ` : ""}malts torréfiés, crystal, style, cuves, empâtage, houblonnage, levure…</span></span>
          <span aria-hidden="true">›</span>
        </button>
      </section>

      <section>
        <h2 className="souligne">Mes fournisseurs</h2>
        <p className="discret">Cochez ceux chez qui vous achetez : le choix d’un ingrédient ne montre plus que leurs ingrédients, avec ceux sans marque, les courants et ceux de vos recettes, et un lien vers tout le catalogue. Rien de coché : tout le catalogue. Les houblons ne sont pas concernés.</p>
        {LISTES_DE_FOURNISSEURS.map(([liste, titre, entrees]) => (
          <ListeDeFournisseurs key={liste} titre={titre} liste={entrees} coches={r.fournisseurs[liste]}
            surCocher={(nom, coche) => p.surFournisseur(liste, nom, coche)} />
        ))}
      </section>

      <section>
        <h2 className="souligne">Recette nouvelle</h2>
        <p className="discret">Une recette nouvelle part de ces chiffres. Les recettes existantes ne changent pas.</p>
        <div className="carte">
          <div className="sel">
            <span className="grand"><span>Volume habituel d’un brassin</span><span className="petit">En fermenteur, en litres</span></span>
            <ChampNombre compact etiquette="Volume habituel d’un brassin, en litres" valeur={r.volumeHabituel} decimales={1}
              min={PLAGES_RECETTE_NOUVELLE.volumeHabituel[0]} max={PLAGES_RECETTE_NOUVELLE.volumeHabituel[1]} unite="L" surValeur={(x) => surReglage("volumeHabituel", x)} />
          </div>
          <div className="sel">
            <span className="grand"><span>Rendement habituel</span><span className="petit">Rendement de la salle de brassage</span></span>
            <ChampNombre compact etiquette="Rendement habituel, en pour cent" valeur={r.rendementHabituel} decimales={1}
              min={PLAGES_RECETTE_NOUVELLE.rendementHabituel[0]} max={PLAGES_RECETTE_NOUVELLE.rendementHabituel[1]} unite="%" surValeur={(x) => surReglage("rendementHabituel", x)} />
          </div>
        </div>
      </section>

      <section>
        <h2 className="souligne">Matériel</h2>
        {p.materiels.length === 0 && <p className="discret">Aucun matériel enregistré : sans lui, les volumes, les températures et l’eau ne se calculent pas. Enregistrez le vôtre.</p>}
        {p.materiels.map((m) => (
          <div key={m.chemin} className="carte pad">
            <div className="entete-section"><b>{m.nom}</b><button type="button" className="lien" onClick={() => p.surMateriel(m.chemin)}>Modifier</button></div>
            <ul className="petit liste-puces">{m.lignes.map((l) => <li key={l}>{l}</li>)}</ul>
            {m.aEnvoyer && <span className="badge info">À envoyer</span>}
          </div>
        ))}
        <button type="button" className="lien" onClick={() => p.surMateriel(null)}>+ Ajouter un matériel</button>
      </section>

      <section>
        <h2 className="souligne">Apparence</h2>
        <p className="discret">Le thème et la couleur d’accent de cet appareil ; le logo garde le taupe.</p>
        <ul className="lignes carte">
          <li className="reglage texte-large">
            <span className="grand"><span>Thème</span><span className="petit">« Système » suit le réglage clair ou sombre du téléphone ou de l’ordinateur.</span></span>
            <span className="segment" role="group" aria-label="Thème">
              {THEMES.map(([k, nom]) => <button key={k} type="button" aria-pressed={p.theme === k} onClick={() => p.surTheme(k)}>{nom}</button>)}
            </span>
          </li>
        </ul>
        <div className="teintes" role="radiogroup" aria-label="Couleur d’accent">
          {ACCENTS.map(([k, nom]) => (
            <button key={k} type="button" className="teinte" role="radio" aria-checked={p.accent === k} onClick={() => p.surAccent(k)}>
              <span className="rond" style={{ background: `var(--dn-teinte-${k})` }} aria-hidden="true" />{nom}
            </button>
          ))}
        </div>
      </section>

      {/* Les réglages pointus, repliés (décidé le 3 décembre 2026) : on peut brasser sans jamais les ouvrir. */}
      <details className="avance">
        <summary><h2 className="souligne">Avancé</h2><span className="petit">Formules de calcul, altitude et amertume des houblons hors ébullition</span></summary>
        <ul className="lignes carte">
          <li className="reglage texte-large"><span className="grand"><span>Formule de l’amertume</span><span className="petit">Ce qui calcule les IBU à partir des houblons et de l’ébullition.</span></span><Segment nom="Formule de l’amertume" choix={["Tinseth", "Rager"] as const} valeur={r.amertume} surChoix={(v) => surReglage("amertume", v)} /></li>
          <li className="reglage texte-large"><span className="grand"><span>Formule de la couleur</span><span className="petit">Ce qui tire la couleur de la bière de celle des malts.</span></span><Segment nom="Formule de la couleur" choix={["Morey", "Daniels"] as const} valeur={r.couleurCalculee} surChoix={(v) => surReglage("couleurCalculee", v)} /></li>
          <li className="reglage texte-large">
            <span className="grand"><span>Houblon à l’empâtage</span><span className="petit">Ce qu’un houblon mis dans la maische donne d’amertume, en part de celle d’une ébullition complète ({PLAGES_REGLAGES.houblonEmpatage[0]} à {PLAGES_REGLAGES.houblonEmpatage[1]} %). Mesuré à Ballast Point : environ 20 % ; Brewtarget compte 0.</span></span>
            <ChampNombre compact etiquette="Houblon à l’empâtage, en pourcentage" valeur={r.houblonEmpatage} decimales={0} min={PLAGES_REGLAGES.houblonEmpatage[0]} max={PLAGES_REGLAGES.houblonEmpatage[1]} unite="%" surValeur={(v) => surReglage("houblonEmpatage", v)} />
          </li>
          <li className="reglage texte-large">
            <span className="grand"><span>Houblon de premier moût</span><span className="petit">L’amertume en plus d’un houblon mis dans la chaudière dès le rinçage, par rapport à une ébullition complète ({PLAGES_REGLAGES.premierMout[0]} à {PLAGES_REGLAGES.premierMout[1]} %). Brewtarget compte 10 %.</span></span>
            <ChampNombre compact etiquette="Houblon de premier moût, en pourcentage" valeur={r.premierMout} decimales={0} min={PLAGES_REGLAGES.premierMout[0]} max={PLAGES_REGLAGES.premierMout[1]} unite="%" surValeur={(v) => surReglage("premierMout", v)} />
          </li>
          <PointEbullition valeur={r.pointEbullition} surValeur={(v) => surReglage("pointEbullition", v)} />
        </ul>
      </details>

      <section>
        <h2 className="souligne">Partage</h2>
        <label className="champ">Licence proposée quand vous partagez une recette
          <select value={r.licence} onChange={(e) => surReglage("licence", e.target.value as Licence)}>
            {Object.entries(LICENCES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </label>
      </section>

      <section>
        <h2 className="souligne">À propos</h2>
        <button type="button" className="carte pad lien-carte" onClick={p.surAPropos}>
          <span className="grand"><b>Densitron {VERSION}</b><span className="petit">Logiciel libre, licence AGPL-3.0, sans garantie · ce que l’appli reprend de Werb, de Brewtarget et d’autres projets</span></span>
          <span aria-hidden="true">›</span>
        </button>
      </section>
    </section>
  );
}
