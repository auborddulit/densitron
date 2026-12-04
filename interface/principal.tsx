// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Point d'entrée de l'interface : monte l'application dans la page. Dans un onglet ouvert par l'appli de bureau
// (relais local), garde d'abord le jeton et la connexion du fragment de l'adresse, puis l'efface.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Application } from "./Application.tsx";
import { accueillirRelais } from "./nextcloud/relais.ts";
import { garderConnexion, lireConnexion, stockageLocal } from "./recettes/depot.ts";
import { appliquerAccent, appliquerTheme, lireAccent, lireTheme, suivreLesBarres, themeDuTelephone } from "./apparence.ts";
import { reglerLesBarres } from "./nextcloud/transport.ts";

const s = stockageLocal();
// L'apparence de l'appareil avant le premier affichage : pas d'éclair clair avant un thème sombre choisi.
appliquerTheme(document.documentElement, lireTheme(s));
// Sur Android, les icônes des barres du système aussi, dès le lancement ; l'application prend ensuite le relais.
suivreLesBarres(lireTheme(s), themeDuTelephone(), (icones) => { void reglerLesBarres(icones); })();
appliquerAccent(document.documentElement, lireAccent(s));
if (accueillirRelais(s, window.location.hash, (c) => garderConnexion(s, c), lireConnexion(s))) {
  window.history.replaceState(null, "", window.location.pathname);
}

const racine = document.getElementById("racine");
if (!racine) throw new Error("La page n'a pas d'élément « racine ».");

createRoot(racine).render(
  <StrictMode>
    <Application />
  </StrictMode>,
);
