// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'application : la liste des recettes, la fiche de celle qu'on ouvre, son éditeur et le choix d'un ingrédient.
// Sur un grand écran (900 px et plus), la liste reste toujours à gauche, et l'écran prend toute la largeur restante ;
// sans recette ouverte, il invite à en choisir une. Les adresses vivent dans l'historique du navigateur
// (voir navigation.ts).
//
// Une recette se modifie dans un brouillon, gardé en mémoire ; « Enregistrer » vérifie le fichier par le schéma
// BeerJSON, puis le range dans l'arborescence de l'appareil (recettes/depot.ts) jusqu'à l'arrivée du Nextcloud. Le
// statut d'une recette est son dossier (recettes/fichiers.ts) : en production ou archivée, elle ne se modifie plus,
// et ses changements vont dans une nouvelle version, en test.
//
// Relié au Nextcloud (demandes 6a et 6b), l'appareil synchronise au lancement (le mot de passe revient du coffre),
// après chaque enregistrement ou changement de statut, au retour du réseau, et à la demande (nextcloud/synchro.ts) ;
// le matériel et les réglages suivent (nextcloud/documents.ts, étape 7). Les réglages forment le contexte de tous les
// calculs (recettes/reglages.ts) : méthodes, unités, produits, votre eau, alertes, matériel. Quitter l'éditeur avec des modifications,
// par « Annuler », par le bouton « retour » d'Android ou en ouvrant une autre recette dans la liste, demande d'abord
// si on les abandonne.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { appliquerAccent, appliquerTheme, garderAccent, garderTheme, lireAccent, lireTheme, suivreLesBarres, themeDuTelephone, type Accent, type Theme } from "./apparence.ts";
import { avecSousFauxFond, CHEMIN_REGLAGES, DOSSIER_MATERIEL, ecrireDocument, supprimerDocument, synchroniserDocuments, type EtatDocuments, type MagasinDocuments, type OptionsDocuments } from "./nextcloud/documents.ts";
import { ActionsRecette } from "./pages/ActionsRecette.tsx";
import { Alertes } from "./pages/Alertes.tsx";
import { APropos } from "./pages/APropos.tsx";
import { Materiel } from "./pages/Materiel.tsx";
import { Reglages, type MaterielListe } from "./pages/Reglages.tsx";
import { REGLES, regleActive, type AjoutPropose } from "./recettes/alertes.ts";
import { formaterLitres, formaterNombre } from "./recettes/fiche.ts";
import { cheminDuMateriel, ecrireMateriel, lireFichierMateriel, lireMateriel, texteDuMateriel, type ParametresMateriel } from "./recettes/materiel.ts";
import { mettreALEchelle, sansProfilVise } from "./recettes/partage.ts";
import { ingredientsUtilises } from "./recettes/choix.ts";
import {
  changerFournisseur, changerReglage, changerRegle, contexteDesReglages, lireReglagesDuTexte, texteDesReglages, volumeSousFauxFondDe, type CleReglage, type CleSimple, type ListeDeFournisseurs, type ReglageRegle, type Reglages as LesReglages,
} from "./recettes/reglages.ts";
import { Annonce, Fenetre, ListeAlertes, type ActionAnnonce } from "./composants.tsx";
import { LISTE, lireAdresse, maniereDAller, pasDeSortieDeLEdition, quitteLEdition, type Adresse, type Onglet, type QuoiAjouter } from "./navigation.ts";
import { ceQuiAttend, datesDuConflit, hoteDe, indicateurDeSynchro, questionDisparues, questionMaterielsDisparus, resumeSynchro, texteAEnvoyer } from "./nextcloud/affichage.ts";
import { PremiereLecture, texteDeLecture } from "./chargement.ts";
import { Chargement, Logo } from "./Tourbillon.tsx";
import { attendreLaConnexion, dateDuJour, Tentatives, depuis as depuisLe, dossierNet, nomDeLAppareil, verifierCompte } from "./nextcloud/connexion.ts";
import { creerDossier, deplacerDensitron, listerDossier } from "./nextcloud/dossiers.ts";
import { accorder } from "./nextcloud/connexion-commune.ts";
import { annoncesDEnregistrement, cheminDuFichier, etatDEnvoi, suiteDeLEnvoi } from "./nextcloud/envoi.ts";
import {
  attendEnvoi, dateDeLaRecette, datesGardees, noterEnregistrement, renommerDansLEtat, resoudreConflit, supprimerDansLEtat, synchroniser,
  type ChoixConflit, type EtatSynchro, type Magasin, type OptionsSynchro,
} from "./nextcloud/synchro.ts";
import {
  annulerConnexion, attendreConnexion, configurerPasserelle, dansLAppli, ErreurNextcloud, oublierPasserelle, ouvrirConnexion, ouvrirDansLeNavigateur, relaisDisponible, reprendrePasserelle, bureauChoisir, bureauMode, bureauQuitter, garderConnexionCommune, lireConnexionCommune,
  reglerLesBarres, transportAppli, type CodeErreur,
} from "./nextcloud/transport.ts";
import { ChoixIngredient } from "./pages/ChoixIngredient.tsx";
import { Conflit } from "./pages/Conflit.tsx";
import { ComparerVersions } from "./pages/ComparerVersions.tsx";
import { peutComparer, versionsDeLaFamille, versionsParDefaut } from "./recettes/versions.ts";
import { Nextcloud } from "./pages/Nextcloud.tsx";
import { Editeur } from "./pages/Editeur.tsx";
import { FicheRecette } from "./pages/FicheRecette.tsx";
import { ListeRecettes } from "./pages/ListeRecettes.tsx";
import type { RecetteBeerJson } from "./recettes/beerjson.ts";
import { alertesDe } from "./recettes/alertes.ts";
import { ajoutDeBallesDeRiz } from "./recettes/editeur.ts";
import { analyserRecette, type Contexte } from "./recettes/analyse.ts";
import {
  effacerLAppareil, garderArborescence, garderConnexion, garderDocuments, garderReglages, garderSynchro, lireArborescence, lireConnexion, lireDocuments, lireReglages, lireSynchro, renommerReglages,
  sansExemplesIntacts, stockageLocal, type Connexion,
} from "./recettes/depot.ts";
import { copierRecette, memeRecette, recetteVide, type Modification } from "./recettes/edition.ts";
import { recettesExemples } from "./recettes/exemples.ts";
import {
  carteStatut, changerStatut, enProductionDansLaFamille, familleEtVersion, fichierDeLaVersionSuivante, modifiable, nouveauFichier, renommage,
  STATUTS, texteDuFichier, verifierAvantEnregistrement, type ActionStatut, type FichierRecette, type Statut,
} from "./recettes/fichiers.ts";
import { contexteEau, finaliserEau, reglagesParDefaut, type ReglagesEau } from "./recettes/reglages-eau.ts";
import { creeUneVersion } from "./recettes/nouvelle-version.ts";
import { diversEnUnitesDeLAppli } from "./recettes/unites.ts";
import { NouvelleVersion } from "./pages/NouvelleVersion.tsx";
import type { Badge } from "./recettes/liste.ts";
import { telecharger } from "./telecharger.ts";

/**
 * Une recette en cours de modification : où elle en est, d'où elle est partie, ses réglages de l'eau, et, pour un
 * fichier qui n'existe pas encore, le statut où il naîtra (brouillon, ou test pour une nouvelle version).
 */
interface Brouillon {
  depart: RecetteBeerJson; recette: RecetteBeerJson; nouvelle: boolean; statut: Statut; reglages: ReglagesEau; reglagesDepart: ReglagesEau;
  /** Le fichier de la version d'où part une nouvelle version. */
  origine?: string;
}

const versionDe = (fichier: string) => familleEtVersion(fichier).version;

/** L'état de l'appareil au lancement : son arborescence, et ce qu'il sait du Nextcloud. */
function etatInitial(): EtatSynchro {
  const s = stockageLocal();
  const sy = lireSynchro(s);
  return { fichiers: lireArborescence(s, recettesExemples), suivis: sy?.suivis ?? {}, conflits: sy?.conflits ?? [], supprimes: sy?.supprimes ?? [] };
}

export function Application() {
  const [adresse, setAdresse] = useState<Adresse>(() => lireAdresse(window.history.state));
  const [etat, setEtat] = useState<EtatSynchro>(etatInitial);
  const etatRef = useRef(etat);
  const fichiers = etat.fichiers;
  /** Garde l'état sur l'appareil, puis l'affiche. Rend faux si le stockage refuse ; l'état ne change alors pas. */
  const ecrireEtat = (nouvel: EtatSynchro, memeSiRefuse = false): boolean => {
    const s = stockageLocal();
    const garde = garderArborescence(s, nouvel.fichiers) && garderSynchro(s, nouvel);
    if (!garde && !memeSiRefuse) return false;
    etatRef.current = nouvel;
    setEtat(nouvel);
    return garde;
  };

  // ── Le Nextcloud ──
  const [connexion, setConnexion] = useState<Connexion | null>(() => lireConnexion(stockageLocal()));
  /** Vrai quand la passerelle a le mot de passe d'application : repris du coffre, reçu de Nextcloud, ou saisi. */
  const [pret, setPret] = useState(false);
  /** Le mot de passe est-il dans le coffre du système ? null tant qu'on ne sait pas. */
  const [garde, setGarde] = useState<boolean | null>(null);
  // Ce que le coffre a répondu quand il n'a pas gardé le mot de passe (connexion par Nextcloud).
  const [raisonCoffre, setRaisonCoffre] = useState<string | null>(null);
  /** Une connexion par la page de Nextcloud attend dans le navigateur. */
  const [attente, setAttente] = useState(false);
  /** Le compte est vérifié, le dossier reste à choisir (première connexion de cet appareil). */
  const [choixAFaire, setChoixAFaire] = useState<{ nette: Connexion; garde: boolean } | null>(null);
  const tentatives = useRef(new Tentatives()).current;
  /**
   * La grande animation (ticket n° 56) : seulement pendant la première lecture des recettes après la connexion, et
   * seulement si elle dure plus d'une demi-seconde (chargement.ts).
   */
  const [chargement, setChargement] = useState(false);
  const [premiereLecture] = useState(() => new PremiereLecture(setChargement));
  const [sync, setSync] = useState<{ enCours: boolean; erreur: { code: CodeErreur; message: string } | null; derniere: number | null }>({ enCours: false, erreur: null, derniere: null });
  const [maintenant, setMaintenant] = useState(() => Date.now());
  const connexionRef = useRef(connexion);
  const pretRef = useRef(pret);
  connexionRef.current = connexion;
  pretRef.current = pret;
  const enCoursRef = useRef(false);
  const encoreRef = useRef(false);
  /** La recette qui vient d'être enregistrée, et l'annonce à faire quand elle sera arrivée sur le Nextcloud (ticket n° 54). */
  const envoiAttendu = useRef<{ fichier: string; annonce: string } | null>(null);
  /** Le stockage de l'appareil a refusé une écriture pendant la synchronisation en cours (plein, interdit). */
  const stockageRefuse = useRef(false);
  const magasin: Magasin = { lire: () => etatRef.current, modifier: (f) => { if (!ecrireEtat(f(etatRef.current), true)) stockageRefuse.current = true; } };
  /** Des recettes disparues du Nextcloud en masse (leurs fichiers) : la question est posée, rien n'est retiré. */
  const [disparues, setDisparues] = useState<string[] | null>(null);
  /** Les recettes pour lesquelles on a répondu « Plus tard » : la question ne revient que si la liste change. */
  const disparuesRemises = useRef("");
  /** Ce qu'une synchronisation demandée pendant qu'une autre tourne devra faire des recettes et des matériels disparus. */
  const disparuesEnAttente = useRef<Reponses | undefined>(undefined);
  /** Des matériels disparus du Nextcloud en masse (leurs chemins) : même question, posée après celle des recettes. */
  const [materielsDisparus, setMaterielsDisparus] = useState<string[] | null>(null);
  const materielsRemis = useRef("");
  const options = () => ({ dossier: connexionRef.current?.dossier ?? "", appareil: nomDeLAppareil(), aujourdhui: dateDuJour() });
  const erreurDe = (e: unknown) => (e instanceof ErreurNextcloud ? { code: e.code, message: e.message } : { code: "serveur" as const, message: String(e) });
  const [reglagesGardes, setReglagesGardes] = useState(() => lireReglages(stockageLocal()));
  const reglagesDe = (fichier: string, r: RecetteBeerJson): ReglagesEau => reglagesGardes[fichier]?.eau ?? reglagesParDefaut(r);
  const [brouillons, setBrouillons] = useState<Record<string, Brouillon>>({});
  /** La question « Abandonner les modifications ? » : la recette en cours, et l'écran où aller ensuite, s'il y en a un. */
  const [abandon, setAbandon] = useState<{ fichier: string; puis?: Adresse } | null>(null);
  const [annonce, setAnnonce] = useState<{ texte: string; alerte: boolean; action?: ActionAnnonce | undefined } | null>(null);
  /** « Général » de l'éditeur, déplié ou replié à la main : gardé le temps d'une édition, oublié en la quittant. */
  const [general, setGeneral] = useState<{ fichier: string; deplie: boolean } | null>(null);
  /** Les questions sur le statut : recette figée (« créer la version suivante ? »), passage en production, archivage. */
  const [question, setQuestion] = useState<{ fichier: string; quoi: "figee" | "production" | "archivee" } | null>(null);
  /** La fenêtre « Enregistrer la version 4 ? » : le fichier de la nouvelle version qui attend d'être confirmée. */
  const [aConfirmer, setAConfirmer] = useState<string | null>(null);
  const recettes = fichiers;

  // ── Les réglages et le matériel (étape 7) : des documents gardés sur l'appareil et synchronisés avec le Nextcloud ──
  const [docs, setDocs] = useState<EtatDocuments>(() => lireDocuments(stockageLocal()));
  const docsRef = useRef(docs);
  const ecrireDocs = (nouveaux: EtatDocuments): boolean => {
    const garde = garderDocuments(stockageLocal(), nouveaux);
    docsRef.current = nouveaux;
    setDocs(nouveaux);
    return garde;
  };
  const magasinDocs: MagasinDocuments = { lire: () => docsRef.current, modifier: (f) => { if (!ecrireDocs(f(docsRef.current))) stockageRefuse.current = true; } };
  const reglages = useMemo(() => lireReglagesDuTexte(docs.textes[CHEMIN_REGLAGES] ?? null), [docs]);
  const materiels = useMemo(() => Object.entries(docs.textes)
    .filter(([c]) => c.startsWith(DOSSIER_MATERIEL))
    .flatMap(([chemin, texte]) => { const m = lireFichierMateriel(texte); return m ? [{ chemin, materiel: m }] : []; })
    .sort((a, b) => a.materiel.name.localeCompare(b.materiel.name, "fr")), [docs]);
  const contexte = useMemo(() => contexteDesReglages(reglages, materiels.map((m) => m.materiel), materiels.map((m) => m.chemin)), [reglages, materiels]);
  const [accent, setAccent] = useState<Accent>(() => lireAccent(stockageLocal()));
  const [theme, setTheme] = useState<Theme>(() => lireTheme(stockageLocal()));
  /** Le relais local tourne (appli de bureau) : « Ouvrir dans le navigateur ». */
  const [relais, setRelais] = useState(false);
  useEffect(() => { void relaisDisponible().then(setRelais); }, []);
  /** Sur l'ordinateur : l'appli s'ouvre dans le navigateur ou dans une fenêtre (null ailleurs). */
  const [bureau, setBureau] = useState<"onglet" | "fenetre" | null>(null);
  useEffect(() => { void bureauMode().then(setBureau); }, []);
  const choisirBureau = async (m: "onglet" | "fenetre") => {
    try {
      await bureauChoisir(m);
      setBureau(m);
      annoncer(m === "onglet" ? "Au prochain lancement, Densitron s’ouvrira dans le navigateur." : "Au prochain lancement, Densitron s’ouvrira dans une fenêtre.");
    } catch (e) {
      annoncer(erreurDe(e).message, true);
    }
  };
  const quitterLeBureau = async () => {
    if (relais || bureau) { await synchroniserMaintenant(); }
    try { await bureauQuitter(); annoncer("Densitron s’arrête sur cet ordinateur."); } catch (e) { annoncer(erreurDe(e).message, true); }
  };
  const ouvrirLOnglet = async () => {
    try {
      if (!(await ouvrirDansLeNavigateur(connexionRef.current))) annoncer("Le relais local ne tourne pas : un autre programme occupe peut-être ses ports (47180 à 47189).", true);
    } catch (e) {
      annoncer(erreurDe(e).message, true);
    }
  };
  useEffect(() => { appliquerAccent(document.documentElement, accent); }, [accent]);
  useEffect(() => { appliquerTheme(document.documentElement, theme); }, [theme]);
  // Sur Android, les icônes des barres du système suivent le thème affiché, tout de suite et quand le téléphone change.
  useEffect(() => suivreLesBarres(theme, themeDuTelephone(), (icones) => { void reglerLesBarres(icones); }), [theme]);
  /** Les réglages changent souvent (un champ, une touche) : on attend un peu avant de synchroniser. */
  const minuteurReglages = useRef<ReturnType<typeof setTimeout> | null>(null);
  const synchroniserBientot = () => {
    if (minuteurReglages.current) clearTimeout(minuteurReglages.current);
    minuteurReglages.current = setTimeout(() => { void synchroniserMaintenant(); }, 1500);
  };
  const changerLesReglages = (r: { reglages: LesReglages; cle: CleReglage }) => {
    if (!ecrireDocs(ecrireDocument(docsRef.current, CHEMIN_REGLAGES, texteDesReglages(r.reglages), [r.cle]))) {
      annoncer("Le réglage n’a pas pu être gardé sur cet appareil : le stockage est plein ou refusé.", true);
    }
    synchroniserBientot();
  };
  const reglagesCourants = () => lireReglagesDuTexte(docsRef.current.textes[CHEMIN_REGLAGES] ?? null);
  const surReglage = <K extends CleSimple>(cle: K, valeur: LesReglages[K]) => changerLesReglages(changerReglage(reglagesCourants(), cle, valeur));
  const surFournisseur = (liste: ListeDeFournisseurs, nom: string, coche: boolean) => changerLesReglages(changerFournisseur(reglagesCourants(), liste, nom, coche));
  const surRegle = (id: string, f: (r: ReglageRegle) => ReglageRegle) => changerLesReglages(changerRegle(reglagesCourants(), id, f));
  const enregistrerMateriel = (chemin: string | null, p: ParametresMateriel) => {
    const c = chemin ?? cheminDuMateriel(p.nom, Object.keys(docsRef.current.textes));
    // Le volume sous le faux fond va dans les réglages, jamais dans le fichier du matériel : son entrée s'écrit à chaque
    // enregistrement, 0 compris (ticket n° 105).
    if (!ecrireDocs(avecSousFauxFond(ecrireDocument(docsRef.current, c, texteDuMateriel(ecrireMateriel(p))), c, p.volumeSousFauxFond))) {
      annoncer("Le matériel n’a pas pu être gardé sur cet appareil : le stockage est plein ou refusé.", true);
      return;
    }
    annoncer(connexionRef.current ? `Matériel enregistré : ${c}.` : "Matériel enregistré sur cet appareil ; il partira sur le Nextcloud à la connexion.");
    void synchroniserMaintenant();
    window.history.back();
  };
  const supprimerMateriel = (chemin: string) => {
    ecrireDocs(avecSousFauxFond(supprimerDocument(docsRef.current, chemin), chemin, null));
    annoncer("Matériel supprimé. Il part dans la corbeille de Nextcloud.");
    void synchroniserMaintenant();
    window.history.back();
  };

  /** Synchronise, si l'appareil est relié et prêt ; une demande pendant une synchronisation en relance une après. */
  /**
   * Sur l'ordinateur, la fenêtre et l'onglet suivent la même connexion (décidé le 3 décembre 2026) : un dossier changé
   * de l'autre côté est repris ici avant de synchroniser. Rend vrai si la connexion de cette page a changé.
   */
  const suivreLAppli = async (): Promise<boolean> => {
    const a = accorder(connexionRef.current, await lireConnexionCommune());
    if (a.quoi === "ecrire") { await garderConnexionCommune(a.connexion); return false; }
    if (a.quoi === "autre-compte") {
      setSync((x) => ({ ...x, erreur: { code: "serveur", message: `L’appli est connectée à ${hoteDe(a.connexion.adresse)} avec le compte ${a.connexion.utilisateur} : déconnectez-vous ici pour la suivre.` } }));
      return false;
    }
    if (a.quoi !== "adopter") return false;
    garderConnexion(stockageLocal(), a.connexion);
    const avant = connexionRef.current;
    connexionRef.current = a.connexion;
    setConnexion(a.connexion);
    if (avant) annoncer(`Densitron utilise maintenant ${a.connexion.dossier || "la racine"}, comme dans l’autre fenêtre.`);
    return true;
  };
  /**
   * `reponses` : la réponse à la question des recettes ou des matériels disparus du Nextcloud en masse (« retirer » ou
   * « renvoyer »), ou le fait de rejoindre un autre dossier ; sans elles, la synchronisation n'en retire aucun et
   * pose la question.
   */
  const synchroniserMaintenant = async (reponses?: Reponses): Promise<void> => {
    if (!connexionRef.current || !pretRef.current) return;
    if (enCoursRef.current) {
      encoreRef.current = true;
      if (reponses) disparuesEnAttente.current = { ...disparuesEnAttente.current, ...reponses };
      return;
    }
    await suivreLAppli();
    enCoursRef.current = true;
    stockageRefuse.current = false;
    setSync((x) => ({ ...x, enCours: true }));
    try {
      const r = await synchroniser(transportAppli, magasin, { ...options(), ...(reponses?.recettes ? { disparues: reponses.recettes } : {}) });
      const d = await synchroniserDocuments(transportAppli, magasinDocs, {
        dossier: connexionRef.current?.dossier ?? "", appareil: nomDeLAppareil(),
        ...(reponses?.materiels ? { disparus: reponses.materiels } : {}), ...(reponses?.rejoindre ? { rejoindre: true } : {}),
      });
      // Ce que le Nextcloud a rendu n'a pas pu être gardé ici : on le dit, au lieu d'annoncer une synchronisation réussie.
      const refuse = stockageRefuse.current;
      setSync({ enCours: false, erreur: refuse ? { code: "serveur", message: "La synchronisation n’a pas pu être gardée sur cet appareil : le stockage est plein ou refusé." } : null, derniere: Date.now() });
      setMaintenant(Date.now());
      const cle = [...r.disparues].sort().join("\n");
      if (r.disparues.length === 0) { disparuesRemises.current = ""; setDisparues(null); }
      else if (cle !== disparuesRemises.current) setDisparues(r.disparues);
      const cleMateriels = [...d.disparus].sort().join("\n");
      if (d.disparus.length === 0) { materielsRemis.current = ""; setMaterielsDisparus(null); }
      else if (cleMateriels !== materielsRemis.current) setMaterielsDisparus(d.disparus);
      if (refuse) annoncer("La synchronisation n’a pas pu être gardée sur cet appareil : le stockage est plein ou refusé. Faites de la place, puis synchronisez de nouveau.", true);
      else if (r.conflits > 0) annoncer("Une recette a changé ailleurs pendant qu’on la modifiait : rien n’est écrasé, choisissez la version à garder.", true);
      else if (d.conflits > 0) annoncer("Un réglage ou un matériel a changé sur un autre appareil en même temps : les réglages sont fusionnés, un matériel garde ses deux versions.", true);
      else if (r.illisibles.length > 0) annoncer(`Fichier illisible laissé de côté sur le Nextcloud : ${r.illisibles.join(", ")}.`, true);
    } catch (e) {
      const erreur = erreurDe(e);
      setSync((x) => ({ ...x, enCours: false, erreur }));
      if (erreur.code === "refuse") setPret(false);
    } finally {
      enCoursRef.current = false;
      suivreLEnvoi(encoreRef.current);
      if (encoreRef.current) {
        encoreRef.current = false;
        const enAttente = disparuesEnAttente.current;
        disparuesEnAttente.current = undefined;
        void synchroniserMaintenant(enAttente);
      }
    }
  };
  /**
   * Après chaque synchronisation : la recette qui vient d'être enregistrée est-elle arrivée sur le Nextcloud ? Alors
   * l'annonce devient « Enregistrée et envoyée. » ; hors connexion ou en conflit, la première phrase reste.
   */
  const suivreLEnvoi = (relancee: boolean) => {
    const a = envoiAttendu.current;
    if (!a) return;
    const suite = suiteDeLEnvoi(etatRef.current, a.fichier, relancee);
    if (suite === "attendre") return;
    envoiAttendu.current = null;
    if (suite === "annoncer") annoncer(a.annonce);
  };
  /** La réponse à la question des recettes disparues : les retirer d'ici, les renvoyer là-bas, ou plus tard. */
  const repondreDisparues = (choix: "retirer" | "renvoyer" | "plus-tard") => {
    const fichiers = disparues ?? [];
    setDisparues(null);
    if (choix === "plus-tard") {
      disparuesRemises.current = [...fichiers].sort().join("\n");
      annoncer("Ces recettes restent sur cet appareil. La question reviendra au prochain lancement.");
      return;
    }
    void synchroniserMaintenant({ recettes: choix });
  };
  /** La même réponse, pour les matériels disparus. */
  const repondreMaterielsDisparus = (choix: "retirer" | "renvoyer" | "plus-tard") => {
    const chemins = materielsDisparus ?? [];
    setMaterielsDisparus(null);
    if (choix === "plus-tard") {
      materielsRemis.current = [...chemins].sort().join("\n");
      annoncer(`${chemins.length > 1 ? "Ces matériels restent" : "Ce matériel reste"} sur cet appareil. La question reviendra au prochain lancement.`);
      return;
    }
    void synchroniserMaintenant({ materiels: choix });
  };
  useEffect(() => {
    const auRetour = () => { void synchroniserMaintenant(); };
    window.addEventListener("online", auRetour);
    const horloge = setInterval(() => setMaintenant(Date.now()), 30_000);
    return () => { window.removeEventListener("online", auRetour); clearInterval(horloge); };
  }, []);

  /**
   * Après la connexion, par Nextcloud ou à la main : vérifier le compte. Une première connexion choisit ensuite son
   * dossier en naviguant dans le Nextcloud ; une reconnexion garde le sien et termine tout de suite.
   */
  const apresConnexion = async (nette: Connexion, gardeDansLeCoffre: boolean): Promise<boolean> => {
    try {
      await verifierCompte(transportAppli);
    } catch (e) {
      setSync((x) => ({ ...x, enCours: false, erreur: erreurDe(e) }));
      await oublierPasserelle();
      return false;
    }
    const avant = connexionRef.current;
    if (avant) return terminerConnexion({ ...nette, dossier: avant.dossier }, gardeDansLeCoffre);
    setChoixAFaire({ nette, garde: gardeDansLeCoffre });
    setSync((x) => ({ ...x, enCours: false, erreur: null }));
    return true;
  };
  /** Le dossier est choisi : noter la connexion, synchroniser. */
  const terminerConnexion = (nette: Connexion, gardeDansLeCoffre: boolean): boolean => {
    setChoixAFaire(null);
    if (!connexionRef.current) {
      // Première connexion : seules vos recettes partent ; les exemples jamais touchés quittent l'appareil.
      // Le suivi repart de zéro ; les dates notées par l'appareil restent, pour le tri « Récentes ».
      const vos = sansExemplesIntacts(etatRef.current.fichiers, recettesExemples);
      ecrireEtat({ fichiers: vos, suivis: datesGardees(etatRef.current.suivis, vos), conflits: [] }, true);
    }
    garderConnexion(stockageLocal(), nette);
    void garderConnexionCommune(nette);
    connexionRef.current = nette;
    pretRef.current = true;
    setConnexion(nette);
    setPret(true);
    setGarde(gardeDansLeCoffre);
    setSync({ enCours: false, erreur: null, derniere: null });
    annoncer(`Connecté à ${nette.adresse.replace(/^https?:\/\//, "")}, dossier ${nette.dossier || "racine"}.`);
    premiereLecture.commencer();
    void synchroniserMaintenant().finally(() => premiereLecture.finir());
    return true;
  };
  const annulerChoixDossier = async () => {
    setChoixAFaire(null);
    await oublierPasserelle();
  };
  /**
   * Changer de dossier : envoyer d'abord ce qui attend, puis déplacer tout (ou prendre un dossier qui contient déjà
   * Densitron, sans rien déplacer), et synchroniser avec le nouveau dossier.
   */
  const changerDeDossier = async (vers: string, maniere: "deplacer" | "rejoindre"): Promise<boolean> => {
    const c = connexionRef.current;
    if (!c || !pretRef.current) return false;
    await synchroniserMaintenant();
    const e = etatRef.current;
    const reste = ceQuiAttend(e, docsRef.current).total + e.conflits.length;
    if (reste > 0 || enCoursRef.current) {
      const erreur = { code: "serveur" as const, message: "Des changements attendent encore d’être envoyés, ou un conflit est à régler : synchronisez d’abord, puis recommencez. Rien n’a été déplacé." };
      setSync((x) => ({ ...x, erreur }));
      return false;
    }
    enCoursRef.current = true;
    setSync((x) => ({ ...x, enCours: true, erreur: null }));
    try {
      if (maniere === "deplacer") await deplacerDensitron(transportAppli, c.dossier, vers);
      const nette: Connexion = { ...c, dossier: dossierNet(vers) };
      garderConnexion(stockageLocal(), nette);
      await garderConnexionCommune(nette);
      connexionRef.current = nette;
      setConnexion(nette);
      setSync((x) => ({ ...x, enCours: false }));
      annoncer(maniere === "deplacer" ? `Recettes, matériel et réglages déplacés dans ${nette.dossier || "la racine"}.` : `Densitron utilise maintenant ${nette.dossier || "la racine"}.`);
    } catch (err) {
      setSync((x) => ({ ...x, enCours: false, erreur: erreurDe(err) }));
      return false;
    } finally {
      enCoursRef.current = false;
    }
    // Rejoindre un dossier : l'appareil prend ses fichiers, et quitte ceux de l'ancien dossier. C'est ce qu'on a demandé.
    void synchroniserMaintenant(maniere === "rejoindre" ? { recettes: "retirer", rejoindre: true } : undefined);
    return true;
  };
  /** Secours : un mot de passe d'application saisi à la main. */
  const seConnecter = async (c: Connexion, motDePasse: string): Promise<boolean> => {
    const nette: Connexion = { adresse: c.adresse.trim(), utilisateur: c.utilisateur.trim(), dossier: dossierNet(c.dossier) };
    setSync((x) => ({ ...x, enCours: true, erreur: null }));
    let gardeDansLeCoffre: boolean;
    try {
      gardeDansLeCoffre = await configurerPasserelle(nette.adresse, nette.utilisateur, motDePasse);
    } catch (e) {
      setSync((x) => ({ ...x, enCours: false, erreur: erreurDe(e) }));
      return false;
    }
    return apresConnexion(nette, gardeDansLeCoffre);
  };
  /** Le Login Flow v2 : la page de connexion de Nextcloud s'ouvre dans le navigateur ; l'appli attend la réponse. */
  const seConnecterParNextcloud = async (adresse: string): Promise<void> => {
    const annule = tentatives.commencer();
    setAttente(true);
    setSync((x) => ({ ...x, erreur: null }));
    try {
      const page = await ouvrirConnexion(adresse.trim());
      if (annule()) return;
      const c = await attendreLaConnexion(() => attendreConnexion(page), { annule });
      if (annule()) return;
      if (!c) {
        setSync((x) => ({ ...x, erreur: { code: "serveur", message: "La connexion n’a pas été faite à temps dans le navigateur. Recommencez." } }));
        return;
      }
      setSync((x) => ({ ...x, enCours: true }));
      setRaisonCoffre(c.coffre ?? null);
      await apresConnexion({ adresse: c.adresse, utilisateur: c.utilisateur, dossier: "" }, c.garde);
    } catch (e) {
      if (!annule()) setSync((x) => ({ ...x, enCours: false, erreur: erreurDe(e) }));
    } finally {
      if (!annule()) setAttente(false);
    }
  };
  const renoncer = () => {
    tentatives.renoncer();
    setAttente(false);
    void annulerConnexion();
  };
  // Au lancement : le mot de passe gardé dans le coffre du système, s'il y en a un.
  useEffect(() => {
    void (async () => {
    // D'abord la connexion commune de l'ordinateur : une fenêtre ouverte après l'onglet prend la sienne.
    await suivreLAppli();
    const c = connexionRef.current;
    if (!c || !dansLAppli()) return;
    void reprendrePasserelle(c.adresse, c.utilisateur).then((ok) => {
      setGarde(ok);
      if (!ok) return;
      pretRef.current = true;
      setPret(true);
      void synchroniserMaintenant();
    });
    })();
  }, []);
  const seDeconnecter = async () => {
    effacerLAppareil(stockageLocal());
    await oublierPasserelle();
    await garderConnexionCommune(null);
    connexionRef.current = null;
    pretRef.current = false;
    setConnexion(null);
    setPret(false);
    setGarde(null);
    setRaisonCoffre(null);
    setSync({ enCours: false, erreur: null, derniere: null });
    setDisparues(null);
    disparuesRemises.current = "";
    setMaterielsDisparus(null);
    materielsRemis.current = "";
    brouillonsRef.current = {};
    setBrouillons({});
    const neuf = etatInitial();
    etatRef.current = neuf;
    setEtat(neuf);
    setReglagesGardes(lireReglages(stockageLocal()));
    ecrireDocs(lireDocuments(stockageLocal()));
    annoncer("Déconnecté : les recettes, le matériel et les réglages de cet appareil sont effacés. Ils restent sur le Nextcloud.");
    remplacer(LISTE);
  };
  const choisirVersion = async (copie: string, choix: ChoixConflit) => {
    const c = etatRef.current.conflits.find((x) => x.copie === copie);
    if (!c || enCoursRef.current) return;
    enCoursRef.current = true;
    setSync((x) => ({ ...x, enCours: true }));
    try {
      await resoudreConflit(transportAppli, magasin, options(), copie, choix);
      setSync((x) => ({ ...x, enCours: false, erreur: null }));
      annoncer({
        nextcloud: "Version du Nextcloud gardée. L’autre est dans la corbeille de Nextcloud.",
        copie: `Version ${/^[aeiouéèh]/i.test(c.appareil) ? `de l’${c.appareil}` : `du ${c.appareil}`} gardée. L’autre est dans la corbeille de Nextcloud.`,
        "les-deux": "Les deux versions sont gardées, en deux recettes.",
      }[choix]);
      remplacer(choix === "les-deux" ? LISTE : { ecran: "recette", fichier: c.fichier, onglet: "recette" });
    } catch (e) {
      setSync((x) => ({ ...x, enCours: false, erreur: erreurDe(e) }));
      annoncer(erreurDe(e).message, true);
    } finally {
      enCoursRef.current = false;
    }
  };

  // Les gestionnaires d'événements lisent l'état courant par ces références.
  const adresseRef = useRef(adresse);
  const brouillonsRef = useRef(brouillons);
  /**
   * L'écran à ouvrir une fois l'historique remonté hors de l'édition (voir quitterPour), ajouté par-dessus, ou à la
   * place de l'entrée où l'on arrive (la fiche de la version d'avant, après l'enregistrement d'une nouvelle version).
   */
  const ensuite = useRef<{ adresse: Adresse; remplacer: boolean } | null>(null);
  adresseRef.current = adresse;
  brouillonsRef.current = brouillons;

  const changerBrouillons = (f: (b: Record<string, Brouillon>) => Record<string, Brouillon>) => {
    brouillonsRef.current = f(brouillonsRef.current);
    setBrouillons(brouillonsRef.current);
  };
  const oublier = (fichier: string) => changerBrouillons(({ [fichier]: _oublie, ...reste }) => reste);
  const modifie = (fichier: string) => {
    const b = brouillonsRef.current[fichier];
    return !!b && (b.nouvelle || !memeRecette(b.depart, b.recette) || JSON.stringify(b.reglages) !== JSON.stringify(b.reglagesDepart));
  };

  const annoncer = useCallback((texte: string, alerte = false, action?: ActionAnnonce) => setAnnonce({ texte, alerte, action }), []);
  useEffect(() => {
    if (!annonce) return;
    const t = setTimeout(() => setAnnonce(null), 4000);
    return () => clearTimeout(t);
  }, [annonce]);

  // « Général » se replie à chaque ouverture de l'éditeur (ticket n° 31) : ce qu'on a déplié s'oublie en quittant l'édition.
  const enEdition = adresse.ecran === "editer" || adresse.ecran === "ajouter";
  useEffect(() => { if (!enEdition) setGeneral(null); }, [enEdition]);

  useEffect(() => {
    const surRetour = (ev: PopStateEvent) => {
      if (ensuite.current) {
        // On a quitté l'édition pour un autre écran : l'historique est remonté, on y ajoute l'écran (ou il remplace
        // l'entrée où l'on arrive).
        const { adresse: puis, remplacer: aLaPlace } = ensuite.current;
        ensuite.current = null;
        if (aLaPlace) window.history.replaceState(puis, "");
        else window.history.pushState(puis, "");
        window.scrollTo(0, 0);
        setAdresse(puis);
        return;
      }
      const depuis = adresseRef.current, vers = lireAdresse(ev.state);
      if (quitteLEdition(depuis, vers) && "fichier" in depuis) {
        if (modifie(depuis.fichier)) {
          // Le retour d'Android quitterait l'éditeur : on y reste, et on demande.
          window.history.pushState(depuis, "");
          setAbandon({ fichier: depuis.fichier });
          return;
        }
        oublier(depuis.fichier);
      }
      setAdresse(vers);
    };
    window.addEventListener("popstate", surRetour);
    return () => window.removeEventListener("popstate", surRetour);
  }, []);

  const aller = (vers: Adresse) => {
    if (maniereDAller(adresse, vers) === "remplacer") window.history.replaceState(vers, "");
    else { window.history.pushState(vers, ""); window.scrollTo(0, 0); }
    setAdresse(vers);
  };
  const remplacer = (vers: Adresse) => { window.history.replaceState(vers, ""); window.scrollTo(0, 0); setAdresse(vers); };
  /** Sortir de l'édition vers un autre écran : remonter l'historique au-dessous de l'éditeur, puis y ajouter l'écran. */
  const quitterPour = (depuis: Adresse, vers: Adresse) => {
    if ("fichier" in depuis) oublier(depuis.fichier);
    ensuite.current = { adresse: vers, remplacer: false };
    window.history.go(-pasDeSortieDeLEdition(depuis));
  };
  const ouvrir = (fichier: string) => {
    const depuis = adresseRef.current, vers: Adresse = { ecran: "recette", fichier, onglet: "recette" };
    if (depuis.ecran !== "editer" && depuis.ecran !== "ajouter") { aller(vers); return; }
    // Pendant l'édition, la liste reste à gauche sur grand écran : la recette en cours y est déjà ouverte.
    if (depuis.fichier === fichier) return;
    if (modifie(depuis.fichier)) setAbandon({ fichier: depuis.fichier, puis: vers });
    else quitterPour(depuis, vers);
  };

  const fichierDe = (fichier: string) => fichiers.find((r) => r.fichier === fichier);
  const trouver = (fichier: string) => fichierDe(fichier)?.recette;
  const tousLesNoms = () => [...fichiers.map((r) => r.fichier), ...Object.keys(brouillonsRef.current)];
  /**
   * Le brouillon d'une recette ; à défaut (page rechargée dans l'éditeur), il repart de la recette gardée, si elle se
   * modifie encore.
   */
  const brouillonDe = (fichier: string): Brouillon | null => {
    const b = brouillonsRef.current[fichier];
    if (b) return b;
    const f = fichierDe(fichier);
    if (!f || !modifiable(f.statut)) return null;
    const g = reglagesDe(fichier, f.recette);
    const recette = diversEnUnitesDeLAppli(f.recette);
    return { depart: recette, recette, nouvelle: false, statut: f.statut, reglages: g, reglagesDepart: g };
  };

  /** Ouvre l'éditeur ; `puis` : une modification déjà faite à l'ouverture, qui ne s'enregistre qu'avec « Enregistrer ». */
  const modifier = (fichier: string, puis?: Modification): string | null => {
    const f = fichierDe(fichier);
    if (!f) return null;
    if (!modifiable(f.statut)) { setQuestion({ fichier, quoi: "figee" }); return null; }
    const g = reglagesDe(fichier, f.recette);
    // Un divers en cuillères ou en onces passe en millilitres ou en grammes dès l'ouverture (ticket n° 55).
    const recette = diversEnUnitesDeLAppli(f.recette);
    changerBrouillons((b) => ({ ...b, [fichier]: { depart: recette, recette: puis ? puis(recette) : recette, nouvelle: false, statut: f.statut, reglages: g, reglagesDepart: g } }));
    aller({ ecran: "editer", fichier, onglet: adresse.ecran === "recette" ? adresse.onglet : "recette" });
    return fichier;
  };
  const nouvelle = (depuis: string | null) => {
    const source = depuis ? trouver(depuis) : undefined;
    const recette = diversEnUnitesDeLAppli(source ? copierRecette(source) : recetteVide(undefined, { volume: reglages.volumeHabituel, rendement: reglages.rendementHabituel }));
    const fichier = nouveauFichier(recette.name, tousLesNoms());
    const g = reglagesParDefaut(recette);
    changerBrouillons((b) => ({ ...b, [fichier]: { depart: recette, recette, nouvelle: true, statut: "brouillon", reglages: g, reglagesDepart: g } }));
    aller({ ecran: "editer", fichier, onglet: "recette" });
  };
  /**
   * La version suivante d'une recette figée : une copie, en test, dans un fichier qui naîtra à l'enregistrement.
   * `puis` : une modification déjà faite à l'ouverture (« Ajouter » d'une alerte, ticket n° 104).
   */
  const nouvelleVersion = (depuis: string, puis?: Modification): string | null => {
    const source = fichierDe(depuis);
    if (!source) return null;
    setQuestion(null);
    const fichier = fichierDeLaVersionSuivante(depuis, tousLesNoms().map((f) => ({ fichier: f })));
    const recette = diversEnUnitesDeLAppli(copierRecette(source.recette, source.recette.name));
    const g = reglagesDe(depuis, source.recette);
    changerBrouillons((b) => ({ ...b, [fichier]: { depart: recette, recette: puis ? puis(recette) : recette, nouvelle: true, statut: "test", reglages: g, reglagesDepart: g, origine: depuis } }));
    aller({ ecran: "editer", fichier, onglet: "recette" });
    return fichier;
  };
  /**
   * « Ajouter », dans une alerte de la fiche (les balles de riz, ticket n° 104) : la fiche reste en lecture ; l'éditeur
   * s'ouvre avec l'ajout déjà fait, ou la version suivante d'une recette en production. L'annonce porte « Annuler ».
   */
  const ajouterDepuisLaFiche = (fichier: string, a: AjoutPropose) => {
    const f = fichierDe(fichier);
    if (!f || f.statut === "archivee") return;
    const x = ajoutDeBallesDeRiz(a.kg);
    const cible = f.statut === "production" ? nouvelleVersion(fichier, x.ajouter) : modifier(fichier, x.ajouter);
    if (cible) annoncer(x.annonce, false, { libelle: "Annuler", faire: () => { appliquer(cible, x.annuler); annoncer(x.retire); } });
  };

  /** Mettre à l'échelle : une copie à un autre volume, ouverte dans l'éditeur ; le traitement de l'eau se refait. */
  const echelle = (depuis: string, volume: number) => {
    const source = trouver(depuis);
    if (!source) return;
    const recette = diversEnUnitesDeLAppli(mettreALEchelle(source, volume));
    const fichier = nouveauFichier(recette.name, tousLesNoms());
    const g = reglagesDe(depuis, source);
    changerBrouillons((b) => ({ ...b, [fichier]: { depart: recette, recette, nouvelle: true, statut: "brouillon", reglages: g, reglagesDepart: g } }));
    aller({ ecran: "editer", fichier, onglet: "recette" });
  };
  /** Supprimer une version : elle quitte l'appareil, et part dans la corbeille du Nextcloud à la synchronisation. */
  const supprimer = (fichier: string) => {
    const f = fichierDe(fichier);
    if (!f || f.statut === "production") return;
    if (!ecrireEtat(supprimerDansLEtat(etatRef.current, fichier))) {
      annoncer("La suppression n’a pas pu être gardée sur cet appareil : le stockage est plein ou refusé.", true);
      return;
    }
    void synchroniserMaintenant();
    annoncer(connexionRef.current ? `« ${f.recette.name} » part dans la corbeille de Nextcloud, d’où elle se récupère pendant 30 jours.` : `« ${f.recette.name} » est supprimée de cet appareil.`);
    remplacer(LISTE);
  };
  /**
   * Importer : chaque recette devient un fichier, en brouillon, au nom de la recette. `signalements` : ce que l'import
   * a deviné ou corrigé (un genre inconnu, un sucre sorti de l'empâtage), que l'annonce répète (ticket n° 39).
   */
  const importer = (lues: RecetteBeerJson[], signalements = "") => {
    const noms = tousLesNoms();
    // Le profil visé d'un fichier partagé n'est pas une eau de départ : la recette prend votre eau.
    const nettes = lues.map(sansProfilVise);
    const profils = nettes.filter((x) => x.retire).length;
    const nouveaux = nettes.map(({ recette }) => {
      const fichier = nouveauFichier(recette.name, noms);
      noms.push(fichier);
      return { fichier, statut: "brouillon" as const, recette };
    });
    // Chaque recette importée est enregistrée maintenant : sa date se note à côté, jamais dans son fichier.
    const quand = Date.now();
    const avecElles = { ...etatRef.current, fichiers: [...etatRef.current.fichiers, ...nouveaux] };
    if (!ecrireEtat(nouveaux.reduce((e, n) => noterEnregistrement(e, n.fichier, quand), avecElles))) {
      annoncer("L’import n’a pas pu être gardé sur cet appareil : le stockage est plein ou refusé.", true);
      return;
    }
    void synchroniserMaintenant();
    annoncer(`${nouveaux.length} recette${nouveaux.length > 1 ? "s importées" : " importée"}, en brouillon.${profils ? ` Le « profil visé » du fichier partagé n’est pas repris comme eau de départ : ${nouveaux.length > 1 ? "elles prennent" : "elle prend"} votre eau.` : ""}${signalements ? ` ${signalements}` : ""}`);
  };

  /** Change le statut, c'est-à-dire le dossier du fichier ; passer en production archive la version qui y était. */
  const passer = (fichier: string, vers: Statut) => {
    const avant = fichierDe(fichier);
    if (!avant) return;
    setQuestion(null);
    const { tous, archives } = changerStatut(fichiers, fichier, vers);
    if (!ecrireEtat({ ...etatRef.current, fichiers: tous })) {
      annoncer("Le changement n’a pas pu être gardé sur cet appareil : le stockage est plein ou refusé.", true);
      return;
    }
    void synchroniserMaintenant();
    const archivee = archives[0] ? ` La version ${versionDe(archives[0])} part dans les archives.` : "";
    annoncer(`${STATUTS[vers].nom} : le fichier passe de recettes/${STATUTS[avant.statut].dossier}/ à recettes/${STATUTS[vers].dossier}/.${archivee}`);
  };
  const surStatut = (fichier: string, a: ActionStatut) => {
    if (a === "version") nouvelleVersion(fichier);
    else if (a === "production" || a === "archivee") setQuestion({ fichier, quoi: a });
    else passer(fichier, a);
  };
  const appliquer = (fichier: string, m: Modification) => {
    const b = brouillonDe(fichier);
    if (b) changerBrouillons((x) => ({ ...x, [fichier]: { ...b, recette: m(b.recette) } }));
  };
  const changerReglages = (fichier: string, g: ReglagesEau) => {
    const b = brouillonDe(fichier);
    if (b) changerBrouillons((x) => ({ ...x, [fichier]: { ...b, reglages: g } }));
  };
  /**
   * « Enregistrer », dans l'éditeur. Quand l'enregistrement crée une nouvelle version, la fenêtre montre d'abord ce
   * qui change ; un brouillon ou un essai existant s'enregistre d'un geste (ticket n° 5, décidé le 4 décembre 2026).
   */
  const demanderEnregistrement = (fichier: string) => {
    const b = brouillonDe(fichier);
    if (b && creeUneVersion(b) && fichierDe(b.origine!)) setAConfirmer(fichier);
    else enregistrer(fichier);
  };
  /** Enregistre ; rend faux si rien n'a été gardé (schéma refusé, stockage plein), l'annonce dit pourquoi. */
  const enregistrer = (fichier: string): boolean => {
    const b = brouillonDe(fichier);
    if (!b) return false;
    // Le traitement de l'eau s'écrit aux volumes définitifs, qu'il soit calculé ou réglé à la main.
    const finale = finaliserEau(b.recette, b.reglages, contexte);
    // Un fichier qui ne passerait pas le schéma BeerJSON n'est pas enregistré : le logiciel de brassage le refuserait.
    const verdict = verifierAvantEnregistrement(finale);
    if (!verdict.valide) { annoncer(verdict.message, true); return false; }
    const e = etatRef.current;
    // Une recette retirée entre-temps par la synchronisation (supprimée ailleurs) revient, avec ses modifications.
    const existe = e.fichiers.some((x) => x.fichier === fichier);
    const tous = existe
      ? e.fichiers.map((x) => (x.fichier === fichier ? { ...x, recette: finale } : x))
      : [...e.fichiers, { fichier, statut: b.statut, recette: finale }];
    // Le fichier suit le nom de la recette : si le nom a changé, toute la famille est renommée, versions comprises.
    const autresBrouillons = Object.keys(brouillonsRef.current).filter((f) => f !== fichier);
    const noms = renommage(fichier, finale.name, [...tous.map((x) => x.fichier), ...autresBrouillons]);
    // Le contenu change : la recette est à envoyer, et l'appareil note la date à côté d'elle (tri « Récentes »).
    const avant = noterEnregistrement({ ...e, fichiers: tous }, fichier, Date.now());
    const apres = noms ? renommerDansLEtat(avant, noms) : avant;
    const nomFinal = noms?.get(fichier) ?? fichier;
    if (!ecrireEtat(apres) || !garderReglages(stockageLocal(), fichier, { eau: b.reglages })) {
      annoncer("La recette n’a pas pu être gardée sur cet appareil : le stockage est plein ou refusé. Vos modifications restent dans l’éditeur.", true);
      return false;
    }
    if (noms) renommerReglages(stockageLocal(), noms);
    const autres = noms ? noms.size - 1 : 0;
    const renomme = noms ? ` Fichier renommé : ${nomFinal}${autres === 1 ? ", avec son autre version" : autres > 1 ? `, avec ses ${autres} autres versions` : ""}.` : "";
    // En deux temps (ticket n° 54) : sur l'appareil tout de suite, puis « envoyée » quand la synchronisation l'a envoyée.
    const annonces = annoncesDEnregistrement(b.origine ? { nouvelle: versionDe(fichier), ancienne: versionDe(b.origine) } : null, b.nouvelle && !b.origine ? "" : renomme);
    envoiAttendu.current = connexionRef.current && pretRef.current ? { fichier: nomFinal, annonce: annonces.envoyee } : null;
    void synchroniserMaintenant();
    setReglagesGardes(lireReglages(stockageLocal()));
    oublier(fichier);
    annoncer(annonces.aussitot);
    // Une recette neuve, ouverte depuis la liste, prend la place de l'éditeur ; une nouvelle version prend celle de
    // l'éditeur et de la fiche de la version d'avant, pour que le retour ramène à la liste ; sinon on revient à la fiche.
    const fiche: Adresse = { ecran: "recette", fichier: nomFinal, onglet: "recette" };
    if (b.origine || (noms && !b.nouvelle)) { ensuite.current = { adresse: fiche, remplacer: true }; window.history.back(); }
    else if (b.nouvelle) remplacer(fiche);
    else window.history.back();
    return true;
  };
  const annuler = (fichier: string) => {
    if (modifie(fichier)) setAbandon({ fichier });
    else { oublier(fichier); window.history.back(); }
  };
  const abandonner = () => {
    if (!abandon) return;
    setAbandon(null);
    if (abandon.puis) { quitterPour(adresseRef.current, abandon.puis); return; }
    oublier(abandon.fichier);
    window.history.back();
  };

  const ouverte = adresse.ecran === "recette" ? recettes.find((r) => r.fichier === adresse.fichier) : undefined;
  const edite = adresse.ecran === "editer" || adresse.ecran === "ajouter" ? brouillonDe(adresse.fichier) : null;

  const conflitDe = (fichier: string) => etat.conflits.find((c) => c.fichier === fichier);
  // Tout ce qui attend le Nextcloud : recettes, matériels, réglages, suppressions (ticket n° 49).
  const enAttente = connexion ? ceQuiAttend(etat, docs) : { recettes: 0, autres: 0, total: 0 };
  const aEnvoyer = enAttente.total;
  const etatConnexion = {
    adresse: connexion?.adresse ?? null, dansLAppli: dansLAppli(), pret, enCours: sync.enCours, erreur: sync.erreur,
    derniere: sync.derniere, aEnvoyer, autresAEnvoyer: enAttente.autres, conflits: etat.conflits.length, maintenant,
  };
  const ligne = resumeSynchro(etatConnexion);
  const synchro = {
    texte: ligne.texte,
    niveau: ligne.niveau,
    enCours: indicateurDeSynchro(etatConnexion),
    surAppui: () => (ligne.vers === "conflit" && etat.conflits[0] ? aller({ ecran: "conflit", fichier: etat.conflits[0].fichier }) : aller({ ecran: "nextcloud" })),
  };
  /** La date de chaque recette, pour le tri « Récentes » : celle de l'appareil en attente d'envoi, celle du Nextcloud ensuite. */
  const dates = Object.fromEntries(fichiers.map((f) => [f.fichier, dateDeLaRecette(etat, f.fichier)]));
  const marques: Record<string, Badge[]> = {};
  if (connexion) {
    for (const f of fichiers) {
      if (conflitDe(f.fichier)) marques[f.fichier] = [{ niveau: "mauvais", texte: "Deux versions" }];
      else if (attendEnvoi(etat, f)) marques[f.fichier] = [{ niveau: "info", texte: "À envoyer" }];
    }
  }
  const conflitOuvert = adresse.ecran === "conflit" ? conflitDe(adresse.fichier) : undefined;
  const recetteEnConflit = conflitOuvert ? fichierDe(conflitOuvert.fichier) : undefined;

  const retourOuListe = () => (window.history.state ? window.history.back() : aller(LISTE));
  const listeMateriels: MaterielListe[] = materiels.map(({ chemin, materiel }) => {
    const m = lireMateriel(materiel);
    return {
      chemin, nom: materiel.name, aEnvoyer: !!docs.suivis[chemin]?.aEnvoyer || docs.suivis[chemin]?.etag === null,
      lignes: [
        ...(m.volumeEauChaude ? [`Cuve d’eau chaude · ${formaterLitres(m.volumeEauChaude)}`] : []),
        `Cuve d’empâtage-filtration · ${m.volumeCuveEmpatage ? formaterLitres(m.volumeCuveEmpatage) : "—"}`,
        `Chaudière-whirlpool · ${m.volumeChaudiere ? formaterLitres(m.volumeChaudiere) : "—"} · ${formaterNombre(m.evaporation, 1)}\u00a0L/h`,
        `Fermenteur · ${m.volumeFermenteur ? formaterLitres(m.volumeFermenteur) : "—"}`,
      ],
    };
  });

  let ecran;
  if (adresse.ecran === "reglages") {
    ecran = (
      <Reglages
        reglages={reglages}
        surReglage={surReglage}
        surFournisseur={surFournisseur}
        accent={accent}
        surAccent={(a) => { setAccent(a); garderAccent(stockageLocal(), a); }}
        theme={theme}
        surTheme={(t) => { setTheme(t); garderTheme(stockageLocal(), t); }}
        nextcloud={{ texte: ligne.texte, surAppui: () => aller({ ecran: "nextcloud" }) }}
        materiels={listeMateriels}
        surMateriel={(chemin) => aller({ ecran: "materiel", chemin })}
        reglesDesactivees={REGLES.filter((r) => !regleActive(r, reglages.alertes)).length}
        totalRegles={REGLES.length}
        surAlertes={() => aller({ ecran: "alertes" })}
        surAPropos={() => aller({ ecran: "a-propos" })}
        surRetour={retourOuListe}
        hubeau={dansLAppli()}
        annoncer={annoncer}
        surNavigateur={relais ? () => { void ouvrirLOnglet(); } : undefined}
        bureau={bureau ? { mode: bureau, surMode: (m) => { void choisirBureau(m); }, surQuitter: () => { void quitterLeBureau(); } } : undefined}
      />
    );
  } else if (adresse.ecran === "alertes") {
    const concernees: Record<string, number> = {};
    for (const f of fichiers) for (const id of new Set(alertesDe(f.recette, analyserRecette(f.recette, contexte)).map((a) => a.regle))) concernees[id] = (concernees[id] ?? 0) + 1;
    ecran = <Alertes reglages={reglages.alertes} surRegle={surRegle} concernees={concernees} surRetour={retourOuListe} />;
  } else if (adresse.ecran === "a-propos") {
    ecran = <APropos surRetour={retourOuListe} />;
  } else if (adresse.ecran === "materiel") {
    const m = adresse.chemin ? materiels.find((x) => x.chemin === adresse.chemin) : undefined;
    ecran = (
      <Materiel
        key={adresse.chemin ?? "nouveau"}
        depart={m ? { ...lireMateriel(m.materiel), volumeSousFauxFond: volumeSousFauxFondDe(reglages, m.chemin) ?? 0 } : null}
        entreeFauxFond={!m || volumeSousFauxFondDe(reglages, m.chemin) !== null}
        chemin={m ? m.chemin : null}
        surEnregistrer={(p) => enregistrerMateriel(m ? m.chemin : null, p)}
        surSupprimer={m ? () => supprimerMateriel(m.chemin) : null}
        surRetour={retourOuListe}
        annoncer={annoncer}
        pointEbullition={reglages.pointEbullition}
      />
    );
  } else if (adresse.ecran === "nextcloud") {
    ecran = (
      <Nextcloud
        dansLAppli={dansLAppli()}
        connexion={connexion}
        pret={pret}
        enCours={sync.enCours}
        erreur={sync.erreur?.message ?? null}
        derniere={sync.derniere ? depuisLe(sync.derniere, maintenant) : "pas encore"}
        aEnvoyer={aEnvoyer}
        texteAEnvoyer={texteAEnvoyer(enAttente)}
        surRetour={() => (window.history.state ? window.history.back() : aller(LISTE))}
        surConnecter={seConnecter}
        surConnecterParNextcloud={(adresse) => { void seConnecterParNextcloud(adresse); }}
        choixAFaire={choixAFaire ? { adresse: choixAFaire.nette.adresse, utilisateur: choixAFaire.nette.utilisateur } : null}
        lister={(d) => listerDossier(transportAppli, d)}
        creer={(parent, nom) => creerDossier(transportAppli, parent, nom)}
        surChoisirDossier={(d) => { if (choixAFaire) terminerConnexion({ ...choixAFaire.nette, dossier: dossierNet(d) }, choixAFaire.garde); }}
        surAnnulerChoix={() => { void annulerChoixDossier(); }}
        surChangerDeDossier={changerDeDossier}
        surRenoncer={renoncer}
        attente={attente}
        garde={garde}
        raisonCoffre={raisonCoffre}
        surSynchroniser={() => { void synchroniserMaintenant(); }}
        surDeconnecter={() => { void seDeconnecter(); }}
      />
    );
  } else if (conflitOuvert && recetteEnConflit) {
    ecran = (
      <Conflit
        recette={recetteEnConflit.recette}
        conflit={conflitOuvert}
        dates={datesDuConflit(etat, conflitOuvert, maintenant)}
        enLigne={pret && sync.erreur?.code !== "reseau"}
        enCours={sync.enCours}
        surRetour={() => (window.history.state ? window.history.back() : aller(LISTE))}
        surChoisir={(choix) => { void choisirVersion(conflitOuvert.copie, choix); }}
      />
    );
  } else if (adresse.ecran === "comparer" && fichierDe(adresse.fichier) && versionsParDefaut(adresse.fichier, fichiers)) {
    const ouverteIci = fichierDe(adresse.fichier)!;
    ecran = (
      <ComparerVersions
        key={adresse.fichier}
        nom={ouverteIci.recette.name}
        versions={versionsDeLaFamille(adresse.fichier, fichiers)}
        depart={versionsParDefaut(adresse.fichier, fichiers)!}
        versionDe={(f) => {
          // Chaque version avec son contexte : les réglages, et son goût visé, gardé à côté du fichier.
          const x = fichierDe(f);
          return x ? { recette: x.recette, version: versionDe(x.fichier), contexte: contexteEau(reglagesDe(x.fichier, x.recette), contexte) } : null;
        }}
        surRetour={retourOuListe}
      />
    );
  } else if (edite && adresse.ecran === "editer") {
    ecran = (
      <Editeur
        recette={edite.recette}
        titre={edite.origine ? `Version ${versionDe(adresse.fichier)}` : edite.nouvelle ? "Nouvelle recette" : "Modifier la recette"}
        onglet={adresse.onglet}
        surOnglet={(onglet: Onglet) => aller({ ...adresse, onglet })}
        surModifier={(m) => appliquer(adresse.fichier, m)}
        reglages={edite.reglages}
        surReglages={(g) => changerReglages(adresse.fichier, g)}
        surAjouter={(quoi: QuoiAjouter) => aller({ ecran: "ajouter", fichier: adresse.fichier, onglet: adresse.onglet, quoi })}
        surAnnuler={() => annuler(adresse.fichier)}
        surEnregistrer={() => demanderEnregistrement(adresse.fichier)}
        contexte={contexte}
        hubeau={dansLAppli()}
        annoncer={annoncer}
        nouvelle={edite.nouvelle && !edite.origine}
        generalDeplie={general?.fichier === adresse.fichier ? general.deplie : undefined}
        surGeneral={(deplie) => setGeneral({ fichier: adresse.fichier, deplie })}
        depart={{ recette: edite.depart, reglages: edite.reglagesDepart }}
      />
    );
  } else if (edite && adresse.ecran === "ajouter") {
    ecran = (
      <ChoixIngredient
        key={adresse.quoi}
        quoi={adresse.quoi}
        recette={edite.recette}
        contexte={contexte}
        utilises={ingredientsUtilises(fichiers.map((x) => x.recette), adresse.quoi)}
        fournisseurs={reglages.fournisseurs}
        surAjouter={(m) => { appliquer(adresse.fichier, m); window.history.back(); }}
        surFermer={() => window.history.back()}
      />
    );
  } else if (ouverte && adresse.ecran === "recette") {
    ecran = (
      <FicheRecette
        recette={ouverte.recette}
        onglet={adresse.onglet}
        surOnglet={(onglet: Onglet) => aller({ ...adresse, onglet })}
        surRetour={() => (window.history.state ? window.history.back() : aller(LISTE))}
        surModifier={() => modifier(ouverte.fichier)}
        statut={carteStatut(ouverte, fichiers)}
        surStatut={(a) => surStatut(ouverte.fichier, a)}
        surTelecharger={() => { void telecharger(ouverte.fichier, texteDuFichier(ouverte.recette)).then((r) => annoncer(r.texte, r.alerte)); }}
        surAlertes={() => aller({ ecran: "alertes" })}
        envoi={etatDEnvoi(etat, ouverte.fichier, connexion !== null)}
        surConflit={conflitDe(ouverte.fichier) ? () => aller({ ecran: "conflit", fichier: ouverte.fichier }) : undefined}
        chemin={cheminDuFichier(ouverte.fichier, ouverte.statut, connexion ? connexion.dossier : null)}
        contexte={contexte}
        rapport={reglagesDe(ouverte.fichier, ouverte.recette).rapport}
        surAjouterPropose={(a) => ajouterDepuisLaFiche(ouverte.fichier, a)}
        actions={
          <ActionsRecette
            key={ouverte.fichier}
            recette={ouverte.recette}
            fichier={ouverte.fichier}
            statut={ouverte.statut}
            contexte={contexte}
            licence={reglages.licence}
            surDupliquer={() => nouvelle(ouverte.fichier)}
            surEchelle={(v) => echelle(ouverte.fichier, v)}
            surSupprimer={() => supprimer(ouverte.fichier)}
            surComparer={peutComparer(ouverte.fichier, fichiers) ? () => aller({ ecran: "comparer", fichier: ouverte.fichier }) : undefined}
            annoncer={annoncer}
          />
        }
      />
    );
  } else {
    ecran = (
      <>
        <div className="seul-telephone"><ListeRecettes recettes={recettes} surOuvrir={ouvrir} surNouvelle={nouvelle} synchro={synchro} marques={marques} dates={dates} contexte={contexte} surImporter={importer} surReglages={() => aller({ ecran: "reglages" })} /></div>
        {/* Sur ordinateur, sans recette ouverte : l'état de la synchronisation (décidé le 3 décembre 2026). */}
        <div className="invitation seul-ordinateur">
          <h1 className="masque">Recettes</h1>
          <section className="carte pad etat-accueil" aria-labelledby="titre-etat-synchro">
            <h2 id="titre-etat-synchro" className="souligne">Synchronisation</h2>
            <p className={`statut ${ligne.niveau}`} role="status">{ligne.texte}</p>
            {connexion && (
              <ul className="lignes carte">
                <li><span className="grand">Nextcloud</span><span className="valeur">{hoteDe(connexion.adresse)}</span></li>
                <li><span className="grand">Dossier</span><span className="valeur">{connexion.dossier || "racine"}</span></li>
                <li><span className="grand">Recettes sur cet appareil</span><span className="valeur">{fichiers.length}</span></li>
                <li><span className="grand">À envoyer</span><span className="valeur">{aEnvoyer ? texteAEnvoyer(enAttente) : "rien"}</span></li>
              </ul>
            )}
            <div className="actions debut">
              {connexion && pret && <button type="button" className="bouton compact" disabled={sync.enCours} onClick={() => { void synchroniserMaintenant(); }}>Synchroniser maintenant</button>}
              <button type="button" className="bouton compact secondaire" onClick={() => aller({ ecran: "nextcloud" })}>{connexion ? "Nextcloud" : "Se connecter au Nextcloud"}</button>
            </div>
          </section>
          {/* Le symbole fixe : ici, rien n'attend, donc rien ne tourne (ticket n° 56). */}
          <Logo endroit="invitation" />
          <p className="discret">Choisissez une recette dans la liste, ou créez-en une.</p>
        </div>
      </>
    );
  }
  // La première lecture des recettes : la grande animation, seule à l'écran, comme dans le prototype.
  if (chargement && connexion) {
    return (
      <div className="appli seule">
        <main className="ecran"><Chargement ligne={texteDeLecture(connexion.adresse)} /></main>
        <Annonce texte={annonce?.texte ?? null} alerte={annonce?.alerte ?? false} action={annonce?.action} surFermer={() => setAnnonce(null)} />
      </div>
    );
  }
  const active = ouverte?.fichier ?? (edite && "fichier" in adresse ? adresse.fichier : adresse.ecran === "comparer" ? adresse.fichier : undefined);

  return (
    <div className="appli">
      <aside className="cote" aria-label="Recettes">
        <ListeRecettes recettes={recettes} active={active} surOuvrir={ouvrir} surNouvelle={nouvelle} synchro={synchro} marques={marques} dates={dates} compacte contexte={contexte} surImporter={importer} surReglages={() => aller({ ecran: "reglages" })} />
      </aside>
      <main className="ecran">{ecran}</main>
      <Annonce texte={annonce?.texte ?? null} alerte={annonce?.alerte ?? false} action={annonce?.action} surFermer={() => setAnnonce(null)} />
      <QuestionStatut question={question} fichiers={fichiers} contexte={contexte} surFermer={() => setQuestion(null)} surPasser={passer} surNouvelleVersion={nouvelleVersion} />
      {(() => {
        // La version figée, telle qu'elle est gardée, face à ce qui serait écrit : l'eau aux volumes définitifs.
        const b = aConfirmer ? brouillonDe(aConfirmer) : null;
        const avant = b?.origine ? fichierDe(b.origine) : undefined;
        return (
          <NouvelleVersion
            versions={aConfirmer && b && avant ? {
              avant: { recette: avant.recette, version: versionDe(avant.fichier), contexte: contexteEau(reglagesDe(avant.fichier, avant.recette), contexte) },
              apres: { recette: finaliserEau(b.recette, b.reglages, contexte), version: versionDe(aConfirmer), contexte: contexteEau(b.reglages, contexte) },
            } : null}
            surRetour={() => setAConfirmer(null)}
            surEnregistrer={() => { if (aConfirmer && enregistrer(aConfirmer)) setAConfirmer(null); }}
          />
        );
      })()}
      <QuestionDisparues
        ouverte={disparues !== null}
        question={questionDisparues((disparues ?? []).map((f) => fichiers.find((r) => r.fichier === f)?.recette.name ?? f), connexion?.dossier ?? "")}
        surChoix={repondreDisparues}
      />
      {/* Les matériels disparus : la même question, une fois celle des recettes répondue. */}
      <QuestionDisparues
        ouverte={materielsDisparus !== null && disparues === null}
        question={questionMaterielsDisparus((materielsDisparus ?? []).map((c) => materiels.find((m) => m.chemin === c)?.materiel.name ?? c), connexion?.dossier ?? "")}
        surChoix={repondreMaterielsDisparus}
      />
      <Fenetre ouverte={abandon !== null} titre="Abandonner les modifications ?" surFermer={() => setAbandon(null)}>
        <p>Ce que vous avez changé depuis l’ouverture de l’éditeur sera perdu.</p>
        <div className="actions">
          <button type="button" className="bouton danger" onClick={abandonner}>Abandonner les modifications</button>
          <button type="button" className="bouton secondaire" onClick={() => setAbandon(null)}>Continuer à modifier</button>
        </div>
      </Fenetre>
    </div>
  );
}

/** Les fenêtres du statut : recette figée, passage en production, archivage (textes du prototype). */
function QuestionStatut({ question, fichiers, contexte, surFermer, surPasser, surNouvelleVersion }: {
  question: { fichier: string; quoi: "figee" | "production" | "archivee" } | null;
  fichiers: FichierRecette[];
  contexte: Contexte;
  surFermer: () => void;
  surPasser: (fichier: string, vers: Statut) => void;
  surNouvelleVersion: (fichier: string) => void;
}) {
  const f = question ? fichiers.find((x) => x.fichier === question.fichier) : undefined;
  const nomVersion = f ? `« ${f.recette.name} » v${versionDe(f.fichier)}` : "";
  const suivante = f ? fichierDeLaVersionSuivante(f.fichier, fichiers) : "";
  let titre = "", corps: React.ReactNode = null;
  if (f && question?.quoi === "figee") {
    const enProduction = f.statut === "production";
    titre = `« ${f.recette.name} » est ${enProduction ? "en production" : "archivée"}`;
    corps = (
      <>
        <p>Elle ne se modifie plus : c’est la recette {enProduction ? "que l’on brasse" : "gardée pour mémoire"}. Les changements vont dans une nouvelle version, en test ; celle-ci reste telle quelle.</p>
        <div className="actions">
          <button type="button" className="bouton" onClick={() => surNouvelleVersion(f.fichier)}>Créer la version {versionDe(suivante)}</button>
          <button type="button" className="bouton secondaire" onClick={surFermer}>Annuler</button>
        </div>
      </>
    );
  } else if (f && question?.quoi === "production") {
    const ancienne = enProductionDansLaFamille(f.fichier, fichiers);
    const aCorriger = alertesDe(f.recette, analyserRecette(f.recette, contexte)).filter((a) => a.niveau === "mauvais");
    titre = `Passer ${nomVersion} en production ?`;
    corps = (
      <>
        <p>Elle sera figée et rangée dans recettes/production/.{ancienne && ` La version ${versionDe(ancienne.fichier)}, aujourd’hui en production, partira dans les archives.`}</p>
        {aCorriger.length > 0 && (
          <>
            <ListeAlertes alertes={aCorriger} />
            <p className="discret">Ces points restent à corriger ; ils n’empêchent pas le passage.</p>
          </>
        )}
        <div className="actions">
          <button type="button" className="bouton" onClick={() => surPasser(f.fichier, "production")}>Passer en production</button>
          <button type="button" className="bouton secondaire" onClick={surFermer}>Annuler</button>
        </div>
      </>
    );
  } else if (f && question?.quoi === "archivee") {
    titre = `Archiver ${nomVersion} ?`;
    corps = (
      <>
        <p>Elle part dans recettes/archives/, en lecture seule. On peut toujours la reprendre dans une nouvelle version.</p>
        <div className="actions">
          <button type="button" className="bouton" onClick={() => surPasser(f.fichier, "archivee")}>Archiver</button>
          <button type="button" className="bouton secondaire" onClick={surFermer}>Annuler</button>
        </div>
      </>
    );
  }
  return <Fenetre ouverte={!!f && !!question} titre={titre} surFermer={surFermer}>{corps}</Fenetre>;
}

/** Ce qu'une synchronisation doit faire de ce qui a disparu du Nextcloud : les réponses aux questions, ou un autre dossier rejoint. */
interface Reponses { recettes?: OptionsSynchro["disparues"]; materiels?: OptionsDocuments["disparus"]; rejoindre?: boolean }

/**
 * La question des recettes ou des matériels disparus du Nextcloud en masse (`retraitEnMasse`, synchro.ts et
 * documents.ts) : les renvoyer là-bas, les retirer d'ici, ou décider plus tard. Fermer la fenêtre, c'est « plus
 * tard » : rien n'est retiré sans réponse.
 */
function QuestionDisparues({ ouverte, question, surChoix }: { ouverte: boolean; question: { titre: string; texte: string }; surChoix: (choix: "retirer" | "renvoyer" | "plus-tard") => void }) {
  return (
    <Fenetre ouverte={ouverte} titre={question.titre} surFermer={() => surChoix("plus-tard")}>
      <p>{question.texte}</p>
      <div className="actions colonne">
        <button type="button" className="bouton" onClick={() => surChoix("renvoyer")}>Renvoyer sur le Nextcloud</button>
        <button type="button" className="bouton danger" onClick={() => surChoix("retirer")}>Retirer de cet appareil</button>
        <button type="button" className="bouton secondaire" onClick={() => surChoix("plus-tard")}>Plus tard</button>
      </div>
    </Fenetre>
  );
}
