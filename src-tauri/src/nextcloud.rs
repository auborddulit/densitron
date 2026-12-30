// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La passerelle vers le Nextcloud. La page de l'appli ne peut pas parler au Nextcloud elle-même : il refuse les
// requêtes venues d'une autre origine (CORS), et il ne se règle pas. Ces commandes font donc les requêtes WebDAV à sa
// place (décidé le 3 décembre 2026), et seulement celles-là :
//
// - vers le seul serveur configuré, en HTTPS, sous le dossier WebDAV de l'utilisateur (remote.php/dav/files/<compte>/) ;
// - avec six méthodes (PROPFIND, GET, PUT, DELETE, MOVE, MKCOL) et quelques en-têtes connus ;
// - avec un chemin relatif, découpé et encodé morceau par morceau, sans « .. » ni « . » ;
// - en ne lisant (GET), n'écrivant (PUT), ne jetant (DELETE) et ne déplaçant (MOVE) que les fichiers de Densitron :
//   une recette (recettes/<statut>/….beerjson), un matériel (materiel/….beerjson), les réglages
//   (reglages-densitron.json), dans quelque dossier du Nextcloud qu'ils soient rangés (`nature`). Naviguer (PROPFIND)
//   et créer un dossier (MKCOL) restent permis partout : c'est ainsi qu'on choisit le dossier de Densitron. Un défaut
//   de la page ne peut donc ni lire ni toucher le reste du Nextcloud.
//
// Le mot de passe d'application ne passe jamais par la page : il arrive par le Login Flow v2 de Nextcloud (la page de
// connexion s'ouvre dans le navigateur, double authentification comprise), et par lui seul (ticket n° 115) ; il est
// gardé ici en mémoire et dans le coffre du système (coffre.rs), d'où il revient au lancement suivant (demande 6b).
// Se déconnecter le retire aussi du Nextcloud (`revoquer`). Une connexion en cours dort dans le coffre, pour reprendre
// si l'appli est fermée pendant que le navigateur est ouvert (`nextcloud_connexion_reprendre`).
// Les certificats auto-signés et le HTTP local sont reportés : le Nextcloud utilisé a un vrai certificat
// (décidé le 3 décembre 2026).
//
// Les certificats se vérifient avec les autorités racines de Mozilla (webpki-roots), embarquées dans l'appli, et la
// cryptographie de ring : rien ne dépend du système, ce qui donne le même comportement sur Linux et Android.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};
use url::Url;

use crate::coffre;

/// Ce que l'interface demande : une méthode, un chemin sous le dossier WebDAV de l'utilisateur, et, pour MOVE, le
/// chemin de destination.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Requete {
    pub methode: String,
    pub chemin: String,
    #[serde(default)]
    pub destination: Option<String>,
    #[serde(default)]
    pub en_tetes: Vec<(String, String)>,
    #[serde(default)]
    pub corps: Option<String>,
}

/// Ce que l'interface reçoit : le code HTTP, les en-têtes utiles (ETag) et le corps, en texte.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reponse {
    pub statut: u16,
    pub en_tetes: Vec<(String, String)>,
    pub corps: String,
}

struct Configuration {
    /// Le serveur lui-même, fini par « / » : c'est là que se retire le mot de passe d'application.
    base: Url,
    racine: Url,
    utilisateur: String,
    mot_de_passe: String,
}

/// Une connexion par le Login Flow v2 en cours : où et avec quel jeton demander le mot de passe d'application.
struct Ouverture {
    page: Url,
    base: Url,
    sondage: Url,
    jeton: String,
    /// L'heure (secondes depuis 1970) après laquelle Nextcloud a oublié cette connexion.
    limite: u64,
}

/// Une connexion en cours, telle qu'elle dort dans le coffre du système.
#[derive(Serialize, Deserialize)]
struct OuvertureGardee {
    page: String,
    base: String,
    sondage: String,
    jeton: String,
    limite: u64,
}

/// Ce que la page apprend d'une connexion en cours retrouvée au lancement : la page ouverte dans le navigateur, et les
/// secondes qui restent pour la finir. Jamais le jeton.
#[derive(Debug, Serialize, PartialEq)]
pub struct EnCours {
    pub page: String,
    pub reste: u64,
}

/// Nextcloud garde une connexion en cours vingt minutes.
pub const DUREE_DE_L_OUVERTURE: u64 = 20 * 60;
/// La clé du coffre où dort la connexion en cours.
const CLE_OUVERTURE: &str = "connexion-en-cours";

fn maintenant() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

pub struct Nextcloud {
    configuration: Mutex<Option<Arc<Configuration>>>,
    ouverture: Mutex<Option<Arc<Ouverture>>>,
    client: reqwest::Client,
}

/// Ce que la page apprend d'une connexion réussie : jamais le mot de passe.
#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Connecte {
    pub adresse: String,
    pub utilisateur: String,
    /// Le mot de passe est gardé dans le coffre du système ; sinon, il sera redemandé au prochain lancement.
    pub garde: bool,
    /// Quand il n'est pas gardé : ce que le coffre a répondu, pour que l'écran le dise. Jamais rien de secret.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coffre: Option<String>,
}

pub const METHODES: [&str; 6] = ["PROPFIND", "GET", "PUT", "DELETE", "MOVE", "MKCOL"];
/// Les en-têtes que l'interface peut poser ; tout autre est refusé.
pub const EN_TETES_PERMIS: [&str; 5] = ["depth", "if-match", "if-none-match", "content-type", "overwrite"];
/// Les en-têtes de réponse rendus à l'interface.
pub const EN_TETES_RENDUS: [&str; 3] = ["etag", "oc-etag", "content-type"];
/// Une réponse du Nextcloud plus grande est refusée : une recette pèse quelques dizaines de kilooctets, la liste d'un
/// dossier de plusieurs milliers de fichiers quelques mégaoctets. Sans plafond, un serveur pourrait remplir la mémoire.
pub const REPONSE_MAX: usize = 16 * 1024 * 1024;

/// Les dossiers de recettes/, un par statut (interface/recettes/fichiers.ts, `STATUTS`).
pub const DOSSIERS_DE_STATUT: [&str; 4] = ["brouillons", "essais", "production", "archives"];
pub const DOSSIER_RECETTES: &str = "recettes";
pub const DOSSIER_MATERIEL: &str = "materiel";
pub const FICHIER_REGLAGES: &str = "reglages-densitron.json";

/// Ce que Densitron range sur le Nextcloud. Tout autre chemin ne se lit pas, ne s'écrit pas, ne se jette pas et ne se
/// déplace pas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nature {
    /// Une recette, ou sa copie de conflit : <dossier>/recettes/<statut>/<nom>.beerjson.
    Recette,
    /// Un matériel : <dossier>/materiel/<nom>.beerjson.
    Materiel,
    /// Les réglages : <dossier>/reglages-densitron.json.
    Reglages,
    /// Le dossier des recettes, entier : <dossier>/recettes/ (il ne se déplace qu'en changeant de dossier).
    DossierRecettes,
    /// Le dossier du matériel, entier : <dossier>/materiel/.
    DossierMateriel,
}

/// La nature d'un chemin, et le dossier de Densitron où il se trouve ("" pour la racine) ; None s'il n'est pas à
/// Densitron. Un dossier finit par « / ». La forme des morceaux (« .. », vides) se vérifie dans `url_de`.
pub fn nature(chemin: &str) -> Option<(Nature, String)> {
    let dossier = chemin.ends_with('/');
    let morceaux: Vec<&str> = chemin.trim_end_matches('/').split('/').collect();
    let n = morceaux.len();
    let avant = |k: usize| morceaux[..n - k].join("/");
    let beerjson = |nom: &str| nom.len() > ".beerjson".len() && nom.ends_with(".beerjson");
    let dernier = morceaux[n - 1];
    if dossier {
        return match dernier {
            DOSSIER_RECETTES => Some((Nature::DossierRecettes, avant(1))),
            DOSSIER_MATERIEL => Some((Nature::DossierMateriel, avant(1))),
            _ => None,
        };
    }
    if n >= 3 && morceaux[n - 3] == DOSSIER_RECETTES && DOSSIERS_DE_STATUT.contains(&morceaux[n - 2]) && beerjson(dernier) {
        return Some((Nature::Recette, avant(3)));
    }
    if n >= 2 && morceaux[n - 2] == DOSSIER_MATERIEL && beerjson(dernier) {
        return Some((Nature::Materiel, avant(2)));
    }
    if dernier == FICHIER_REGLAGES {
        return Some((Nature::Reglages, avant(1)));
    }
    None
}

/// La méthode a-t-elle le droit de toucher ce chemin (et, pour MOVE, d'aller à cette destination) ?
/// - PROPFIND et MKCOL : partout (naviguer, créer un dossier ; ni l'un ni l'autre ne lit un fichier ni n'écrase rien) ;
/// - GET, PUT, DELETE : un fichier de Densitron seulement, jamais un dossier ;
/// - MOVE : une recette dans son propre dossier de recettes (statut ou nom changé) ; ou, pour changer de dossier, les
///   réglages, recettes/ ou materiel/ entiers, vers la même chose ailleurs.
pub fn verifier_chemin(methode: &str, chemin: &str, destination: Option<&str>) -> Result<(), String> {
    let refus = || Err(erreur("chemin", format!("{methode} hors des fichiers de Densitron : {chemin}")));
    match methode {
        "PROPFIND" | "MKCOL" => Ok(()),
        "GET" | "PUT" | "DELETE" => match nature(chemin) {
            Some((Nature::Recette | Nature::Materiel | Nature::Reglages, _)) => Ok(()),
            _ => refus(),
        },
        "MOVE" => match (nature(chemin), destination.and_then(nature)) {
            (Some((Nature::Recette, de)), Some((Nature::Recette, vers))) if de == vers => Ok(()),
            (Some((a @ (Nature::Reglages | Nature::DossierRecettes | Nature::DossierMateriel), _)), Some((b, _))) if a == b => Ok(()),
            _ => refus(),
        },
        _ => refus(),
    }
}

/// Les erreurs commencent par un code que l'interface reconnaît : « adresse », « chemin », « requete »,
/// « non-configure », « reseau ».
fn erreur(code: &str, detail: impl std::fmt::Display) -> String {
    format!("{code}: {detail}")
}

/// L'adresse du serveur, en HTTPS, finie par « / » : https://serveur[/sous-dossier]/.
pub fn base_du_serveur(adresse: &str) -> Result<Url, String> {
    let adresse = adresse.trim();
    let adresse = if adresse.contains("://") { adresse.to_string() } else { format!("https://{adresse}") };
    let mut url = Url::parse(&adresse).map_err(|e| erreur("adresse", e))?;
    if url.scheme() != "https" {
        return Err(erreur("adresse", "le Nextcloud doit être en HTTPS"));
    }
    if url.host_str().is_none_or(str::is_empty) {
        return Err(erreur("adresse", "l'adresse n'a pas de serveur"));
    }
    if !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
        return Err(erreur("adresse", "l'adresse ne doit contenir que le serveur et, s'il y a lieu, son sous-dossier"));
    }
    {
        let mut segments = url.path_segments_mut().map_err(|_| erreur("adresse", "adresse inutilisable"))?;
        segments.pop_if_empty();
        segments.push("");
    }
    Ok(url)
}

/// Même serveur : même schéma, même hôte, même port.
fn meme_serveur(a: &Url, b: &Url) -> bool {
    a.scheme() == b.scheme() && a.host_str() == b.host_str() && a.port_or_known_default() == b.port_or_known_default()
}

/// La réponse de Nextcloud au début du Login Flow v2 : la page de connexion à ouvrir, et où attendre le mot de passe.
/// Les deux adresses doivent être sur le même serveur que celui demandé.
pub fn lire_ouverture(json: &str, base: &Url) -> Result<(Url, Url, String), String> {
    #[derive(Deserialize)]
    struct Sondage {
        token: String,
        endpoint: String,
    }
    #[derive(Deserialize)]
    struct Debut {
        poll: Sondage,
        login: String,
    }
    let d: Debut = serde_json::from_str(json).map_err(|_| erreur("serveur", "ce serveur ne répond pas comme un Nextcloud"))?;
    let page = Url::parse(&d.login).map_err(|e| erreur("serveur", e))?;
    let sondage = Url::parse(&d.poll.endpoint).map_err(|e| erreur("serveur", e))?;
    if !meme_serveur(&page, base) || !meme_serveur(&sondage, base) {
        return Err(erreur("serveur", "le Nextcloud renvoie vers un autre serveur"));
    }
    if d.poll.token.is_empty() {
        return Err(erreur("serveur", "jeton de connexion vide"));
    }
    Ok((page, sondage, d.poll.token))
}

/// La réponse finale du Login Flow v2 : le compte et le mot de passe d'application, pour le même serveur.
pub fn lire_identifiants(json: &str, base: &Url) -> Result<(String, String), String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fin {
        server: String,
        login_name: String,
        app_password: String,
    }
    let f: Fin = serde_json::from_str(json).map_err(|_| erreur("serveur", "réponse de connexion illisible"))?;
    let serveur = Url::parse(&f.server).map_err(|e| erreur("serveur", e))?;
    if !meme_serveur(&serveur, base) {
        return Err(erreur("serveur", "le Nextcloud a répondu pour un autre serveur"));
    }
    if f.login_name.is_empty() || f.app_password.is_empty() {
        return Err(erreur("serveur", "réponse de connexion incomplète"));
    }
    Ok((f.login_name, f.app_password))
}

/// Une connexion en cours, écrite pour le coffre.
fn ecrire_ouverture_gardee(o: &Ouverture) -> String {
    let g = OuvertureGardee { page: o.page.to_string(), base: o.base.to_string(), sondage: o.sondage.to_string(), jeton: o.jeton.clone(), limite: o.limite };
    serde_json::to_string(&g).unwrap_or_default()
}

/// Une connexion en cours, relue du coffre, avec les mêmes exigences qu'à son ouverture : un serveur en HTTPS, la page
/// et le sondage chez lui, un jeton. Expirée (ou datée de plus de vingt minutes dans l'avenir), elle ne vaut plus rien.
fn lire_ouverture_gardee(json: &str, maintenant: u64) -> Option<Ouverture> {
    let g: OuvertureGardee = serde_json::from_str(json).ok()?;
    let base = base_du_serveur(&g.base).ok()?;
    let page = Url::parse(&g.page).ok()?;
    let sondage = Url::parse(&g.sondage).ok()?;
    if !meme_serveur(&page, &base) || !meme_serveur(&sondage, &base) || g.jeton.is_empty() {
        return None;
    }
    if g.limite <= maintenant || g.limite > maintenant + DUREE_DE_L_OUVERTURE {
        return None;
    }
    Some(Ouverture { page, base, sondage, jeton: g.jeton, limite: g.limite })
}

/// Où retirer le mot de passe d'application : https://serveur[/sous-dossier]/ocs/v2.php/core/apppassword.
pub fn adresse_de_revocation(base: &Url) -> Result<Url, String> {
    base.join("ocs/v2.php/core/apppassword").map_err(|e| erreur("adresse", e))
}

/// La racine WebDAV des fichiers d'un compte : https://serveur[/sous-dossier]/remote.php/dav/files/<compte>/.
pub fn racine_webdav(adresse: &str, utilisateur: &str) -> Result<Url, String> {
    let mut url = base_du_serveur(adresse)?;
    let utilisateur = utilisateur.trim();
    if utilisateur.is_empty() || utilisateur.contains('/') {
        return Err(erreur("adresse", "nom de compte invalide"));
    }
    {
        let mut segments = url.path_segments_mut().map_err(|_| erreur("adresse", "adresse inutilisable"))?;
        segments.pop_if_empty();
        segments.extend(["remote.php", "dav", "files", utilisateur, ""]);
    }
    Ok(url)
}

/// L'adresse d'un chemin relatif sous la racine : chaque morceau est encodé ; « . », « .. » et les morceaux vides au
/// milieu sont refusés. Un « / » final (dossier) est gardé.
pub fn url_de(racine: &Url, chemin: &str) -> Result<Url, String> {
    if chemin.is_empty() || chemin == "/" {
        return Ok(racine.clone());
    }
    let dossier = chemin.ends_with('/');
    let morceaux: Vec<&str> = chemin.trim_end_matches('/').split('/').collect();
    if chemin.starts_with('/') || morceaux.iter().any(|m| m.is_empty() || *m == "." || *m == ".." || m.contains('\\')) {
        return Err(erreur("chemin", format!("chemin refusé : {chemin}")));
    }
    let mut url = racine.clone();
    {
        let mut segments = url.path_segments_mut().map_err(|_| erreur("chemin", "racine inutilisable"))?;
        segments.pop_if_empty();
        segments.extend(morceaux.iter());
        if dossier {
            segments.push("");
        }
    }
    Ok(url)
}

/// Ajoute un morceau reçu au corps d'une réponse, sans jamais dépasser `max` octets.
pub fn ajouter_au_corps(corps: &mut Vec<u8>, morceau: &[u8], max: usize) -> Result<(), String> {
    if corps.len() + morceau.len() > max {
        return Err(erreur("serveur", "réponse du Nextcloud trop grande"));
    }
    corps.extend_from_slice(morceau);
    Ok(())
}

/// Vérifie la méthode, les en-têtes et le chemin d'une requête.
pub fn verifier(requete: &Requete) -> Result<reqwest::Method, String> {
    let methode = requete.methode.to_ascii_uppercase();
    if !METHODES.contains(&methode.as_str()) {
        return Err(erreur("requete", format!("méthode refusée : {}", requete.methode)));
    }
    for (nom, valeur) in &requete.en_tetes {
        if !EN_TETES_PERMIS.contains(&nom.to_ascii_lowercase().as_str()) {
            return Err(erreur("requete", format!("en-tête refusé : {nom}")));
        }
        if valeur.contains(['\r', '\n']) {
            return Err(erreur("requete", format!("valeur d'en-tête refusée : {nom}")));
        }
    }
    if (methode == "MOVE") != requete.destination.is_some() {
        return Err(erreur("requete", "une destination va avec MOVE, et seulement avec lui"));
    }
    verifier_chemin(&methode, &requete.chemin, requete.destination.as_deref())?;
    reqwest::Method::from_bytes(methode.as_bytes()).map_err(|e| erreur("requete", e))
}

/// Le client HTTPS de Densitron : TLS en Rust pur (ring), autorités racines de Mozilla, HTTPS seulement, sans
/// redirection. Le Nextcloud et Hub'eau s'en servent.
pub fn client_https() -> Result<reqwest::Client, String> {
    let mut racines = rustls::RootCertStore::empty();
    racines.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let tls = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_root_certificates(racines)
        .with_no_client_auth();
    let client = reqwest::Client::builder()
        .use_preconfigured_tls(tls)
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .user_agent(concat!("Densitron/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(client)
}

impl Nextcloud {
    pub fn new() -> Result<Self, String> {
        Ok(Self { configuration: Mutex::new(None), ouverture: Mutex::new(None), client: client_https()? })
    }


    fn configuration(&self) -> Result<Arc<Configuration>, String> {
        self.configuration
            .lock()
            .map_err(|_| erreur("non-configure", "état illisible"))?
            .clone()
            .ok_or_else(|| erreur("non-configure", "aucun Nextcloud n'est configuré"))
    }

    pub fn configurer(&self, adresse: &str, utilisateur: &str, mot_de_passe: &str) -> Result<(), String> {
        let racine = racine_webdav(adresse, utilisateur)?;
        let base = base_du_serveur(adresse)?;
        if mot_de_passe.is_empty() {
            return Err(erreur("adresse", "mot de passe d'application vide"));
        }
        let c = Configuration { base, racine, utilisateur: utilisateur.trim().to_string(), mot_de_passe: mot_de_passe.to_string() };
        *self.configuration.lock().map_err(|_| erreur("non-configure", "état illisible"))? = Some(Arc::new(c));
        Ok(())
    }

    pub fn oublier(&self) {
        if let Ok(mut c) = self.configuration.lock() {
            *c = None;
        }
    }

    /// La clé du coffre pour la configuration en cours.
    fn cle_du_coffre(&self) -> Option<String> {
        let c = self.configuration().ok()?;
        Some(coffre::cle(&c.utilisateur, c.racine.host_str().unwrap_or_default()))
    }

    /// Le Login Flow v2, début : Nextcloud donne la page de connexion à ouvrir et un jeton pour attendre la réponse.
    pub async fn ouvrir(&self, adresse: &str) -> Result<Url, String> {
        let base = base_du_serveur(adresse)?;
        let debut = base.join("index.php/login/v2").map_err(|e| erreur("adresse", e))?;
        let r = self.client.post(debut).send().await.map_err(|e| erreur("reseau", e))?;
        if !r.status().is_success() {
            return Err(erreur("serveur", format!("le serveur a répondu {} : est-ce bien un Nextcloud ?", r.status().as_u16())));
        }
        let texte = r.text().await.map_err(|e| erreur("reseau", e))?;
        let (page, sondage, jeton) = lire_ouverture(&texte, &base)?;
        *self.ouverture.lock().map_err(|_| erreur("non-configure", "état illisible"))? = Some(Arc::new(Ouverture { page: page.clone(), base, sondage, jeton, limite: maintenant() + DUREE_DE_L_OUVERTURE }));
        Ok(page)
    }

    /// La connexion en cours, écrite pour le coffre ; rien s'il n'y en a pas.
    fn ouverture_a_garder(&self) -> Option<String> {
        self.ouverture.lock().ok()?.as_ref().map(|o| ecrire_ouverture_gardee(o))
    }

    /// La connexion en cours, si elle n'a pas expiré : sa page, et les secondes qui restent.
    fn en_cours(&self) -> Option<EnCours> {
        let mut o = self.ouverture.lock().ok()?;
        let m = maintenant();
        if o.as_ref().is_some_and(|c| c.limite <= m) {
            *o = None;
        }
        o.as_ref().map(|c| EnCours { page: c.page.to_string(), reste: c.limite - m })
    }

    /// Reprend une connexion en cours relue du coffre. Faux si elle ne vaut plus rien.
    fn reprendre_ouverture(&self, json: &str) -> bool {
        let Some(o) = lire_ouverture_gardee(json, maintenant()) else { return false };
        match self.ouverture.lock() {
            Ok(mut courante) => {
                *courante = Some(Arc::new(o));
                true
            }
            Err(_) => false,
        }
    }

    /// Retire du Nextcloud le mot de passe d'application de la connexion en cours (se déconnecter, renoncer). Au
    /// mieux : sans réseau, il reste sur le serveur, où l'utilisateur peut le retirer lui-même. Jamais d'erreur.
    pub async fn revoquer(&self) -> bool {
        let Ok(c) = self.configuration() else { return false };
        let Ok(url) = adresse_de_revocation(&c.base) else { return false };
        self.client
            .delete(url)
            .basic_auth(&c.utilisateur, Some(&c.mot_de_passe))
            .header("OCS-APIRequest", "true")
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .is_ok_and(|r| r.status().is_success())
    }

    /// Le Login Flow v2, attente : une demande ; rien tant que la connexion n'est pas faite dans le navigateur.
    /// La page nomme la connexion attendue : une connexion recommencée entre-temps ne répond pas à l'ancienne attente.
    pub async fn attendre(&self, page: &str) -> Result<Option<(String, String, String)>, String> {
        let o = self.ouverture.lock().map_err(|_| erreur("non-configure", "état illisible"))?.clone().ok_or_else(|| erreur("non-configure", "aucune connexion en cours"))?;
        if o.page.as_str() != page {
            return Err(erreur("non-configure", "cette connexion a été remplacée"));
        }
        let corps = format!("token={}", url::form_urlencoded::byte_serialize(o.jeton.as_bytes()).collect::<String>());
        let r = self
            .client
            .post(o.sondage.clone())
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(corps)
            .send()
            .await
            .map_err(|e| erreur("reseau", e))?;
        if r.status().as_u16() == 404 {
            return Ok(None);
        }
        if !r.status().is_success() {
            return Err(erreur("serveur", format!("le serveur a répondu {}", r.status().as_u16())));
        }
        let texte = r.text().await.map_err(|e| erreur("reseau", e))?;
        let (utilisateur, mot_de_passe) = lire_identifiants(&texte, &o.base)?;
        if let Ok(mut courante) = self.ouverture.lock()
            && courante.as_ref().is_some_and(|c| Arc::ptr_eq(c, &o))
        {
            *courante = None;
        }
        Ok(Some((o.base.as_str().trim_end_matches('/').to_string(), utilisateur, mot_de_passe)))
    }

    pub fn annuler(&self) {
        if let Ok(mut o) = self.ouverture.lock() {
            *o = None;
        }
    }

    pub async fn requete(&self, requete: Requete) -> Result<Reponse, String> {
        let methode = verifier(&requete)?;
        let c = self.configuration()?;
        let url = url_de(&c.racine, &requete.chemin)?;
        let mut envoi = self.client.request(methode, url).basic_auth(&c.utilisateur, Some(&c.mot_de_passe));
        for (nom, valeur) in &requete.en_tetes {
            envoi = envoi.header(nom.as_str(), valeur.as_str());
        }
        if let Some(d) = &requete.destination {
            envoi = envoi.header("Destination", url_de(&c.racine, d)?.as_str());
        }
        if let Some(corps) = requete.corps {
            envoi = envoi.body(corps);
        }
        let mut reponse = envoi.send().await.map_err(|e| erreur("reseau", e))?;
        let statut = reponse.status().as_u16();
        let en_tetes = reponse
            .headers()
            .iter()
            .filter(|(nom, _)| EN_TETES_RENDUS.contains(&nom.as_str()))
            .filter_map(|(nom, valeur)| valeur.to_str().ok().map(|v| (nom.to_string(), v.to_string())))
            .collect();
        // Le corps se lit morceau par morceau, jusqu'à REPONSE_MAX : la taille annoncée d'abord, puis ce qui arrive.
        if reponse.content_length().is_some_and(|n| n > REPONSE_MAX as u64) {
            return Err(erreur("serveur", "réponse du Nextcloud trop grande"));
        }
        let mut octets = Vec::new();
        while let Some(morceau) = reponse.chunk().await.map_err(|e| erreur("reseau", e))? {
            ajouter_au_corps(&mut octets, &morceau, REPONSE_MAX)?;
        }
        let corps = String::from_utf8_lossy(&octets).into_owned();
        Ok(Reponse { statut, en_tetes, corps })
    }
}

/// Garde le mot de passe dans le coffre. S'il n'y arrive pas (pas de coffre, ou un coffre qui refuse), rend ce que le
/// coffre a répondu : le mot de passe sera redemandé au prochain lancement, et l'écran peut dire pourquoi.
fn garder<R: Runtime>(app: &AppHandle<R>, etat: &Nextcloud, mot_de_passe: &str) -> Result<(), String> {
    let cle = etat.cle_du_coffre().ok_or("pas de connexion à garder")?;
    coffre::ecrire(app, &cle, mot_de_passe).map_err(|e| raison_du_coffre(&e, mot_de_passe))
}

/// La réponse d'un coffre qui refuse, prête à être montrée : une ligne, 200 caractères au plus, et jamais le mot de
/// passe, même si le coffre le citait.
pub fn raison_du_coffre(reponse: &str, mot_de_passe: &str) -> String {
    let sans_secret = if mot_de_passe.is_empty() { reponse.to_string() } else { reponse.replace(mot_de_passe, "…") };
    sans_secret.chars().map(|c| if c.is_control() { ' ' } else { c }).take(200).collect::<String>().trim().to_string()
}

/// Au lancement : reprend le mot de passe gardé dans le coffre, s'il y en a un.
#[tauri::command]
pub async fn nextcloud_reprendre<R: Runtime>(app: AppHandle<R>, etat: tauri::State<'_, Nextcloud>, adresse: String, utilisateur: String) -> Result<bool, String> {
    let racine = racine_webdav(&adresse, &utilisateur)?;
    // Déjà relié à ce compte (l'onglet du relais local partage la connexion de l'appli) : rien à reprendre.
    if etat.configuration().is_ok_and(|c| c.racine == racine) {
        return Ok(true);
    }
    let cle = coffre::cle(utilisateur.trim(), racine.host_str().unwrap_or_default());
    match coffre::lire(&app, &cle) {
        Ok(Some(mot_de_passe)) => {
            etat.configurer(&adresse, &utilisateur, &mot_de_passe)?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Se déconnecter (ou renoncer) : le Nextcloud retire le mot de passe d'application (au mieux), la passerelle oublie
/// le compte, et le coffre efface le mot de passe.
/// Comme les autres commandes du coffre, elle tourne hors du fil de la fenêtre : le coffre peut demander qu'on le
/// déverrouille.
#[tauri::command]
pub async fn nextcloud_oublier<R: Runtime>(app: AppHandle<R>, etat: tauri::State<'_, Nextcloud>) -> Result<(), String> {
    etat.revoquer().await;
    if let Some(cle) = etat.cle_du_coffre() {
        let _ = coffre::effacer(&app, &cle);
    }
    let _ = coffre::effacer(&app, CLE_OUVERTURE);
    etat.annuler();
    etat.oublier();
    Ok(())
}

/// Le Login Flow v2 : ouvre la page de connexion de Nextcloud dans le navigateur du système.
#[tauri::command]
pub async fn nextcloud_connexion_ouvrir<R: Runtime>(app: AppHandle<R>, etat: tauri::State<'_, Nextcloud>, adresse: String) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let page = etat.ouvrir(&adresse).await?;
    // La connexion en cours dort dans le coffre : l'appli fermée pendant que le navigateur est ouvert la retrouvera.
    // Sans coffre, rien n'est gardé, et il faudra recommencer.
    if let Some(a_garder) = etat.ouverture_a_garder() {
        let _ = coffre::ecrire(&app, CLE_OUVERTURE, &a_garder);
    }
    app.opener().open_url(page.as_str(), None::<&str>).map_err(|e| erreur("navigateur", e))?;
    Ok(page.to_string())
}

/// Le Login Flow v2 : la connexion est-elle faite ? Si oui, la passerelle est configurée et le mot de passe gardé ;
/// la page n'apprend que l'adresse et le compte.
#[tauri::command]
pub async fn nextcloud_connexion_attendre<R: Runtime>(app: AppHandle<R>, etat: tauri::State<'_, Nextcloud>, page: String) -> Result<Option<Connecte>, String> {
    let Some((adresse, utilisateur, mot_de_passe)) = etat.attendre(&page).await? else { return Ok(None) };
    let _ = coffre::effacer(&app, CLE_OUVERTURE);
    etat.configurer(&adresse, &utilisateur, &mot_de_passe)?;
    let passerelle: &Nextcloud = &etat;
    let coffre = garder(&app, passerelle, &mot_de_passe).err();
    Ok(Some(Connecte { adresse, utilisateur, garde: coffre.is_none(), coffre }))
}

/// Au lancement : une connexion commencée avant que l'appli soit fermée, s'il en reste une et qu'elle n'a pas expiré.
/// La page reprend alors son attente.
#[tauri::command]
pub async fn nextcloud_connexion_reprendre<R: Runtime>(app: AppHandle<R>, etat: tauri::State<'_, Nextcloud>) -> Result<Option<EnCours>, String> {
    if let Some(e) = etat.en_cours() {
        return Ok(Some(e));
    }
    if let Ok(Some(gardee)) = coffre::lire(&app, CLE_OUVERTURE) {
        if etat.reprendre_ouverture(&gardee) {
            return Ok(etat.en_cours());
        }
        let _ = coffre::effacer(&app, CLE_OUVERTURE);
    }
    Ok(None)
}

/// Renoncer à une connexion en cours : la passerelle et le coffre l'oublient.
#[tauri::command]
pub async fn nextcloud_connexion_annuler<R: Runtime>(app: AppHandle<R>, etat: tauri::State<'_, Nextcloud>) -> Result<(), String> {
    etat.annuler();
    let _ = coffre::effacer(&app, CLE_OUVERTURE);
    Ok(())
}

#[tauri::command]
pub async fn nextcloud_requete(etat: tauri::State<'_, Nextcloud>, requete: Requete) -> Result<Reponse, String> {
    etat.requete(requete).await
}

#[cfg(test)]
mod essais {
    use super::*;

    #[test]
    fn un_coffre_qui_refuse_dit_pourquoi_sans_rien_de_secret() {
        assert_eq!(raison_du_coffre("No command ecrire found for plugin x.AffichagePlugin", "secret"), "No command ecrire found for plugin x.AffichagePlugin");
        assert_eq!(raison_du_coffre("échec pour « mot-de-passe-d-appli »\nligne 2", "mot-de-passe-d-appli"), "échec pour « … » ligne 2");
        assert_eq!(raison_du_coffre(&"x".repeat(500), "secret").chars().count(), 200);
        assert_eq!(raison_du_coffre("  pas de coffre  ", ""), "pas de coffre");
        // La page reçoit la raison seulement quand le mot de passe n'est pas gardé.
        let garde = Connecte { adresse: "https://cloud.exemple.test".into(), utilisateur: "alix".into(), garde: true, coffre: None };
        assert_eq!(serde_json::to_string(&garde).unwrap(), r#"{"adresse":"https://cloud.exemple.test","utilisateur":"alix","garde":true}"#);
        let refuse = Connecte { garde: false, coffre: Some("pas de coffre".into()), ..garde };
        assert!(serde_json::to_string(&refuse).unwrap().ends_with(r#""garde":false,"coffre":"pas de coffre"}"#));
    }

    /// Une recette et une autre place pour elle : des chemins que toutes les méthodes peuvent toucher.
    const RECETTE: &str = "Brassage/recettes/essais/stout.beerjson";
    const AILLEURS: &str = "Brassage/recettes/production/stout.beerjson";

    fn requete(methode: &str, chemin: &str) -> Requete {
        Requete { methode: methode.into(), chemin: chemin.into(), destination: None, en_tetes: vec![], corps: None }
    }

    #[test]
    fn la_racine_webdav_est_celle_des_fichiers_du_compte_en_https() {
        assert_eq!(racine_webdav("https://cloud.exemple.test", "alix").unwrap().as_str(), "https://cloud.exemple.test/remote.php/dav/files/alix/");
        assert_eq!(racine_webdav("cloud.exemple.test/nextcloud/", " alix ").unwrap().as_str(), "https://cloud.exemple.test/nextcloud/remote.php/dav/files/alix/");
        assert_eq!(racine_webdav("https://cloud.exemple.test", "Alix Martin").unwrap().as_str(), "https://cloud.exemple.test/remote.php/dav/files/Alix%20Martin/");
        for (adresse, compte) in [
            ("http://cloud.exemple.test", "alix"),
            ("ftp://cloud.exemple.test", "alix"),
            ("https://alix:secret@cloud.exemple.test", "alix"),
            ("https://cloud.exemple.test/?x=1", "alix"),
            ("https://cloud.exemple.test", ""),
            ("https://cloud.exemple.test", "a/b"),
        ] {
            assert!(racine_webdav(adresse, compte).is_err(), "{adresse} {compte}");
        }
    }

    #[test]
    fn un_chemin_reste_sous_la_racine_et_chaque_morceau_est_encode() {
        let r = racine_webdav("https://cloud.exemple.test", "alix").unwrap();
        assert_eq!(url_de(&r, "Brassage/recettes/essais/").unwrap().as_str(), "https://cloud.exemple.test/remote.php/dav/files/alix/Brassage/recettes/essais/");
        assert_eq!(
            url_de(&r, "Brassage/recettes/essais/stout-91bc (conflit téléphone 2026-12-03).beerjson").unwrap().as_str(),
            "https://cloud.exemple.test/remote.php/dav/files/alix/Brassage/recettes/essais/stout-91bc%20(conflit%20t%C3%A9l%C3%A9phone%202026-12-03).beerjson"
        );
        assert_eq!(url_de(&r, "a%2Fb").unwrap().as_str(), "https://cloud.exemple.test/remote.php/dav/files/alix/a%252Fb");
        assert_eq!(url_de(&r, "").unwrap().as_str(), "https://cloud.exemple.test/remote.php/dav/files/alix/");
        for faux in ["../bob/x", "a/../../b", "/etc/passwd", "a//b", "./a", "a\\b"] {
            assert!(url_de(&r, faux).is_err(), "{faux}");
        }
    }

    #[test]
    fn seules_six_methodes_et_quelques_en_tetes_passent() {
        for m in METHODES {
            assert!(verifier(&requete(m, RECETTE)).is_ok() || m == "MOVE");
        }
        assert!(verifier(&requete("POST", RECETTE)).is_err());
        assert!(verifier(&requete("PROPPATCH", RECETTE)).is_err());
        let mut r = requete("PUT", RECETTE);
        r.en_tetes = vec![("If-Match".into(), "\"abc\"".into()), ("Content-Type".into(), "application/json".into())];
        assert!(verifier(&r).is_ok());
        r.en_tetes = vec![("Authorization".into(), "Basic x".into())];
        assert!(verifier(&r).is_err(), "l'interface ne pose pas l'authentification");
        r.en_tetes = vec![("If-Match".into(), "x\r\nX-Autre: y".into())];
        assert!(verifier(&r).is_err());
        let mut deplacer = requete("MOVE", RECETTE);
        assert!(verifier(&deplacer).is_err(), "MOVE sans destination");
        deplacer.destination = Some(AILLEURS.into());
        assert!(verifier(&deplacer).is_ok());
        let mut get = requete("GET", RECETTE);
        get.destination = Some(AILLEURS.into());
        assert!(verifier(&get).is_err());
    }

    #[test]
    fn sans_configuration_aucune_requete_ne_part() {
        let n = Nextcloud::new().unwrap();
        let r = tauri::async_runtime::block_on(n.requete(requete("GET", RECETTE)));
        assert!(r.unwrap_err().starts_with("non-configure:"));
        assert!(n.configurer("http://cloud.exemple.test", "alix", "x").is_err());
        assert!(n.configurer("https://cloud.exemple.test", "alix", "").is_err());
        assert!(n.configurer("https://cloud.exemple.test", "alix", "jeton").is_ok());
        n.oublier();
        assert!(n.configuration().is_err());
    }

    #[test]
    fn le_login_flow_ne_suit_que_le_serveur_demande() {
        let base = base_du_serveur("cloud.exemple.test/nextcloud").unwrap();
        assert_eq!(base.as_str(), "https://cloud.exemple.test/nextcloud/");
        let bon = r#"{"poll":{"token":"abc","endpoint":"https://cloud.exemple.test/nextcloud/login/v2/poll"},"login":"https://cloud.exemple.test/nextcloud/login/v2/flow/xyz"}"#;
        let (page, sondage, jeton) = lire_ouverture(bon, &base).unwrap();
        assert_eq!(page.as_str(), "https://cloud.exemple.test/nextcloud/login/v2/flow/xyz");
        assert_eq!(sondage.as_str(), "https://cloud.exemple.test/nextcloud/login/v2/poll");
        assert_eq!(jeton, "abc");
        let ailleurs = r#"{"poll":{"token":"abc","endpoint":"https://autre.exemple.test/login/v2/poll"},"login":"https://cloud.exemple.test/login/v2/flow/xyz"}"#;
        assert!(lire_ouverture(ailleurs, &base).unwrap_err().starts_with("serveur:"));
        let en_clair = r#"{"poll":{"token":"abc","endpoint":"http://cloud.exemple.test/login/v2/poll"},"login":"https://cloud.exemple.test/login/v2/flow/xyz"}"#;
        assert!(lire_ouverture(en_clair, &base).is_err(), "le jeton ne part pas en clair");
        assert!(lire_ouverture("<html>", &base).is_err());
    }

    #[test]
    fn les_identifiants_du_login_flow_viennent_du_meme_serveur() {
        let base = base_du_serveur("https://cloud.exemple.test").unwrap();
        let bon = r#"{"server":"https://cloud.exemple.test","loginName":"alix","appPassword":"jeton-d-application"}"#;
        assert_eq!(lire_identifiants(bon, &base).unwrap(), ("alix".to_string(), "jeton-d-application".to_string()));
        let ailleurs = r#"{"server":"https://autre.exemple.test","loginName":"alix","appPassword":"x"}"#;
        assert!(lire_identifiants(ailleurs, &base).is_err());
        assert!(lire_identifiants(r#"{"server":"https://cloud.exemple.test","loginName":"","appPassword":"x"}"#, &base).is_err());
    }

    #[test]
    fn le_mot_de_passe_d_application_se_retire_sur_le_serveur_configure() {
        let base = base_du_serveur("https://cloud.exemple.test").unwrap();
        assert_eq!(adresse_de_revocation(&base).unwrap().as_str(), "https://cloud.exemple.test/ocs/v2.php/core/apppassword");
        let sous_dossier = base_du_serveur("cloud.exemple.test/nextcloud").unwrap();
        assert_eq!(adresse_de_revocation(&sous_dossier).unwrap().as_str(), "https://cloud.exemple.test/nextcloud/ocs/v2.php/core/apppassword");
        // Sans compte configuré, rien ne part.
        let n = Nextcloud::new().unwrap();
        assert!(!tauri::async_runtime::block_on(n.revoquer()));
    }

    fn ouverture_d_essai(limite: u64) -> Ouverture {
        Ouverture {
            page: Url::parse("https://cloud.exemple.test/nextcloud/login/v2/flow/xyz").unwrap(),
            base: base_du_serveur("https://cloud.exemple.test/nextcloud").unwrap(),
            sondage: Url::parse("https://cloud.exemple.test/nextcloud/login/v2/poll").unwrap(),
            jeton: "abc".into(),
            limite,
        }
    }

    #[test]
    fn une_connexion_gardee_se_relit_telle_quelle() {
        let o = lire_ouverture_gardee(&ecrire_ouverture_gardee(&ouverture_d_essai(1_600)), 1_000).unwrap();
        assert_eq!(o.page.as_str(), "https://cloud.exemple.test/nextcloud/login/v2/flow/xyz");
        assert_eq!(o.base.as_str(), "https://cloud.exemple.test/nextcloud/");
        assert_eq!(o.sondage.as_str(), "https://cloud.exemple.test/nextcloud/login/v2/poll");
        assert_eq!(o.jeton, "abc");
        assert_eq!(o.limite, 1_600);
    }

    #[test]
    fn une_connexion_gardee_expiree_illisible_ou_d_un_autre_serveur_est_refusee() {
        let bonne = ecrire_ouverture_gardee(&ouverture_d_essai(1_600));
        assert!(lire_ouverture_gardee(&bonne, 1_599).is_some());
        // Expirée, ou datée de plus de vingt minutes dans l'avenir.
        assert!(lire_ouverture_gardee(&bonne, 1_600).is_none());
        assert!(lire_ouverture_gardee(&bonne, 1_600 - DUREE_DE_L_OUVERTURE - 1).is_none());
        assert!(lire_ouverture_gardee("", 1_000).is_none());
        assert!(lire_ouverture_gardee("{}", 1_000).is_none());
        for (cle, valeur) in [
            ("page", "https://autre.exemple.test/login/v2/flow/xyz"),
            ("sondage", "https://autre.exemple.test/login/v2/poll"),
            ("sondage", "http://cloud.exemple.test/nextcloud/login/v2/poll"),
            ("base", "http://cloud.exemple.test/nextcloud/"),
            ("jeton", ""),
        ] {
            let mut g: serde_json::Value = serde_json::from_str(&bonne).unwrap();
            g[cle] = serde_json::Value::String(valeur.into());
            assert!(lire_ouverture_gardee(&g.to_string(), 1_000).is_none(), "{cle} = {valeur}");
        }
    }

    #[test]
    fn une_connexion_reprise_donne_sa_page_et_le_temps_qui_reste() {
        let n = Nextcloud::new().unwrap();
        assert_eq!(n.en_cours(), None);
        assert!(n.ouverture_a_garder().is_none());
        assert!(!n.reprendre_ouverture("{}"));
        assert!(n.reprendre_ouverture(&ecrire_ouverture_gardee(&ouverture_d_essai(maintenant() + 600))));
        let e = n.en_cours().unwrap();
        assert_eq!(e.page, "https://cloud.exemple.test/nextcloud/login/v2/flow/xyz");
        assert!(e.reste > 590 && e.reste <= 600);
        assert_eq!(serde_json::to_value(&e).unwrap()["page"], "https://cloud.exemple.test/nextcloud/login/v2/flow/xyz");
        assert!(n.ouverture_a_garder().is_some());
        n.annuler();
        assert_eq!(n.en_cours(), None);
    }

    #[test]
    fn sans_connexion_en_cours_on_n_attend_rien() {
        let n = Nextcloud::new().unwrap();
        assert!(tauri::async_runtime::block_on(n.attendre("https://cloud.exemple.test/login/v2/flow/xyz")).unwrap_err().starts_with("non-configure:"));
        assert!(n.cle_du_coffre().is_none());
        n.configurer("https://cloud.exemple.test", "alix", "jeton").unwrap();
        assert_eq!(n.cle_du_coffre().as_deref(), Some("alix@cloud.exemple.test"));
    }

    #[test]
    fn la_nature_d_un_chemin_dit_ce_qu_il_est_et_dans_quel_dossier() {
        assert_eq!(nature("Brassage/recettes/essais/stout.beerjson"), Some((Nature::Recette, "Brassage".to_string())));
        assert_eq!(nature("recettes/archives/stout.beerjson"), Some((Nature::Recette, String::new())));
        assert_eq!(nature("Cave/Bières/materiel/salle.beerjson"), Some((Nature::Materiel, "Cave/Bières".to_string())));
        assert_eq!(nature("reglages-densitron.json"), Some((Nature::Reglages, String::new())));
        assert_eq!(nature("Brassage/recettes/"), Some((Nature::DossierRecettes, "Brassage".to_string())));
        assert_eq!(nature("materiel/"), Some((Nature::DossierMateriel, String::new())));
        // Un dossier de Densitron nommé « recettes » : c'est le dernier « recettes » qui compte.
        assert_eq!(nature("recettes/recettes/essais/stout.beerjson"), Some((Nature::Recette, "recettes".to_string())));
        for autre in ["", "/", "Brassage/", "Brassage/recettes", "Brassage/recettes/essais/", "Brassage/recettes/stout.beerjson", "notes.txt", "Brassage/materiel/a/b.beerjson"] {
            assert_eq!(nature(autre), None, "{autre}");
        }
    }

    /// La table des chemins permis et refusés, commune avec l'interface : le faux Nextcloud des essais de la page
    /// (interface/nextcloud/essais-nextcloud.ts) tient la même règle, et la lit dans le même fichier.
    #[test]
    fn seuls_les_fichiers_de_densitron_se_lisent_s_ecrivent_se_jettent_et_se_deplacent() {
        #[derive(Deserialize)]
        struct Cas {
            pourquoi: String,
            methode: String,
            chemin: String,
            #[serde(default)]
            destination: Option<String>,
            permis: bool,
        }
        let cas: Vec<Cas> = serde_json::from_str(include_str!("../essais/regles-des-chemins.json")).unwrap();
        assert!(cas.len() >= 40);
        for c in cas {
            let r = Requete { methode: c.methode.clone(), chemin: c.chemin.clone(), destination: c.destination.clone(), en_tetes: vec![], corps: None };
            let verdict = verifier(&r);
            assert_eq!(verdict.is_ok(), c.permis, "{} : {} {} → {:?} ({verdict:?})", c.pourquoi, c.methode, c.chemin, c.destination);
            if !c.permis {
                assert!(verdict.unwrap_err().starts_with("chemin:"), "{}", c.pourquoi);
            }
        }
    }

    #[test]
    fn un_chemin_refuse_ne_part_pas_meme_connecte() {
        let n = Nextcloud::new().unwrap();
        n.configurer("https://cloud.exemple.test", "alix", "jeton").unwrap();
        for (methode, chemin) in [("DELETE", ""), ("DELETE", "Brassage/"), ("GET", "Documents/contrat.pdf"), ("PUT", "notes.txt")] {
            let r = tauri::async_runtime::block_on(n.requete(requete(methode, chemin)));
            assert!(r.unwrap_err().starts_with("chemin:"), "{methode} {chemin}");
        }
    }

    #[test]
    fn le_corps_d_une_reponse_ne_depasse_pas_son_plafond() {
        let mut corps = Vec::new();
        assert!(ajouter_au_corps(&mut corps, b"abcd", 6).is_ok());
        assert!(ajouter_au_corps(&mut corps, b"ef", 6).is_ok(), "juste au plafond");
        let trop = ajouter_au_corps(&mut corps, b"g", 6);
        assert!(trop.unwrap_err().starts_with("serveur:"));
        assert_eq!(corps, b"abcdef", "ce qui dépasse n'est pas gardé");
        assert!(ajouter_au_corps(&mut Vec::new(), &[0; 7], 6).is_err(), "un seul morceau trop grand");
    }
}
