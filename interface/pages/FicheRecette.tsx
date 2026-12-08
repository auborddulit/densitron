// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La fiche d'une recette en cinq onglets : Recette, Empâtage, Eau, Fermentation, Notes, en lecture ; « Modifier »
// ouvre l'éditeur. L'onglet Recette porte aussi la carte de statut (brouillon, en test, en production, archivée), ses
// actions et le téléchargement du fichier, puis les points d'attention, calculés avec les réglages comme le compte de
// la liste, et le renvoi vers Réglages › Alertes. Tout ce qui s'affiche est préparé par `recettes/fiche.ts` et
// `recettes/fichiers.ts`. L'en-tête dit l'état d'envoi au Nextcloud, et le bas le chemin du fichier (ticket n° 54),
// préparés par `nextcloud/envoi.ts`.

import { useMemo } from "react";
import { ONGLETS, type Onglet } from "../navigation.ts";
import type { RecetteBeerJson } from "../recettes/beerjson.ts";
import type { Contexte } from "../recettes/analyse.ts";
import { pointsDAttention, type AjoutPropose, type Alerte } from "../recettes/alertes.ts";
import { ListeAlertes } from "../composants.tsx";
import { HistoriqueEau } from "./Hubeau.tsx";
import { RoueEau } from "./RoueEau.tsx";
import { formaterNombre, MESSAGE_SANS_MATERIEL, MESSAGES_SANS_EAU, pourAjouterDepuisLaFiche, pourEcrireLaProposition, pourReprendreMonEau, preparerFiche, type FicheAffichee, type Ligne } from "../recettes/fiche.ts";
import type { ActionStatut, CarteStatut } from "../recettes/fichiers.ts";
import type { EtatEnvoi } from "../nextcloud/envoi.ts";

interface Proprietes {
  recette: RecetteBeerJson;
  onglet: Onglet;
  surOnglet: (o: Onglet) => void;
  surRetour: () => void;
  surModifier: () => void;
  statut: CarteStatut;
  surStatut: (a: ActionStatut) => void;
  surTelecharger: () => void;
  /** Le renvoi « Seuils : Réglages › Alertes », sous les points d'attention. */
  surAlertes: () => void;
  /** L'état d'envoi au Nextcloud (`etatDEnvoi`) ; null sans Nextcloud branché, où la fiche n'en dit rien. */
  envoi?: EtatEnvoi | null;
  /** La recette existe en deux versions (conflit) : ouvrir l'écran du choix. */
  surConflit?: (() => void) | undefined;
  /** Le chemin du fichier, en bas de la fiche (`cheminDuFichier`). */
  chemin?: string;
  contexte?: Contexte;
  /** Le bouton « ⋯ » et ses fenêtres (ActionsRecette). */
  actions?: React.ReactNode;
  /** Le goût gardé pour cette recette (rapport sulfates / chlorures), s'il a été réglé ; sinon celui du style. */
  rapport?: number | null;
  /**
   * « Ajouter », dans une alerte (les balles de riz, ticket n° 104) : ouvrir l'éditeur, ou la version suivante d'une
   * recette en production, avec l'ajout déjà fait. Sans lui, ou pour une recette archivée, le conseil seul.
   */
  surAjouterPropose?: ((a: AjoutPropose) => void) | undefined;
}

/**
 * Le goût visé, en lecture : il ne se règle que dans l'éditeur (décidé le 4 décembre 2026, après essai : un curseur
 * dans la fiche changeait le profil d'eau sans qu'on soit entré dans la modification). `pourChanger` : le libellé du
 * bouton qui y mène (« Modifier », « Créer la version 3 ») ; absent pour une recette archivée.
 */
function GoutVise({ w, pourChanger }: { w: NonNullable<FicheAffichee["eau"]>; pourChanger?: string | undefined }) {
  return (
    <>
      <p className="centre"><b>{w.rapport.libelle}</b> · sulfates / chlorures <b>{formaterNombre(w.rapport.vise, 1)}</b></p>
      <p className="centre petit">{w.rapport.suitLeStyle ? "C’est la recommandation du style." : `Le style recommande ${formaterNombre(w.rapport.recommande, 1)}.`}</p>
      {pourChanger && <p className="centre petit">Pour changer ce goût : {pourChanger} › Eau.</p>}
    </>
  );
}

function CarteDuStatut({ c, surStatut, surTelecharger }: { c: CarteStatut; surStatut: (a: ActionStatut) => void; surTelecharger: () => void }) {
  // Compacte (maquette A, 3 décembre 2026) : statut, version et dossier sur une ligne, actions en boutons compacts,
  // téléchargement en lien. L'explication du statut reste dans l'info-bulle de la carte.
  return (
    <section className="carte carte-statut" aria-label="Statut de la recette" title={c.texte}>
      <div className="ligne-statut">
        <span className={`badge ${c.badge}`}>{c.titre}</span>
        <b>Version {c.version}</b>
        <span className="petit">{c.resume}</span>
      </div>
      <div className="actions-statut">
        {c.actions.map((a) => (
          <button key={a.action} type="button" className={`bouton compact${a.secondaire ? " secondaire" : ""}`} onClick={() => surStatut(a.action)}>{a.libelle}</button>
        ))}
        <button type="button" className="lien telecharger" onClick={surTelecharger}>Télécharger le fichier ↓</button>
      </div>
    </section>
  );
}

export function Lignes({ lignes, vide }: { lignes: Ligne[]; vide?: string }) {
  if (lignes.length === 0) return vide ? <p className="vide carte">{vide}</p> : null;
  return (
    <ul className="lignes carte">
      {lignes.map((l, i) => (
        <li key={`${l.nom}-${i}`}>
          <span className="grand">
            <span>{l.teinte && <span className="rond-biere" style={{ background: l.teinte }} aria-hidden="true" />}{l.nom}</span>
            {l.detail && <span className="petit">{l.detail}</span>}
          </span>
          <span className="valeur">{l.valeur}</span>
          {l.part && <span className="valeur part">{l.part}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Section({ titre, aDroite, children }: { titre: string; aDroite?: string; children: React.ReactNode }) {
  return (
    <section className="section">
      <div className="entete-section">
        <h2 className="souligne">{titre}</h2>
        {aDroite && <span className="petit">{aDroite}</span>}
      </div>
      {children}
    </section>
  );
}

/**
 * Les points d'attention, avec les textes et les couleurs de l'éditeur (ticket n° 46) ; sans aucun, une ligne le dit.
 * Le renvoi vers Réglages › Alertes suit la liste.
 */
function PointsDAttention({ alertes, surAlertes, surAjouter, noteAjout }: { alertes: Alerte[]; surAlertes: () => void; surAjouter?: ((a: AjoutPropose) => void) | undefined; noteAjout?: string | null }) {
  if (alertes.length === 0) return <ListeAlertes alertes={alertes} />;
  const ajout = noteAjout ? { surAjouter, noteAjout } : {};
  return (
    <section className="section">
      <h2 className="souligne">Points d’attention</h2>
      <ListeAlertes alertes={alertes} {...ajout} />
      <button type="button" className="lien centre-debut" onClick={surAlertes}>Seuils : Réglages › Alertes</button>
    </section>
  );
}

function OngletRecette({ f, statut, attention }: { f: FicheAffichee; statut: React.ReactNode; attention: React.ReactNode }) {
  return (
    <>
      <div className="tuiles">
        {f.tuiles.map((t) => (
          <div className={`tuile${t.hors ? " hors" : ""}`} key={t.titre}>
            <span className="petit">{t.titre}</span>
            <b>{t.valeur}</b>
            {/* « style : » seulement, le rouge dit la sortie (décidé le 4 décembre 2026) ; le lecteur d'écran l'entend. */}
            {t.style && <span className="style-tuile">style : {t.style}{t.hors && <span className="masque"> (hors du style)</span>}</span>}
          </div>
        ))}
      </div>
      <figure className="nuancier" aria-label={`Couleur : ${f.nuancier.legende.recette}`}>
        <div className="cases">
          {f.nuancier.teintes.map((t, i) => <span key={i} style={{ background: t }} />)}
          <span className="repere" style={{ left: `${(f.nuancier.position * 100).toFixed(1)}%` }} />
        </div>
        <figcaption aria-hidden="true"><span>{f.nuancier.legende.debut}</span><span>{f.nuancier.legende.recette}</span><span>{f.nuancier.legende.fin}</span></figcaption>
      </figure>
      {statut}
      {attention}
      {/* Sur téléphone : fermentescibles, houblons, divers, levure. Sur ordinateur, divers et levure passent sous les
          fermentescibles, les houblons à droite (liste de relecture, 3 décembre 2026). */}
      <div className="colonnes ingredients">
        <div className="zone-fermentescibles"><Section titre="Fermentescibles" aDroite={f.recette.totalGrain}><Lignes lignes={f.recette.fermentescibles} vide="Aucun fermentescible." /></Section></div>
        <div className="zone-houblons"><Section titre="Houblons" aDroite={f.recette.amertume}><Lignes lignes={f.recette.houblons} vide="Aucun houblon." /></Section></div>
        {f.recette.divers.length > 0 && <div className="zone-divers"><Section titre="Divers"><Lignes lignes={f.recette.divers} /></Section></div>}
        <div className="zone-levure"><Section titre="Levure"><Lignes lignes={f.recette.levures} vide="Aucune levure." /></Section></div>
      </div>
    </>
  );
}

export function OngletEmpatage({ f }: { f: FicheAffichee }) {
  const e = f.empatage;
  return (
    <>
      <Section titre="Départ"><Lignes lignes={e.depart} /></Section>
      <Section titre="Paliers"><Lignes lignes={e.paliers} vide="Aucun palier." /></Section>
      {e.sansMateriel ? (
        <p className="statut info">{MESSAGE_SANS_MATERIEL}</p>
      ) : (
        <>
          <Section titre="Volumes et températures"><Lignes lignes={e.volumes} /></Section>
          {e.cuves.map((c) => <p key={c} className={`statut ${c.includes("déborde") ? "mauvais" : "bon"}`} role="status">{c}</p>)}
        </>
      )}
    </>
  );
}

/** Le pH d'empâtage attendu, et l'eau de rinçage encore trop alcaline (prototype). */
export function PhAttendu({ w }: { w: NonNullable<FicheAffichee["eau"]> }) {
  return (
    <p className={`statut ${w.phJuste ? "bon" : "attente"}`} role="status">
      pH d’empâtage attendu : <b>{w.ph}</b> {w.phJuste ? "✓ entre 5,2 et 5,6" : "— hors de 5,2 à 5,6"}{w.rincageAlcalin && ` · ${w.rincageAlcalin}`}
    </p>
  );
}

/** Pourquoi le style reçoit ce profil d'eau (prototype), et la phrase des styles que le livre range dans deux rangées. */
export function PourquoiCeProfil({ w }: { w: NonNullable<FicheAffichee["eau"]> }) {
  return (
    <>
      <p>{w.style.pour} : <b>{w.style.rangee}</b>{w.style.raison}.</p>
      {w.style.deuxRangees && <p className="petit">{w.style.deuxRangees}</p>}
    </>
  );
}

/** Ce qu'il faut ajouter, eau d'empâtage et eau de rinçage, comme une liste de courses. */
export function Courses({ groupes }: { groupes: { titre: string; lignes: Ligne[] }[] }) {
  return (
    <div className="grille-courses">
      {groupes.map((a) => (
        <div key={a.titre} className="courses">
          <h3>{a.titre}</h3>
          {a.lignes.length ? (
            <ul>{a.lignes.map((l) => <li key={l.nom}><span className="quantite">{l.valeur}</span><span>{l.nom}</span></li>)}</ul>
          ) : <p className="petit">Rien à ajouter.</p>}
        </div>
      ))}
    </div>
  );
}

/**
 * `pourEcrire` : comment écrire la proposition du jour dans la recette (`pourEcrireLaProposition`) ; `pourReprendre` :
 * comment reprendre votre eau (`pourReprendreMonEau`) ; absents pour une recette archivée.
 */
export function OngletEau({ f, gout, pourEcrire, pourReprendre }: { f: FicheAffichee; gout?: React.ReactNode; pourEcrire?: string | undefined; pourReprendre?: string | undefined }) {
  const w = f.eau;
  if (!w) return <p className="vide carte">{f.sansEau ?? MESSAGES_SANS_EAU.grain}</p>;
  return (
    <>
      <p className="discret">{w.origine === "calcul"
        ? "Densitron calcule ce qu’il faut ajouter à votre eau pour qu’elle convienne au style."
        : "Les sels écrits dans la recette, et ce qu’ils donnent avec votre eau."}</p>
      <section className="carte pad reponse" aria-labelledby="titre-ajouter">
        <h2 id="titre-ajouter" className="souligne">À ajouter</h2>
        <Courses groupes={w.aAjouter} />
        <PhAttendu w={w} />
        {w.aucunProduit && <p className="discret">{w.aucunProduit}</p>}
      </section>
      {w.proposition && (
        <section className="carte pad" aria-labelledby="titre-proposition">
          <h2 id="titre-proposition" className="souligne">Pour votre eau, Densitron proposerait</h2>
          <p className={w.proposition.appuyee ? "statut attente" : "petit"}>{w.proposition.texte}</p>
          <Courses groupes={w.proposition.aAjouter} />
          <p className="petit">pH d’empâtage attendu : <b>{w.proposition.ph}</b>.{pourEcrire && ` ${pourEcrire}`}</p>
        </section>
      )}
      {w.remarques.map((r) => <p key={r} className="statut attente">{r}</p>)}
      {/* La recette garde l'eau de son fichier : la fiche le dit seulement (ticket n° 85). */}
      {w.autreEau && <p className="statut info">{w.autreEau}{pourReprendre && ` ${pourReprendre}`}</p>}
      <ol className="etapes">
        <li>
          <section className="carte pad">
            <h2>Votre eau</h2>
            <p><b>{w.depart.nom}</b> : eau {w.depart.durete}.</p>
            <p className="petit">{w.depart.source}</p>
            {w.depart.historique && (
              <details>
                <summary className="lien">Historique Hub’eau ({w.depart.historique.length} prélèvement{w.depart.historique.length > 1 ? "s" : ""})</summary>
                <HistoriqueEau historique={w.depart.historique} ions={w.depart.ions} />
              </details>
            )}
          </section>
        </li>
        <li>
          <section className="carte pad">
            <h2>Ce que demande le style</h2>
            <PourquoiCeProfil w={w} />
            <Lignes lignes={[...w.style.plages, { nom: "Acidifier", detail: "", valeur: w.style.acidifier }]} />
            <p className="petit">{w.style.source}</p>
            {gout}
          </section>
        </li>
        <li>
          <section className="carte pad">
            <h2>Vérifier l’eau obtenue</h2>
            <p className="petit">Eau d’empâtage après traitement, comparée aux plages du style. Les bicarbonates ne se visent pas : l’acide les ajuste pour tenir le pH.</p>
            {w.bilan && <p>{w.bilan}</p>}
            <RoueEau roue={w.roue} verification={w.verification} />
            <table className="eau">
              <thead><tr><th scope="col">mg/L</th><th scope="col">Votre eau</th><th scope="col">Traitée</th><th scope="col">Style</th></tr></thead>
              <tbody>
                {w.verification.map((v) => (
                  <tr key={v.ion}>
                    <th scope="row"><span aria-hidden="true" title={v.ion}>{v.symbole}</span><span className="masque">{v.ion}</span></th>
                    <td>{v.depart}</td>
                    <td className={v.etat}><b>{v.traitee}</b> <span className="petit">{v.etat === "ok" ? "✓" : v.etat === "limite" ? "limite" : "hors plage"}</span></td>
                    <td className="petit">{v.plage}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </li>
      </ol>
    </>
  );
}

function OngletFermentation({ f, ajout }: { f: FicheAffichee; ajout?: { libelle: string; surAppui: () => void } | undefined }) {
  return (
    <>
      <Section titre="Levure"><Lignes lignes={f.fermentation.levures} vide="Aucune levure." /></Section>
      <Section titre="Fermentation">
        <Lignes lignes={f.fermentation.etapes} vide="Aucune étape de fermentation." />
        {/* Un onglet vide propose d'en ajouter une (liste de relecture, 3 décembre 2026) : l'éditeur s'ouvre sur cet onglet. */}
        {f.fermentation.etapes.length === 0 && ajout && <div className="actions debut"><button type="button" className="bouton compact secondaire" onClick={ajout.surAppui}>{ajout.libelle}</button></div>}
      </Section>
      <Section titre="Volume"><Lignes lignes={f.fermentation.volumes} /></Section>
      {f.fermentation.carbonatation && <Section titre="Carbonatation"><Lignes lignes={[{ nom: "Gaz carbonique", detail: "", valeur: f.fermentation.carbonatation }]} /></Section>}
    </>
  );
}

export function FicheRecette({ recette, onglet, surOnglet, surRetour, surModifier, statut, surStatut, surTelecharger, surAlertes, envoi = null, surConflit, chemin, contexte: contexteRecu = {}, actions, rapport = null, surAjouterPropose }: Proprietes) {
  const contexte = useMemo(() => (rapport === null ? contexteRecu : { ...contexteRecu, rapport }), [contexteRecu, rapport]);
  const f = useMemo(() => preparerFiche(recette, contexte), [recette, contexte]);
  const alertes = useMemo(() => pointsDAttention(recette, contexte), [recette, contexte]);
  return (
    <article className="fiche">
      <nav className="entete-section seul-telephone">
        <button type="button" className="lien" onClick={surRetour}>‹ Recettes</button>
      </nav>
      <header className="entete-fiche">
        <div>
          <h1>{f.nom}{statut.version > 1 && <span className="discret"> v{statut.version}</span>}</h1>
          <p className="discret">{f.meta}</p>
          {envoi && !envoi.lien && <p className="etat-envoi"><span className={`badge ${envoi.niveau}`}>{envoi.texte}</span></p>}
        </div>
        <span className="actions-entete">
          <button type="button" className="bouton compact" onClick={statut.modifier.action === "version" ? () => surStatut("version") : surModifier}>{statut.modifier.libelle}</button>
          {actions}
        </span>
      </header>
      {envoi?.lien && (
        <p className="statut mauvais etat-envoi" role="status">
          {envoi.texte}{" "}
          {surConflit ? <button type="button" className="lien" onClick={surConflit}>{envoi.lien}</button> : envoi.lien}
        </p>
      )}
      <nav className="onglets" aria-label="Rubriques de la recette">
        {ONGLETS.map(([k, t]) => (
          <button key={k} type="button" aria-current={k === onglet ? "page" : undefined} onClick={() => surOnglet(k)}>{t}</button>
        ))}
      </nav>
      {onglet === "recette" && <OngletRecette f={f} statut={<CarteDuStatut c={statut} surStatut={surStatut} surTelecharger={surTelecharger} />} attention={<PointsDAttention alertes={alertes} surAlertes={surAlertes} surAjouter={surAjouterPropose} noteAjout={pourAjouterDepuisLaFiche(statut)} />} />}
      {onglet === "empatage" && <OngletEmpatage f={f} />}
      {onglet === "eau" && <OngletEau f={f} gout={f.eau ? <GoutVise w={f.eau} pourChanger={statut.statut === "archivee" ? undefined : statut.modifier.libelle} /> : undefined}
        pourEcrire={statut.statut === "archivee" ? undefined : pourEcrireLaProposition(statut.modifier)}
        pourReprendre={statut.statut === "archivee" ? undefined : pourReprendreMonEau(statut.modifier)} />}
      {onglet === "fermentation" && (
        <OngletFermentation f={f} ajout={statut.statut === "archivee" ? undefined : statut.modifier.action === "version"
          ? { libelle: `${statut.modifier.libelle} pour en ajouter une`, surAppui: () => surStatut("version") }
          : { libelle: "+ Ajouter une étape", surAppui: surModifier }} />
      )}
      {onglet === "notes" && (f.notes ? <p className="carte pad notes">{f.notes}</p> : <p className="vide carte">Aucune note.</p>)}
      {chemin && <p className="petit chemin-fichier">{chemin}</p>}
    </article>
  );
}
