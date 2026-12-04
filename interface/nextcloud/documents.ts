// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La synchronisation des documents qui ne sont pas des recettes (étape 7) : le matériel, un fichier BeerJSON par
// profil dans materiel/, et les réglages, un fichier « reglages-densitron.json » à côté de recettes/. Mêmes règles que
// pour les recettes (synchro.ts) : ETag, If-Match, If-None-Match: *, rien n'est jamais écrasé.
//
// Quand un document a changé ici et ailleurs à la fois :
//   - les réglages se fusionnent clé par clé (chaque appareil garde les réglages qu'il a changés) ;
//   - un matériel garde la version du Nextcloud, et celle de l'appareil devient un second matériel, « (téléphone) »
//     ou « (ordinateur) », à envoyer : rien n'est perdu, l'utilisateur supprime celui qu'il ne veut pas.

import { cheminDuMateriel, lireFichierMateriel, texteDuMateriel } from "../recettes/materiel.ts";
import { fusionnerReglages, lireReglagesDuTexte, NOM_DU_FICHIER_REGLAGES, texteDesReglages, type CleReglage } from "../recettes/reglages.ts";
import { CORPS_PROPFIND, lireDossier, lireEntrees } from "./propfind.ts";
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
  /** Pour les réglages : les clés changées ici depuis le dernier envoi. */
  changees?: CleReglage[];
}

/** Les documents de l'appareil, par chemin relatif au dossier (« materiel/salle.beerjson », « reglages-densitron.json »). */
export interface EtatDocuments { textes: Record<string, string>; suivis: Record<string, SuiviDocument> }
export const ETAT_DOCUMENTS_VIDE: EtatDocuments = { textes: {}, suivis: {} };

export interface MagasinDocuments { lire(): EtatDocuments; modifier(f: (e: EtatDocuments) => EtatDocuments): void }
export interface OptionsDocuments { dossier: string; appareil: string }
export interface RapportDocuments { recus: number; envoyes: number; conflits: number }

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
  return { textes, suivis: { ...e.suivis, [chemin]: { ...s, supprime: true, aEnvoyer: false } } };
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

/** Les documents du Nextcloud et leur ETag : les matériels de materiel/ et le fichier de réglages. */
async function lister(t: Transport, o: OptionsDocuments): Promise<Map<string, string | null>> {
  const distants = new Map<string, string | null>();
  const base = prefixe(o);
  const dossier = `${base}${DOSSIER_MATERIEL}`;
  const r = await t.requete({ methode: "PROPFIND", chemin: dossier, enTetes: [["Depth", "1"], ["Content-Type", "application/xml; charset=utf-8"]], corps: CORPS_PROPFIND });
  if (r.statut === 404) {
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
  return distants;
}

export async function synchroniserDocuments(t: Transport, m: MagasinDocuments, o: OptionsDocuments): Promise<RapportDocuments> {
  const rapport: RapportDocuments = { recus: 0, envoyes: 0, conflits: 0 };
  const distants = await lister(t, o);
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
      }
      return y;
    });
  };

  // 1. Les documents de l'appareil.
  for (const c of Object.keys(m.lire().suivis)) {
    const e = m.lire();
    const s = e.suivis[c];
    if (!s) continue;
    const labas = distants.has(c), etagLabas = distants.get(c) ?? null;
    if (s.supprime) {
      if (labas) {
        const r = await t.requete({ methode: "DELETE", chemin: url(c), enTetes: s.etag ? [["If-Match", `"${s.etag}"`]] : [] });
        if (r.statut === 412) {
          // Modifié ailleurs entre-temps : on ne le jette pas, il revient sur l'appareil.
          const recu = await lire(c);
          if (recu) m.modifier((x) => avecSuivi(x, c, { etag: recu.etag, aEnvoyer: false }, recu.texte));
          rapport.recus++;
          continue;
        }
        if (r.statut !== 404) controler(r, [200, 204], "de mettre un document à la corbeille");
      }
      m.modifier((x) => avecSuivi(x, c, null));
      distants.delete(c);
      continue;
    }
    const texte = e.textes[c];
    if (texte === undefined) { m.modifier((x) => avecSuivi(x, c, null)); continue; }
    if (s.etag === null || !labas) {
      if (s.etag !== null && !s.aEnvoyer) {
        // Supprimé ailleurs, rien à envoyer : retiré de l'appareil.
        m.modifier((x) => avecSuivi(x, c, null));
        continue;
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
