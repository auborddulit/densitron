// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les composants communs des écrans : le champ de nombre (virgule ou point, saisie jamais vidée), la fenêtre de
// dialogue et la liste des points d'attention.

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AjoutPropose, Alerte, Niveau } from "./recettes/alertes.ts";
import { regleDe } from "./recettes/alertes.ts";
import { formaterSaisie, lireNombreEntre } from "./recettes/saisie.ts";

// ── Champ de nombre ───────────────────────────────────────────────────────────────────────────────────────────────
interface ProprietesNombre {
  etiquette: string;
  valeur: number | null;
  decimales: number;
  min?: number;
  max?: number;
  surValeur: (v: number) => void;
  /** Unité affichée après le champ, dans une ligne compacte. */
  unite?: string;
  /** Ligne compacte : l'étiquette n'est lue que par les lecteurs d'écran. */
  compact?: boolean;
  className?: string;
}

/**
 * Un champ de nombre. Ce qui est tapé reste tel quel : une saisie qui ne se lit pas, ou hors bornes, est signalée
 * (bordure rouge, aria-invalid) et n'est pas appliquée ; elle n'est jamais vidée.
 */
export function ChampNombre({ etiquette, valeur, decimales, min = 0, max = 1e6, surValeur, unite, compact = false, className }: ProprietesNombre) {
  const [texte, setTexte] = useState(valeur === null ? "" : formaterSaisie(valeur, decimales));
  const [invalide, setInvalide] = useState(false);
  const focus = useRef(false);
  useEffect(() => {
    if (!focus.current) { setTexte(valeur === null ? "" : formaterSaisie(valeur, decimales)); setInvalide(false); }
  }, [valeur, decimales]);
  const champ = (
    <input
      inputMode="decimal"
      autoComplete="off"
      value={texte}
      aria-invalid={invalide || undefined}
      {...(compact ? { "aria-label": etiquette } : {})}
      onFocus={() => { focus.current = true; }}
      onBlur={() => { focus.current = false; if (!invalide && valeur !== null) setTexte(formaterSaisie(valeur, decimales)); }}
      onChange={(e) => {
        setTexte(e.target.value);
        const v = lireNombreEntre(e.target.value, min, max);
        setInvalide(v === null);
        if (v !== null) surValeur(v);
      }}
    />
  );
  return compact
    ? <label className={`qte ${className ?? ""}`}>{champ}{unite && <span>{unite}</span>}</label>
    : <label className={`champ ${className ?? ""}`}>{etiquette}{champ}</label>;
}

// ── Fenêtre de dialogue ───────────────────────────────────────────────────────────────────────────────────────────
interface ProprietesFenetre { ouverte: boolean; titre: string; surFermer: () => void; children: ReactNode }

/** Une fenêtre de dialogue (élément <dialog> natif) : Échap la ferme, le focus y reste tant qu'elle est ouverte. */
/** Le navigateur sait-il poser un élément dans la couche du dessus (popover) ? */
const avecCoucheDuDessus = (): boolean => typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function";

/**
 * L'annonce du bas de l'écran. Une fenêtre ouverte (dialog) passe au-dessus de toute la page, quel que soit son
 * z-index : l'annonce se pose donc elle aussi dans la couche du dessus, et s'y remet à chaque texte nouveau, pour
 * rester au-dessus d'une fenêtre ouverte entre-temps. Sans cette couche (vieux navigateur), elle reste dans la page.
 *
 * Une annonce peut porter un bouton (« Annuler », après avoir retiré un ingrédient : ticket n° 31) : il s'emploie tant
 * qu'elle est affichée, et la ferme.
 */
export interface ActionAnnonce { libelle: string; faire: () => void }
export type Annoncer = (texte: string, alerte?: boolean, action?: ActionAnnonce) => void;

export function Annonce({ texte, alerte, action, surFermer }: { texte: string | null; alerte: boolean; action?: ActionAnnonce | undefined; surFermer?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const couche = avecCoucheDuDessus();
  useEffect(() => {
    const el = ref.current;
    if (!el || !couche) return;
    try {
      if (el.matches(":popover-open")) el.hidePopover();
      if (texte) el.showPopover();
    } catch {
      // L'élément n'est plus dans la page : rien à montrer.
    }
  }, [texte, alerte, couche]);
  return (
    <div ref={ref} popover={couche ? "manual" : undefined} className={`annonce${alerte ? " alerte" : ""}`} role={alerte ? "alert" : "status"} aria-live="polite">
      {texte}
      {texte && action && <button type="button" className="action-annonce" onClick={() => { surFermer?.(); action.faire(); }}>{action.libelle}</button>}
    </div>
  );
}

export function Fenetre({ ouverte, titre, surFermer, children }: ProprietesFenetre) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (ouverte && !d.open) d.showModal();
    if (!ouverte && d.open) d.close();
  }, [ouverte]);
  return (
    <dialog ref={ref} className="fenetre" aria-labelledby={id} onClose={() => ouverte && surFermer()}>
      {ouverte && (<><h2 id={id}>{titre}</h2>{children}</>)}
    </dialog>
  );
}

// ── Points d'attention ────────────────────────────────────────────────────────────────────────────────────────────
export const MOT_DU_NIVEAU: Record<Niveau, string> = { mauvais: "À corriger", attente: "À vérifier", info: "Signalement" };

/**
 * La liste des points d'attention ; chacun s'ouvre sur son explication. Une alerte qui propose un ajout (les balles de
 * riz, ticket n° 104) porte le bouton « Ajouter » quand l'écran sait le faire (`surAjouter`) ; `noteAjout` dit alors ce
 * que fait le bouton (depuis la fiche : il ouvre l'éditeur).
 */
export function ListeAlertes({ alertes, surAjouter, noteAjout }: { alertes: Alerte[]; surAjouter?: ((a: AjoutPropose) => void) | undefined; noteAjout?: string | undefined }) {
  const [ouverte, setOuverte] = useState<Alerte | null>(null);
  if (alertes.length === 0) return <p className="statut bon" role="status">Rien à signaler.</p>;
  const regle = ouverte ? regleDe(ouverte.regle) : undefined;
  return (
    <>
      <ul className="carte alertes">
        {alertes.map((a, i) => (
          <li key={`${a.regle}-${a.sujet ?? ""}-${i}`}>
            <button type="button" className="alerte" onClick={() => setOuverte(a)}>
              <span className={`badge ${a.niveau}`}>{a.etiquette ?? MOT_DU_NIVEAU[a.niveau]}</span>
              <span className="texte"><b>{a.titre}</b><span className="petit">{a.detail}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <Fenetre ouverte={ouverte !== null} titre={ouverte?.titre ?? ""} surFermer={() => setOuverte(null)}>
        {ouverte && (
          <>
            <p>{ouverte.detail}</p>
            {ouverte.conseil && <p><b>Piste :</b> {ouverte.conseil}</p>}
            {regle && <p className="discret">{regle.explication}</p>}
            {ouverte.ajout && surAjouter && noteAjout && <p className="petit">{noteAjout}</p>}
            <div className="actions">
              {ouverte.ajout && surAjouter && (
                <button type="button" className="bouton" onClick={() => { const a = ouverte.ajout!; setOuverte(null); surAjouter(a); }}>Ajouter</button>
              )}
              <button type="button" className="bouton secondaire" onClick={() => setOuverte(null)}>Fermer</button>
            </div>
          </>
        )}
      </Fenetre>
    </>
  );
}
