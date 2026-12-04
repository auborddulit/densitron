// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un faux Nextcloud pour les essais : un serveur WebDAV en mémoire qui tient les règles dont la synchronisation
// dépend (cahier, « Stockage sur Nextcloud ») :
//
// - PROPFIND d'un dossier (profondeur 0 ou 1), avec un ETag par entrée, au format de Nextcloud, et la date de
//   modification de chaque fichier (`getlastmodified`) quand la requête la demande ; chaque écriture avance l'heure du
//   serveur (`maintenant`) d'une seconde et la donne au fichier, un déplacement garde la date, comme Nextcloud, sauf
//   `dateChangeAuDeplacement` ;
// - PUT avec If-None-Match: * (refus si le fichier existe) ou If-Match (refus si l'ETag a changé), 412 dans les deux cas ;
// - DELETE et MOVE avec If-Match ; MOVE avec Overwrite: F refuse d'écraser ; MOVE d'un dossier entier ;
// - MKCOL ; un fichier ne se crée pas dans un dossier absent (409) ;
// - mot de passe refusé (401), réseau coupé (erreur « reseau ») ;
// - un ETag neuf à chaque écriture ; DELETE garde le fichier dans une corbeille, comme Nextcloud, avec son contenu
//   (`jetes`), pour qu'un essai vérifie quelle version s'y trouve ; écraser ou déplacer un fichier n'y met rien ;
// - une réponse perdue (`reponsePerdueA`) : la requête est faite là-bas, mais l'appareil ne reçoit qu'une panne ;
// - à la demande d'un essai (`exigeIfMatch`, ticket n° 50), le refus de tout DELETE et de tout MOVE sans If-Match (428),
//   noté dans `sansIfMatch` ; et un serveur qui tait ses ETags (`etagsTus`), dans la liste ou partout.
//
// Il tient aussi la règle de la passerelle (src-tauri/src/nextcloud.rs, `verifier_chemin`) : hors des fichiers de
// Densitron, rien ne se lit, ne s'écrit, ne se jette ni ne se déplace. Une requête que la passerelle refuserait
// n'atteint donc pas ce faux Nextcloud : les essais de la page échouent comme l'appli échouerait. Les deux règles se
// vérifient contre la même table (src-tauri/essais/regles-des-chemins.json).

import { CORPS_PROPFIND } from "./propfind.ts";
import { ErreurNextcloud, etagNet, type ReponseDav, type RequeteDav, type Transport } from "./transport.ts";

type Nature = "recette" | "materiel" | "reglages" | "dossier-recettes" | "dossier-materiel";
const DOSSIERS_DE_STATUT = ["brouillons", "essais", "production", "archives"];

/** La nature d'un chemin et le dossier de Densitron où il se trouve, comme `nature` dans la passerelle. */
function natureDuChemin(chemin: string): { nature: Nature; dossier: string } | null {
  const estDossier = chemin.endsWith("/");
  const morceaux = chemin.replace(/\/+$/, "").split("/");
  const n = morceaux.length;
  const avant = (k: number) => morceaux.slice(0, n - k).join("/");
  const beerjson = (nom: string) => nom.length > ".beerjson".length && nom.endsWith(".beerjson");
  const dernier = morceaux[n - 1]!;
  if (estDossier) {
    if (dernier === "recettes") return { nature: "dossier-recettes", dossier: avant(1) };
    if (dernier === "materiel") return { nature: "dossier-materiel", dossier: avant(1) };
    return null;
  }
  if (n >= 3 && morceaux[n - 3] === "recettes" && DOSSIERS_DE_STATUT.includes(morceaux[n - 2]!) && beerjson(dernier)) return { nature: "recette", dossier: avant(3) };
  if (n >= 2 && morceaux[n - 2] === "materiel" && beerjson(dernier)) return { nature: "materiel", dossier: avant(2) };
  if (dernier === "reglages-densitron.json") return { nature: "reglages", dossier: avant(1) };
  return null;
}

/** La passerelle laisserait-elle partir cette requête ? Même règle que `verifier_chemin` (src-tauri/src/nextcloud.rs). */
export function permisParLaPasserelle(r: Pick<RequeteDav, "methode" | "chemin" | "destination">): boolean {
  const a = natureDuChemin(r.chemin);
  switch (r.methode) {
    case "PROPFIND":
    case "MKCOL":
      return true;
    case "GET":
    case "PUT":
    case "DELETE":
      return a?.nature === "recette" || a?.nature === "materiel" || a?.nature === "reglages";
    case "MOVE": {
      const b = r.destination === undefined ? null : natureDuChemin(r.destination);
      if (!a || !b || a.nature !== b.nature) return false;
      return a.nature === "recette" ? a.dossier === b.dossier : a.nature !== "materiel";
    }
  }
}

export class FauxNextcloud implements Transport {
  fichiers = new Map<string, { contenu: string; etag: string; modifie: number }>();
  /** L'heure du serveur, en millisecondes : celle du dernier fichier écrit. Chaque écriture l'avance d'une seconde. */
  maintenant = Date.UTC(2026, 11, 3, 9, 0, 0);
  /** Un serveur qui met la date d'un fichier déplacé à l'heure du déplacement (Nextcloud la garde). */
  dateChangeAuDeplacement = false;
  dossiers = new Set<string>([""]);
  /** La corbeille : chaque fichier supprimé (DELETE), dans l'ordre, avec le contenu qu'il avait. */
  jetes: { chemin: string; contenu: string }[] = [];
  /** Les chemins des fichiers de la corbeille. */
  get corbeille(): string[] { return this.jetes.map((x) => x.chemin); }
  journal: string[] = [];
  horsLigne = false;
  motDePasseRefuse = false;
  /** Une panne à la n-ième requête (pour couper le réseau au milieu d'une synchronisation). */
  coupureA: number | null = null;
  /** La réponse à la n-ième requête se perd : le Nextcloud a fait ce qu'on lui demandait, l'appareil reçoit une panne. */
  reponsePerdueA: number | null = null;
  /** Refuse tout DELETE et tout MOVE qui arrive sans If-Match (428), et le note dans `sansIfMatch`. */
  exigeIfMatch = false;
  /** Les DELETE et les MOVE arrivés sans If-Match, qu'ils aient été refusés ou non. */
  sansIfMatch: string[] = [];
  /** Un serveur qui ne donne pas ses ETags : dans la liste (PROPFIND) seulement, ou partout (GET et PUT aussi). */
  etagsTus: "liste" | "partout" | null = null;
  private compteur = 0;

  private nouvelEtag() {
    this.compteur += 1;
    this.maintenant += 1000;
    return `e${this.compteur}`;
  }

  /** Écrit un fichier « ailleurs », comme un autre appareil : crée les dossiers au besoin. */
  ecrireAilleurs(chemin: string, contenu: string): string {
    const morceaux = chemin.split("/");
    for (let i = 1; i < morceaux.length; i++) this.dossiers.add(morceaux.slice(0, i).join("/"));
    const etag = this.nouvelEtag();
    this.fichiers.set(chemin, { contenu, etag, modifie: this.maintenant });
    return etag;
  }

  supprimerAilleurs(chemin: string) {
    this.fichiers.delete(chemin);
  }

  deplacerAilleurs(de: string, vers: string) {
    const f = this.fichiers.get(de);
    if (!f) throw new Error(`absent : ${de}`);
    this.fichiers.delete(de);
    this.fichiers.set(vers, f);
  }

  async requete(r: RequeteDav): Promise<ReponseDav> {
    // La passerelle refuse avant d'envoyer : rien n'arrive au Nextcloud, et la page reçoit son refus.
    if (!permisParLaPasserelle(r)) throw new ErreurNextcloud("serveur", `chemin: ${r.methode} hors des fichiers de Densitron : ${r.chemin}`);
    this.journal.push(`${r.methode} ${r.chemin}${r.destination ? ` → ${r.destination}` : ""}`);
    if (this.coupureA !== null && this.journal.length >= this.coupureA) this.horsLigne = true;
    if (this.horsLigne) throw new ErreurNextcloud("reseau", "Le Nextcloud ne répond pas.");
    const reponse = this.repondre(r);
    if (this.reponsePerdueA !== null && this.journal.length === this.reponsePerdueA) throw new ErreurNextcloud("reseau", "Le Nextcloud ne répond pas.");
    return reponse;
  }

  private repondre(r: RequeteDav): ReponseDav {
    if (this.motDePasseRefuse) return { statut: 401, enTetes: [], corps: "" };
    const h = (nom: string) => r.enTetes?.find(([n]) => n.toLowerCase() === nom)?.[1] ?? null;
    const chemin = r.chemin.replace(/\/$/, "");
    const parent = chemin.includes("/") ? chemin.slice(0, chemin.lastIndexOf("/")) : "";
    const f = this.fichiers.get(chemin);
    const ifMatch = etagNet(h("if-match"));
    const tu = this.etagsTus === "partout";
    const rep = (statut: number, enTetes: [string, string][] = [], corps = ""): ReponseDav => ({ statut, enTetes: tu ? enTetes.filter(([n]) => !/etag/.test(n)) : enTetes, corps });
    if ((r.methode === "DELETE" || r.methode === "MOVE") && ifMatch === null) {
      this.sansIfMatch.push(this.journal[this.journal.length - 1]!);
      if (this.exigeIfMatch) return rep(428);
    }

    switch (r.methode) {
      case "PROPFIND": {
        // La date n'est donnée que si la requête la demande, comme un vrai serveur WebDAV.
        const date = (x: { modifie: number }) => (/getlastmodified/.test(r.corps ?? "") ? x.modifie : null);
        if (!this.dossiers.has(chemin)) return f && h("depth") === "0" ? rep(207, [], this.multistatus([[chemin, f.etag, false, date(f)]])) : rep(404);
        const entrees: [string, string, boolean, number | null][] = [[chemin, "d", true, null]];
        if (h("depth") !== "0") {
          for (const d of this.dossiers) if (d !== chemin && this.parentDe(d) === chemin) entrees.push([d, "d", true, null]);
          for (const [c, x] of this.fichiers) if (this.parentDe(c) === chemin) entrees.push([c, x.etag, false, date(x)]);
        }
        return rep(207, [["content-type", "application/xml; charset=utf-8"]], this.multistatus(entrees));
      }
      case "GET":
        return f ? rep(200, [["etag", `"${f.etag}"`]], f.contenu) : rep(404);
      case "PUT": {
        if (!this.dossiers.has(parent)) return rep(409);
        if (h("if-none-match") === "*" && f) return rep(412);
        if (ifMatch !== null && (!f || f.etag !== ifMatch)) return rep(412);
        const etag = this.nouvelEtag();
        this.fichiers.set(chemin, { contenu: r.corps ?? "", etag, modifie: this.maintenant });
        return rep(f ? 204 : 201, [["etag", `"${etag}"`], ["oc-etag", `"${etag}"`]]);
      }
      case "DELETE": {
        if (!f) return rep(404);
        if (ifMatch !== null && f.etag !== ifMatch) return rep(412);
        this.fichiers.delete(chemin);
        this.jetes.push({ chemin, contenu: f.contenu });
        return rep(204);
      }
      case "MOVE": {
        const vers = (r.destination ?? "").replace(/\/$/, "");
        if (!f && this.dossiers.has(chemin) && chemin !== "") {
          // Un dossier entier, avec tout ce qu'il contient ; les fichiers gardent leur ETag, comme sur Nextcloud.
          if (!this.dossiers.has(this.parentDe(vers))) return rep(409);
          const existe = this.dossiers.has(vers) || this.fichiers.has(vers);
          if (existe && h("overwrite") === "F") return rep(412);
          const sous = (c: string) => c === chemin || c.startsWith(`${chemin}/`);
          const ailleurs = (c: string) => `${vers}${c.slice(chemin.length)}`;
          for (const d of [...this.dossiers].filter(sous)) { this.dossiers.delete(d); this.dossiers.add(ailleurs(d)); }
          for (const [c, x] of [...this.fichiers].filter(([c]) => sous(c))) { this.fichiers.delete(c); this.fichiers.set(ailleurs(c), x); }
          return rep(existe ? 204 : 201);
        }
        if (!f) return rep(404);
        if (ifMatch !== null && f.etag !== ifMatch) return rep(412);
        if (!this.dossiers.has(this.parentDe(vers))) return rep(409);
        const existe = this.fichiers.has(vers);
        if (existe && h("overwrite") === "F") return rep(412);
        this.fichiers.delete(chemin);
        this.fichiers.set(vers, this.dateChangeAuDeplacement ? { ...f, modifie: this.maintenant } : f);
        return rep(existe ? 204 : 201);
      }
      case "MKCOL": {
        if (this.dossiers.has(chemin) || this.fichiers.has(chemin)) return rep(405);
        if (!this.dossiers.has(parent)) return rep(409);
        this.dossiers.add(chemin);
        return rep(201);
      }
    }
  }

  private parentDe(c: string) {
    return c.includes("/") ? c.slice(0, c.lastIndexOf("/")) : "";
  }

  private multistatus(entrees: [string, string, boolean, number | null][]) {
    const href = (c: string, dossier: boolean) => `/remote.php/dav/files/alix/${c.split("/").map(encodeURIComponent).join("/")}${dossier ? "/" : ""}`;
    return `<?xml version="1.0"?>\n<d:multistatus xmlns:d="DAV:">${entrees.map(([c, etag, dossier, date]) =>
      `<d:response><d:href>${href(c, dossier)}</d:href><d:propstat><d:prop>${this.etagsTus ? "" : `<d:getetag>&quot;${etag}&quot;</d:getetag>`}${date === null ? "" : `<d:getlastmodified>${new Date(date).toUTCString()}</d:getlastmodified>`}<d:resourcetype>${dossier ? "<d:collection/>" : ""}</d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join("")}</d:multistatus>`;
  }
}

export { CORPS_PROPFIND };
