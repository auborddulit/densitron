// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le logo et l'animation de chargement à l'écran (ticket n° 56). Les dessins sont les fichiers du kit, livrés avec la
// page et lus par logo.ts ; la taille, la version du symbole et l'animation se décident dans logo.ts et chargement.ts.
// Le symbole est taupe par les jetons de la marque (--dn-brand-symbol), le nom noir sur fond clair et blanc sur fond
// sombre : jamais la couleur d'accent. Une attente s'annonce aux lecteurs d'écran (role="status") ; les bulles leur
// sont cachées.

/// <reference types="vite/client" />

import { useLayoutEffect, useRef } from "react";
import { BULLES_ECHAPPEES, GRAND, PETIT, lancerTourbillon } from "./chargement.ts";
import { CADRES, ENDROITS, lireDessin, versionA, type Dessin, type Dessins, type Groupe, type NomEndroit } from "./logo.ts";
import detaille from "../docs/densitron-logo-kit/symbole/densitron-symbol-light.svg?raw";
import petit from "../docs/densitron-logo-kit/symbole/densitron-symbol-small-light.svg?raw";
import vertical from "../docs/densitron-logo-kit/logos/densitron-vertical-light.svg?raw";
import horizontal from "../docs/densitron-logo-kit/logos/densitron-horizontal-light.svg?raw";

const DESSINS: Dessins = { detaille: lireDessin(detaille), petit: lireDessin(petit), vertical: lireDessin(vertical), horizontal: lireDessin(horizontal) };

const dimensions = (viewBox: string) => { const [, , l = 1, h = 1] = viewBox.split(/\s+/).map(Number); return { l, h }; };

function Bulles({ groupe, className }: { groupe: Groupe; className?: string }) {
  return (
    <g className={className} transform={groupe.transform ?? undefined}>
      {groupe.cercles.map((c, i) => <circle key={i} cx={c.cx} cy={c.cy} r={c.r} />)}
      {groupe.chemins.map((d, i) => <path key={i} d={d} />)}
    </g>
  );
}

/** « Réduire les animations » est-il demandé dans le système ? */
const mouvementReduit = (): MediaQueryList | null => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null);

/** Le symbole seul : fixe, ou qui tourne pendant une attente. Caché aux lecteurs d'écran. */
function Symbole({ endroit }: { endroit: NomEndroit }) {
  const e = ENDROITS[endroit];
  const version = versionA(e);
  const dessin: Dessin = DESSINS[version];
  const { l, h } = dimensions(CADRES[version]);
  const ref = useRef<SVGSVGElement>(null);
  const anime = ENDROITS[endroit].anime;
  useLayoutEffect(() => {
    const svg = ref.current;
    if (!anime || !svg) return;
    const bulles = [...svg.querySelectorAll("circle")];
    const requete = mouvementReduit();
    let arreter = () => {};
    const demarrer = () => {
      arreter();
      arreter = lancerTourbillon({
        cercles: dessin.symbole.cercles,
        echappees: version === "detaille" ? BULLES_ECHAPPEES : 0,
        parametres: version === "detaille" ? GRAND : PETIT,
        reduit: requete?.matches ?? false,
        // Comme dans le kit : la position et le rayon changent directement, sans transformation CSS.
        poser: (cercles) => cercles.forEach((c, i) => {
          const b = bulles[i];
          if (!b) return;
          b.setAttribute("cx", String(c.cx)); b.setAttribute("cy", String(c.cy)); b.setAttribute("r", String(c.r));
        }),
        demanderImage: (f) => window.requestAnimationFrame(f),
        annulerImage: (id) => window.cancelAnimationFrame(id),
      });
    };
    demarrer();
    requete?.addEventListener("change", demarrer);
    return () => { requete?.removeEventListener("change", demarrer); arreter(); };
  }, [anime, dessin, version]);
  return (
    <svg ref={ref} className={`tourbillon${anime ? " anime" : ""}`} viewBox={CADRES[version]} width={(e.px * l) / h} height={e.px} aria-hidden="true" focusable="false">
      <Bulles groupe={dessin.symbole} />
    </svg>
  );
}

/** Le logo à un endroit de l'appli : le symbole seul, ou le symbole et le nom (vertical, horizontal). */
export function Logo({ endroit }: { endroit: NomEndroit }) {
  const e = ENDROITS[endroit];
  if (e.sorte === "symbole") return <Symbole endroit={endroit} />;
  const d = DESSINS[e.sorte];
  const { l, h } = dimensions(d.viewBox);
  return (
    <svg className="logo" viewBox={d.viewBox} width={e.px} height={(e.px * h) / l} role="img" aria-label="Densitron">
      <Bulles groupe={d.symbole} className="logo-symbole" />
      {d.nom && <Bulles groupe={d.nom} className="logo-nom" />}
    </svg>
  );
}

/** La grande animation : « Ça tourbillonne… », et la ligne qui dit ce qui se lit. */
export function Chargement({ ligne }: { ligne: string }) {
  return (
    <div className="chargement" role="status" aria-live="polite">
      <Logo endroit="chargement" />
      <span className="legende">Ça tourbillonne<i>.</i><i>.</i><i>.</i></span>
      <span className="petit">{ligne}</span>
    </div>
  );
}

/** L'indicateur compact d'une attente courte, dans une ligne : la version petite taille, et ce qu'on attend. */
export function Attente({ texte }: { texte: string }) {
  return <p className="attente-compacte" role="status"><Logo endroit="indicateur" /><span>{texte}</span></p>;
}
