// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'écran du Nextcloud. Se connecter (prototype) : la page de connexion de Nextcloud s'ouvre dans le navigateur, double
// authentification comprise, et Densitron reçoit un mot de passe d'application, gardé dans le coffre du système
// (Login Flow v2, demande 6b). En secours, un mot de passe d'application saisi à la main. Une fois relié :
// synchroniser, se déconnecter. Dans un navigateur, le Nextcloud viendra avec le relais local.

import { useState } from "react";
import { Fenetre } from "../composants.tsx";
import { hoteDe, messageDuCoffre } from "../nextcloud/affichage.ts";
import { DOSSIER_PAR_DEFAUT } from "../nextcloud/connexion.ts";
import { morceauxDuChemin, type ContenuDossier } from "../nextcloud/dossiers.ts";
import type { Connexion } from "../recettes/depot.ts";
import { Attente, Logo } from "../Tourbillon.tsx";
import { ChoixDossier, nomDuDossier } from "./ChoixDossier.tsx";

interface Proprietes {
  dansLAppli: boolean;
  connexion: Connexion | null;
  pret: boolean;
  enCours: boolean;
  /** Une connexion par la page de Nextcloud attend dans le navigateur. */
  attente: boolean;
  /** Le mot de passe est dans le coffre du système (null : on ne sait pas encore). */
  garde: boolean | null;
  /** Ce que le coffre a répondu quand il n'a pas gardé le mot de passe ; null quand on ne le sait pas. */
  raisonCoffre: string | null;
  erreur: string | null;
  derniere: string;
  /** Tout ce qui attend d'être envoyé : recettes, matériels, réglages, suppressions. */
  aEnvoyer: number;
  /** Le même, en mots (« 2 recettes », « 3 changements »). */
  texteAEnvoyer: string;
  surRetour: () => void;
  surConnecterParNextcloud: (adresse: string) => void;
  /** Le compte est vérifié : il reste à choisir le dossier, en naviguant dans le Nextcloud (null sinon). */
  choixAFaire: { adresse: string; utilisateur: string } | null;
  lister: (dossier: string) => Promise<ContenuDossier>;
  creer: (parent: string, nom: string) => Promise<string>;
  surChoisirDossier: (dossier: string) => void;
  surAnnulerChoix: () => void;
  /** Changer de dossier une fois connecté : déplacer tout, ou utiliser un dossier qui contient déjà Densitron. */
  surChangerDeDossier: (dossier: string, maniere: "deplacer" | "rejoindre") => Promise<boolean>;
  surRenoncer: () => void;
  surConnecter: (c: Connexion, motDePasse: string) => Promise<boolean>;
  surSynchroniser: () => void;
  surDeconnecter: () => void;
}

const dossierAffiche = (d: string) => (d.trim() ? d.trim().replace(/^\/+|\/+$/g, "") : "racine du Nextcloud");

export function Nextcloud(p: Proprietes) {
  const { dansLAppli, connexion, pret, enCours, attente, garde, erreur, derniere, aEnvoyer } = p;
  const [adresse, setAdresse] = useState(connexion?.adresse ?? "https://");
  const [utilisateur, setUtilisateur] = useState(connexion?.utilisateur ?? "");
  const [motDePasse, setMotDePasse] = useState("");
  const [deconnexion, setDeconnexion] = useState(false);
  const [changer, setChanger] = useState(false);
  const [changement, setChangement] = useState(false);

  const parNextcloud = (ev: React.FormEvent) => {
    ev.preventDefault();
    p.surConnecterParNextcloud(connexion?.adresse ?? adresse);
  };
  const aLaMain = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const c = connexion ?? { adresse, utilisateur, dossier: "" };
    if (await p.surConnecter(c, motDePasse)) setMotDePasse("");
  };

  return (
    <section className="nextcloud">
      <nav className="entete-section seul-telephone">
        <button type="button" className="lien" onClick={p.surRetour}>‹ Recettes</button>
      </nav>
      {/* Rien n'est branché : le symbole au-dessus du nom, comme dans le prototype (ticket n° 56). */}
      {!connexion && !p.choixAFaire && <div className="logo-connexion"><Logo endroit="connexion" /></div>}
      <h1>Nextcloud</h1>
      {dansLAppli && p.choixAFaire ? (
        <section className="carte pad">
          <h2>Où ranger vos recettes ?</h2>
          <p className="discret">Connecté à {hoteDe(p.choixAFaire.adresse)} ({p.choixAFaire.utilisateur}). Ouvrez le dossier qui accueillera Densitron, ou créez-en un. Sur un deuxième appareil, choisissez le dossier où sont déjà vos recettes.</p>
          <ChoixDossier depart={DOSSIER_PAR_DEFAUT} lister={p.lister} creer={p.creer}>
            {(d, c) => (
              <>
                <p className="petit">{c.densitron.length ? `Densitron reprendra les recettes qui se trouvent dans ${nomDuDossier(d)}.` : `Densitron rangera dans ${nomDuDossier(d)} un dossier recettes, un dossier materiel et ses réglages.`}</p>
                <div className="actions">
                  <button type="button" className="bouton" onClick={() => p.surChoisirDossier(d)}>Choisir {d ? `« ${d.split("/").at(-1)} »` : "la racine"}</button>
                  <button type="button" className="bouton secondaire" onClick={p.surAnnulerChoix}>Annuler la connexion</button>
                </div>
              </>
            )}
          </ChoixDossier>
          {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
        </section>
      ) : !dansLAppli ? (
        <p className="carte pad">
          Le Nextcloud se branche dans l’appli, sur le téléphone et l’ordinateur. Dans un navigateur, il viendra avec le
          relais local ; d’ici là, les recettes restent dans ce navigateur, et chaque fiche télécharge son fichier.
        </p>
      ) : connexion && pret ? (
        <>
          <ul className="lignes carte">
            {/* Un nom de serveur, un compte ou un chemin peut être long : il se coupe, sans élargir l'écran (essais du 4 décembre 2026). */}
            <li className="valeur-longue"><span className="grand">Serveur</span><span className="valeur">{hoteDe(connexion.adresse)}</span></li>
            <li className="valeur-longue"><span className="grand">Compte</span><span className="valeur">{connexion.utilisateur}</span></li>
            <li>
              <span className="grand"><span>Dossier de Densitron</span><span className="chemin">{morceauxDuChemin(dossierAffiche(connexion.dossier)).map((m, i) => <span key={i}>{i > 0 && <wbr />}{m}</span>)}</span></span>
              <button type="button" className="bouton compact secondaire" onClick={() => setChanger(true)}>Changer</button>
            </li>
            <li><span className="grand">Mot de passe d’application</span><span className="valeur">{garde ? "dans le coffre du système" : "en mémoire"}</span></li>
            <li><span className="grand">Dernière synchronisation</span><span className="valeur">{derniere}</span></li>
            <li><span className="grand">À envoyer</span><span className="valeur">{aEnvoyer === 0 ? "rien" : p.texteAEnvoyer}</span></li>
          </ul>
          {messageDuCoffre(garde, p.raisonCoffre) && <p className="discret">{messageDuCoffre(garde, p.raisonCoffre)}</p>}
          {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
          <div className="actions debut">
            <button type="button" className="bouton" onClick={p.surSynchroniser} disabled={enCours}>Synchroniser maintenant</button>
            {enCours && <Attente texte="Synchronisation…" />}
          </div>
        </>
      ) : (
        <>
          <form className="carte pad" onSubmit={parNextcloud}>
            {connexion ? (
              <p>La connexion à {hoteDe(connexion.adresse)} est à refaire : le mot de passe d’application n’est pas dans le coffre de cet appareil.</p>
            ) : (
              <>
                <label className="champ">Adresse de votre Nextcloud
                  <input type="url" inputMode="url" autoComplete="url" value={adresse} onChange={(e) => setAdresse(e.target.value)} required />
                </label>
                <p className="petit">Après la connexion, vous choisirez le dossier de vos recettes en naviguant dans votre Nextcloud. Une recette = un fichier .beerjson, rangé par statut ; un autre logiciel peut les importer tels quels.</p>
              </>
            )}
            {attente ? (
              <>
                <p className="statut attente" role="status">
                  La page de connexion de Nextcloud est ouverte dans votre navigateur. Connectez-vous, puis revenez ici : la suite se fait seule.
                </p>
                <div className="actions debut">
                  <button type="submit" className="bouton secondaire">Rouvrir la page</button>
                  <button type="button" className="bouton secondaire" onClick={p.surRenoncer}>Annuler</button>
                </div>
              </>
            ) : (
              <button type="submit" className="bouton" disabled={enCours}>{enCours ? "Connexion…" : connexion ? "Se reconnecter avec Nextcloud" : "Se connecter avec Nextcloud"}</button>
            )}
            {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
            <p className="discret">
              Votre navigateur s’ouvre sur la page de connexion de Nextcloud, double authentification comprise. Densitron
              ne voit jamais votre mot de passe : il reçoit un mot de passe d’application, gardé dans le coffre du
              système, que vous pouvez révoquer dans Nextcloud.
            </p>
          </form>
          <details className="carte pad">
            <summary className="lien">Saisir un mot de passe d’application à la place</summary>
            <form onSubmit={aLaMain}>
              {!connexion && (
                <label className="champ">Compte
                  <input autoComplete="username" autoCapitalize="none" value={utilisateur} onChange={(e) => setUtilisateur(e.target.value)} required />
                </label>
              )}
              <label className="champ">Mot de passe d’application
                <input type="password" autoComplete="off" value={motDePasse} onChange={(e) => setMotDePasse(e.target.value)} required />
              </label>
              <button type="submit" className="bouton secondaire" disabled={enCours || attente}>Se connecter</button>
              <p className="discret">Créez-le dans Nextcloud, menu Paramètres personnels › Sécurité.</p>
            </form>
          </details>
        </>
      )}
      {dansLAppli && connexion && (
        <button type="button" className="lien danger-lien" onClick={() => setDeconnexion(true)}>Se déconnecter et effacer les recettes de cet appareil</button>
      )}
      {connexion && (
        <Fenetre ouverte={changer} titre="Changer de dossier" surFermer={() => setChanger(false)}>
          {changer && (
            <ChoixDossier depart={connexion.dossier} lister={p.lister} creer={p.creer}>
              {(d, c) => d === connexion.dossier ? (
                <div className="actions"><p className="petit">C’est le dossier actuel.</p><button type="button" className="bouton secondaire" onClick={() => setChanger(false)}>Fermer</button></div>
              ) : (
                <>
                  {c.densitron.length ? (
                    <p className="petit">Rien n’est déplacé : cet appareil prend les fichiers Densitron de {nomDuDossier(d)}, et ceux de {nomDuDossier(connexion.dossier)} restent où ils sont. C’est ce qu’il faut faire sur vos autres appareils, une fois les fichiers déplacés depuis le premier.</p>
                  ) : (
                    <p className="petit">Tout ce que Densitron range dans {nomDuDossier(connexion.dossier)} (recettes, matériel, réglages) part dans {nomDuDossier(d)}, sans rien recréer. Sur vos autres appareils, choisissez ensuite ce même dossier : d’ici là, ils ne trouvent plus les recettes.{aEnvoyer > 0 ? " Ce qui reste à envoyer part d’abord." : ""}</p>
                  )}
                  <div className="actions">
                    <button type="button" className="bouton" disabled={changement || enCours} onClick={() => {
                      setChangement(true);
                      void p.surChangerDeDossier(d, c.densitron.length ? "rejoindre" : "deplacer").then((ok) => { setChangement(false); if (ok) setChanger(false); });
                    }}>{changement ? "Un instant…" : c.densitron.length ? "Utiliser ce dossier" : "Déplacer les fichiers ici"}</button>
                    <button type="button" className="bouton secondaire" onClick={() => setChanger(false)}>Annuler</button>
                  </div>
                  {erreur && <p className="statut mauvais" role="alert">{erreur}</p>}
                </>
              )}
            </ChoixDossier>
          )}
        </Fenetre>
      )}
      <Fenetre ouverte={deconnexion} titre="Se déconnecter ?" surFermer={() => setDeconnexion(false)}>
        <p>
          Les recettes copiées sur cet appareil sont effacées, et le mot de passe d’application quitte le coffre. Elles restent sur le Nextcloud.
          {aEnvoyer > 0 && <b> Attention : des modifications n’ont pas encore été envoyées.</b>}
        </p>
        <div className="actions">
          <button type="button" className="bouton danger" onClick={() => { setDeconnexion(false); p.surDeconnecter(); }}>Se déconnecter</button>
          <button type="button" className="bouton secondaire" onClick={() => setDeconnexion(false)}>Annuler</button>
        </div>
      </Fenetre>
    </section>
  );
}
