// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Réglages › À propos (décidé le 4 décembre 2026) : la version, la licence et l'absence de garantie, ce que l'appli
// reprend d'autres projets, et le texte des licences. Ce qu'elle dit est dans interface/a-propos.ts ; les textes des
// licences sont ceux des fichiers du dépôt, livrés avec la page. Les bibliothèques Rust de la coquille et leurs
// licences viennent d'un fichier fabriqué (npm run mentions). Aucun lien : rien ne s'ouvre hors de l'appli.

/// <reference types="vite/client" />

import agpl from "../../LICENSE?raw";
import mit from "../../moteur/LICENCE-MIT?raw";
import { AUTEURS, AVIS, CODE_SOURCE, COQUILLE, LICENCE, MENTIONS_COQUILLE, REPRISES, SOURCES, SUITE_COQUILLE, TITRE_COQUILLE, VERSION, ligneDeBibliotheque, paragraphes, titreDeLicence } from "../a-propos.ts";
import ofl from "../polices/OFL.txt?raw";
import { Logo } from "../Tourbillon.tsx";
import gpl from "../recettes/LICENCE-CATALOGUE-GPL-3.0.txt?raw";

const TEXTES: { titre: string; note?: string; texte: string }[] = [
  { titre: "AGPL, version 3 : Densitron", texte: agpl },
  { titre: "MIT : Werb, BeerJSON, BeerProto, ajv, React", note: "Le texte est celui de Werb. BeerJSON, BeerProto, ajv et React portent le même, chacun sous sa ligne de copyright, écrite plus haut.", texte: mit },
  { titre: "GPL, version 3 : le catalogue de Brewtarget", texte: gpl },
  { titre: "SIL Open Font License 1.1 : la police", texte: ofl },
];

export function APropos({ surRetour }: { surRetour: () => void }) {
  return (
    <section className="a-propos">
      <nav className="entete-section">
        <button type="button" className="lien" onClick={surRetour}>‹ Réglages</button>
      </nav>
      <h1>À propos</h1>

      <section>
        {/* En tête, le logo horizontal : le symbole et le nom, tels que le kit les dessine (ticket n° 56). */}
        <Logo endroit="aPropos" />
        <div className="carte pad">
          <p><b>Densitron {VERSION}</b> · générateur de BeerJSON</p>
          <p className="petit">{AUTEURS} · licence {LICENCE}</p>
          {AVIS.map((p) => <p key={p}>{p}</p>)}
          <p>{CODE_SOURCE}</p>
        </div>
      </section>

      <section>
        <h2 className="souligne">Ce que l’appli reprend</h2>
        <ul className="lignes carte">
          {REPRISES.map((r) => (
            <li key={r.origine}>
              <span className="grand"><span>{r.quoi}</span><span className="petit">{r.origine}</span><span className="petit">{r.auteur} · licence {r.licence}</span></span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="souligne">Bibliothèques de l’appli</h2>
        <ul className="lignes carte">
          {COQUILLE.map((b) => (
            <li key={b.nom}>
              <span className="grand"><span>{b.nom}</span><span className="petit">{b.role} · licence {b.licence}</span></span>
            </li>
          ))}
        </ul>
        <p className="petit">{SUITE_COQUILLE}</p>
        {/* Repliée : plus de cinq cents lignes. Chaque licence a son groupe, et son texte une seule fois. */}
        <details className="carte pad texte-licence">
          <summary className="lien">{TITRE_COQUILLE}</summary>
          {MENTIONS_COQUILLE.map((l) => (
            <div key={l.id} className="groupe-licence">
              <h3>{titreDeLicence(l)}</h3>
              <ul>
                {l.bibliotheques.map((b) => {
                  const ligne = ligneDeBibliotheque(b, l.id);
                  return <li key={`${b.nom} ${b.version}`}><span>{b.nom} {b.version}</span>{ligne && <span className="petit">{ligne}</span>}</li>;
                })}
              </ul>
              <details className="texte-licence">
                <summary className="lien">Texte de la licence {l.id}</summary>
                {paragraphes(l.texte).map((p, i) => <p key={i} className="petit" lang="en">{p}</p>)}
              </details>
            </div>
          ))}
        </details>
      </section>

      <section>
        <h2 className="souligne">Sources</h2>
        <ul className="lignes carte">
          {SOURCES.map((s) => (
            <li key={s.quoi}>
              <span className="grand"><span>{s.quoi}</span><span className="petit">{s.texte}</span></span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="souligne">Textes des licences</h2>
        {TEXTES.map((t) => (
          <details key={t.titre} className="carte pad texte-licence">
            <summary className="lien">{t.titre}</summary>
            {t.note && <p className="petit">{t.note}</p>}
            {paragraphes(t.texte).map((p, i) => <p key={i} className="petit" lang="en">{p}</p>)}
          </details>
        ))}
        <p className="petit">La CC BY-SA 4.0, pour la part du catalogue venue de beer-analytics.com, se lit sur creativecommons.org/licenses/by-sa/4.0. Les licences des bibliothèques de la coquille sont plus haut, avec elles.</p>
      </section>
    </section>
  );
}
