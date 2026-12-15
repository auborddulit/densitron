// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La synchronisation des documents qui ne sont pas des recettes (étape 7) : le matériel, un fichier BeerJSON par
// profil dans materiel/, et les réglages, un fichier « reglages-densitron.json » à côté de recettes/. Mêmes règles que
// pour les recettes (synchro.ts) : ETag, If-Match, If-None-Match: *, rien n'est jamais écrasé.
//
// Quand un document a changé ici et ailleurs à la fois :
//   - les réglages se fusionnent clé par clé (chaque appareil garde les réglages qu'il a changés) ;
//   - un matériel garde la version du Nextcloud, et celle de l'appareil devient un second matériel, « (téléphone) »
//     ou « (ordinateur) », à envoyer : rien n'est perdu, l'utilisateur supprime celui qu'il ne veut pas. C'est la même
//     cuve : la copie reçoit le volume sous le faux fond du matériel d'origine, s'il en a un (ticket n° 105).
//
// Aucun DELETE ne part sans If-Match (ticket n° 50) : un document supprimé ici dont l'ETag n'est pas connu est d'abord
// lu (GET) et comparé au texte gardé dans son suivi ; le même, il part avec l'ETag de la version lue ; un autre, il
// n'est pas supprimé et revient sur l'appareil ; sans aucun ETag, rien ne part, la synchronisation suivante réessaie.
//
// Quand un document a disparu du Nextcloud sans rien avoir à envoyer (ticket n° 49) :
//   - les réglages ne s'effacent jamais de l'appareil : ils sont renvoyés ;
//   - les matériels suivent la règle des recettes (`retraitEnMasse`) : un matériel supprimé ailleurs se retire, mais
//     si le dossier materiel/ a disparu, ou au moins deux matériels et plus de la moitié, ils restent sur l'appareil
//     (`SuiviDocument.disparu`), le rapport les nomme, et l'utilisateur choisit de les renvoyer ou de les retirer ;
//   - rejoindre un autre dossier (`rejoindre`) retire les uns et les autres : c'est ce qu'on a demandé.

import { cheminDuMateriel, lireFichierMateriel, texteDuMateriel } from "../recettes/materiel.ts";
import {
  changerSousFauxFond, fusionnerReglages, lireReglagesDuTexte, NOM_DU_FICHIER_REGLAGES, texteDesReglages, volumeSousFauxFondDe, type CleReglage,
} from "../recettes/reglages.ts";
import { CORPS_PROPFIND, lireDossier, lireEntrees } from "./propfind.ts";
import { retraitEnMasse } from "./synchro.ts";
import { enTete, ErreurNextcloud, etagNet, type ReponseDav, type Transport } from "./transport.ts";

export const CHEMIN_REGLAGES = NOM_DU_FICHIER_REGLAGES;
export const DOSSIER_MATERIEL = "materiel/";

/** Ce que l'appareil sait d'un document sur le Nextcloud. */
export interface SuiviDocument {
  /** L'ETag de la dernière version vue là-bas ; null si le document n'y est pas encore. */
  etag: string | null;
  aEnvoyer: boolean;
  /** Supprimé sur l'appareil : à mettre à la corbeille du Nextcloud. */
  supprime?: boolean;
  /**
   * Le texte du document supprimé, gardé à côté jusqu'à ce que la suppression soit partie (ticket n° 50), pour le
   * comparer à la version du Nextcloud quand l'ETag n'est pas connu.
   */
  texte?: string;
  /** Pour les réglages : les clés changées ici depuis le dernier envoi. */
  changees?: CleReglage[];
  /**
   * Un matériel disparu du Nextcloud en masse (`retraitEnMasse`) : gardé sur l'appareil tant que l'utilisateur n'a pas
   * choisi de le retirer ou de le renvoyer.
   */
  disparu?: true;
}

/** Les documents de l'appareil, par chemin relatif au dossier (« materiel/salle.beerjson », « reglages-densitron.json »). */
export interface EtatDocuments { textes: Record<string, string>; suivis: Record<string, SuiviDocument> }
export const ETAT_DOCUMENTS_VIDE: EtatDocuments = { textes: {}, suivis: {} };

export interface MagasinDocuments { lire(): EtatDocuments; modifier(f: (e: EtatDocuments) => EtatDocuments): void }
export interface OptionsDocuments {
  dossier: string;
  appareil: string;
  /**
   * Que faire des matériels disparus du Nextcloud sans rien avoir à envoyer :
   * - « demander » (par défaut) : les retirer de l'appareil, sauf s'ils disparaissent en masse (`retraitEnMasse`) ;
   *   ceux-là restent, et le rapport les nomme ;
   * - « retirer » : les retirer de l'appareil ;
   * - « renvoyer » : les remettre sur le Nextcloud.
   * Les réglages, eux, sont toujours renvoyés.
   */
  disparus?: "demander" | "retirer" | "renvoyer";
  /** On rejoint un autre dossier : l'appareil quitte les matériels et les réglages de l'ancien, sans question. */
  rejoindre?: boolean;
}
export interface RapportDocuments {
  recus: number;
  envoyes: number;
  conflits: number;
  /** Les matériels disparus du Nextcloud en masse (leurs chemins), gardés sur l'appareil en attendant un choix. */
  disparus: string[];
}

// ── Les changements faits sur l'appareil ──────────────────────────────────────────────────────────────────────────

/** Écrit un document sur l'appareil, à envoyer ; pour les réglages, note les clés changées. */
export function ecrireDocument(e: EtatDocuments, chemin: string, texte: string, changees: CleReglage[] = []): EtatDocuments {
  const s = e.suivis[chemin] ?? { etag: null, aEnvoyer: true };
  const toutes = [...new Set([...(s.changees ?? []), ...changees])];
  return {
    textes: { ...e.textes, [chemin]: texte },
    suivis: { ...e.suivis, [chemin]: { etag: s.etag, aEnvoyer: true, ...(toutes.length ? { changees: toutes } : {}) } },
  };
}

/** Supprime un document : tout de suite s'il n'est pas encore sur le Nextcloud, sinon à la prochaine synchronisation. */
export function supprimerDocument(e: EtatDocuments, chemin: string): EtatDocuments {
  const s = e.suivis[chemin];
  const { [chemin]: _t, ...textes } = e.textes;
  if (!s || s.etag === null) {
    const { [chemin]: _s, ...suivis } = e.suivis;
    return { textes, suivis };
  }
  const texte = e.textes[chemin];
  return { textes, suivis: { ...e.suivis, [chemin]: { ...s, supprime: true, aEnvoyer: false, ...(texte !== undefined ? { texte } : {}) } } };
}

/**
 * Le volume sous le faux fond d'un matériel, dans les réglages de l'appareil (ticket n° 105) : réglé, ou retiré avec
 * null ; la clé changée est notée, pour la fusion. Rien ne s'écrit quand l'entrée est déjà celle-là.
 */
export function avecSousFauxFond(e: EtatDocuments, chemin: string, litres: number | null): EtatDocuments {
  const avant = lireReglagesDuTexte(e.textes[CHEMIN_REGLAGES] ?? null);
  if (volumeSousFauxFondDe(avant, chemin) === litres) return e;
  const { reglages, cle } = changerSousFauxFond(avant, chemin, litres);
  return ecrireDocument(e, CHEMIN_REGLAGES, texteDesReglages(reglages), [cle]);
}

export const aEnvoyerDocuments = (e: EtatDocuments): number =>
  Object.entries(e.suivis).filter(([, s]) => s.aEnvoyer || s.supprime || s.etag === null).length;

// ── La synchronisation ────────────────────────────────────────────────────────────────────────────────────────────

const net = (dossier: string) => dossier.replace(/^\/+|\/+$/g, "");
const prefixe = (o: OptionsDocuments) => (net(o.dossier) ? `${net(o.dossier)}/` : "");
const etagDe = (r: ReponseDav) => etagNet(enTete(r, "etag") ?? enTete(r, "oc-etag"));

function controler(r: ReponseDav, attendus: number[], quoi: string): void {
  if (attendus.includes(r.statut)) return;
  if (r.statut === 401) throw new ErreurNextcloud("refuse", "Le Nextcloud refuse ce compte ou ce mot de passe d’application.");
  if (r.statut === 403) throw new ErreurNextcloud("refuse", `Le Nextcloud n’autorise pas ${quoi}.`);
  throw new ErreurNextcloud("serveur", `Le Nextcloud a répondu ${r.statut} pour ${quoi}.`);
}

/** Les documents du Nextcloud et leur ETag : les matériels de materiel/ et le fichier de réglages ; et si materiel/ manquait. */
async function lister(t: Transport, o: OptionsDocuments): Promise<{ distants: Map<string, string | null>; dossierAbsent: boolean }> {
  const distants = new Map<string, string | null>();
  const base = prefixe(o);
  const dossier = `${base}${DOSSIER_MATERIEL}`;
  const r = await t.requete({ methode: "PROPFIND", chemin: dossier, enTetes: [["Depth", "1"], ["Content-Type", "application/xml; charset=utf-8"]], corps: CORPS_PROPFIND });
  const dossierAbsent = r.statut === 404;
  if (dossierAbsent) {
    const m = await t.requete({ methode: "MKCOL", chemin: dossier });
    controler(m, [201, 405], "de créer le dossier du matériel");
  } else {
    controler(r, [207], "de lire le dossier du matériel");
    for (const x of lireDossier(r.corps, dossier)) if (!x.dossier && x.nom.endsWith(".beerjson")) distants.set(`${DOSSIER_MATERIEL}${x.nom}`, x.etag);
  }
  const g = await t.requete({ methode: "PROPFIND", chemin: `${base}${CHEMIN_REGLAGES}`, enTetes: [["Depth", "0"], ["Content-Type", "application/xml; charset=utf-8"]], corps: CORPS_PROPFIND });
  if (g.statut === 207) {
    const x = lireEntrees(g.corps).find((y) => y.nom === CHEMIN_REGLAGES);
    if (x) distants.set(CHEMIN_REGLAGES, x.etag);
  } else controler(g, [404], "de lire les réglages");
  return { distants, dossierAbsent };
}

export async function synchroniserDocuments(t: Transport, m: MagasinDocuments, o: OptionsDocuments): Promise<RapportDocuments> {
  const rapport: RapportDocuments = { recus: 0, envoyes: 0, conflits: 0, disparus: [] };
  const { distants, dossierAbsent } = await lister(t, o);
  const url = (c: string) => `${prefixe(o)}${c}`;
  const avecSuivi = (e: EtatDocuments, c: string, s: SuiviDocument | null, texte?: string): EtatDocuments => {
    const suivis = { ...e.suivis }, textes = { ...e.textes };
    if (s) suivis[c] = s; else delete suivis[c];
    if (texte !== undefined) textes[c] = texte;
    if (!s) delete textes[c];
    return { textes, suivis };
  };
  /** Après un envoi : l'ETag reçu ; un changement fait pendant l'envoi reste à envoyer, avec ses clés. */
  const apresEnvoi = (x: EtatDocuments, c: string, etag: string | null, envoye: string): EtatDocuments => {
    const encore = x.textes[c] !== envoye, changees = x.suivis[c]?.changees;
    return avecSuivi(x, c, { etag, aEnvoyer: encore, ...(encore && changees ? { changees } : {}) });
  };
  const lire = async (c: string) => {
    const r = await t.requete({ methode: "GET", chemin: url(c) });
    if (r.statut === 404) return null;
    controler(r, [200], "de lire un document");
    return { texte: r.corps, etag: etagDe(r) };
  };
  /** Envoie le texte de l'appareil : neuf (If-None-Match: *) ou sur la version connue (If-Match). */
  const envoyer = async (c: string, texte: string, etag: string | null): Promise<ReponseDav> => {
    const enTetes: [string, string][] = [["Content-Type", "application/json"], etag ? ["If-Match", `"${etag}"`] : ["If-None-Match", "*"]];
    let r = await t.requete({ methode: "PUT", chemin: url(c), enTetes, corps: texte });
    if (r.statut === 409 && c.startsWith(DOSSIER_MATERIEL)) {
      controler(await t.requete({ methode: "MKCOL", chemin: url(DOSSIER_MATERIEL) }), [201, 405], "de créer le dossier du matériel");
      r = await t.requete({ methode: "PUT", chemin: url(c), enTetes, corps: texte });
    }
    return r;
  };
  /** Le document a changé ici et là-bas. */
  const diverger = async (c: string, recu: { texte: string; etag: string | null }): Promise<void> => {
    const e = m.lire();
    const ici = e.textes[c] ?? "";
    const s = e.suivis[c]!;
    rapport.conflits++;
    if (c === CHEMIN_REGLAGES) {
      const fusion = texteDesReglages(fusionnerReglages(lireReglagesDuTexte(recu.texte), lireReglagesDuTexte(ici), s.changees ?? []));
      const r = await envoyer(c, fusion, recu.etag);
      if (r.statut === 412) return; // encore changé là-bas : la prochaine synchronisation refera la fusion
      controler(r, [200, 201, 204], "d’enregistrer les réglages");
      m.modifier((x) => avecSuivi(x, c, { etag: etagDe(r), aEnvoyer: false }, fusion));
      return;
    }
    // Un matériel : l'appareil prend la version du Nextcloud, et la sienne devient un second matériel.
    const materiel = lireFichierMateriel(ici);
    m.modifier((x) => {
      let y = avecSuivi(x, c, { etag: recu.etag, aEnvoyer: false }, recu.texte);
      if (materiel) {
        const nom = `${materiel.name} (${o.appareil})`;
        const copie = cheminDuMateriel(nom, [...Object.keys(y.textes), ...distants.keys()]);
        y = ecrireDocument(y, copie, texteDuMateriel({ ...materiel, name: nom }));
        // La même cuve : la copie reprend le volume sous le faux fond du matériel d'origine, s'il en a un.
        const litres = volumeSousFauxFondDe(lireReglagesDuTexte(y.textes[CHEMIN_REGLAGES] ?? null), c);
        if (litres !== null) y = avecSousFauxFond(y, copie, litres);
      }
      return y;
    });
  };

  // Les matériels disparus du Nextcloud sans rien avoir à envoyer : en masse, on ne les retire pas sans le demander.
  const avant = m.lire();
  const suivis = Object.entries(avant.suivis).filter(([c, s]) => c.startsWith(DOSSIER_MATERIEL) && s.etag !== null && !s.supprime && avant.textes[c] !== undefined);
  const partis = suivis.filter(([c, s]) => !s.aEnvoyer && !distants.has(c));
  const enMasse = retraitEnMasse(partis.length, suivis.length, dossierAbsent);
  const disparus = o.disparus ?? "demander";

  // 1. Les documents de l'appareil.
  for (const c of Object.keys(m.lire().suivis)) {
    const e = m.lire();
    let s = e.suivis[c];
    if (!s) continue;
    const labas = distants.has(c), etagLabas = distants.get(c) ?? null;
    if (labas && s.disparu) {
      // Il a reparu là-bas : plus rien à demander.
      const { disparu: _reparu, ...sansMarque } = s;
      s = sansMarque;
      m.modifier((x) => avecSuivi(x, c, sansMarque));
    }
    if (s.supprime) {
      if (labas) {
        let etag = s.etag;
        if (!etag) {
          // Sans ETag connu, la version du Nextcloud est lue et comparée au texte gardé avec la suppression.
          const recu = await lire(c);
          if (recu && (s.texte === undefined || recu.texte !== s.texte)) {
            // Une autre version, ou rien à comparer : il n'est pas jeté, il revient sur l'appareil.
            m.modifier((x) => avecSuivi(x, c, { etag: recu.etag, aEnvoyer: false }, recu.texte));
            rapport.recus++;
            continue;
          }
          // Le Nextcloud ne donne aucun ETag : rien ne part, la suppression attend la synchronisation suivante.
          if (recu && !recu.etag) continue;
          etag = recu?.etag ?? null;
        }
        const r = etag ? await t.requete({ methode: "DELETE", chemin: url(c), enTetes: [["If-Match", `"${etag}"`]] }) : null;
        if (r?.statut === 412) {
          // Modifié ailleurs entre-temps : on ne le jette pas, il revient sur l'appareil.
          const recu = await lire(c);
          if (recu) m.modifier((x) => avecSuivi(x, c, { etag: recu.etag, aEnvoyer: false }, recu.texte));
          rapport.recus++;
          continue;
        }
        if (r && r.statut !== 404) controler(r, [200, 204], "de mettre un document à la corbeille");
      }
      m.modifier((x) => avecSuivi(x, c, null));
      distants.delete(c);
      continue;
    }
    const texte = e.textes[c];
    if (texte === undefined) { m.modifier((x) => avecSuivi(x, c, null)); continue; }
    if (s.etag === null || !labas) {
      if (s.etag !== null && !s.aEnvoyer) {
        // Disparu du Nextcloud, rien à envoyer. En rejoignant un autre dossier, l'appareil le quitte.
        if (o.rejoindre) { m.modifier((x) => avecSuivi(x, c, null)); continue; }
        if (c !== CHEMIN_REGLAGES && disparus !== "renvoyer") {
          // Un matériel supprimé ailleurs se retire ; en masse, il reste et on demande d'abord.
          if (disparus === "demander" && (enMasse || s.disparu)) {
            rapport.disparus.push(c);
            if (!s.disparu) m.modifier((x) => avecSuivi(x, c, { ...x.suivis[c]!, disparu: true }));
          } else m.modifier((x) => avecSuivi(x, c, null));
          continue;
        }
        // Les réglages ne s'effacent jamais de l'appareil, et un matériel qu'on a choisi de renvoyer : ils repartent.
      }
      const r = await envoyer(c, texte, null);
      if (r.statut === 412) {
        const recu = await lire(c);
        if (recu && recu.texte === texte) m.modifier((x) => avecSuivi(x, c, { etag: recu.etag, aEnvoyer: false }));
        else if (recu) await diverger(c, recu);
        continue;
      }
      controler(r, [200, 201, 204], "d’enregistrer un document");
      m.modifier((x) => apresEnvoi(x, c, etagDe(r), texte));
      rapport.envoyes++;
      continue;
    }
    if (etagLabas !== s.etag) {
      const recu = await lire(c);
      if (!recu) continue;
      if (s.aEnvoyer && recu.texte !== texte) await diverger(c, recu);
      else {
        m.modifier((x) => avecSuivi(x, c, { etag: recu.etag ?? etagLabas, aEnvoyer: false }, recu.texte));
        if (recu.texte !== texte) rapport.recus++;
      }
      continue;
    }
    if (s.aEnvoyer) {
      const r = await envoyer(c, texte, s.etag);
      if (r.statut === 412 || r.statut === 404) {
        const recu = await lire(c);
        if (recu) await diverger(c, recu);
        continue;
      }
      controler(r, [200, 201, 204], "d’enregistrer un document");
      m.modifier((x) => apresEnvoi(x, c, etagDe(r), texte));
      rapport.envoyes++;
    }
  }

  // 2. Les documents venus d'ailleurs.
  for (const c of distants.keys()) {
    if (m.lire().suivis[c]) continue;
    const recu = await lire(c);
    if (!recu) continue;
    m.modifier((x) => avecSuivi(x, c, { etag: recu.etag ?? distants.get(c) ?? null, aEnvoyer: false }, recu.texte));
    rapport.recus++;
  }
  return rapport;
}
