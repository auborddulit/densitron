// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le relais local (décidé le 3 décembre 2026) : sur l'ordinateur, l'appli de bureau sert aussi Densitron à un onglet
// du navigateur, à côté des autres outils. Le Nextcloud refuse les requêtes WebDAV d'une page venue d'ailleurs (CORS) : le
// relais les transmet par la même passerelle que l'appli (nextcloud.rs, hubeau.rs), avec la même connexion et le
// même coffre. L'appli doit rester ouverte.
//
// Ce qu'il sert, sur http://127.0.0.1:47180 (ou le port libre suivant) :
// - l'interface, telle qu'elle est embarquée dans l'appli ;
// - POST /api/<commande> : les commandes de la passerelle, et elles seules (COMMANDES).
//
// Ce qu'il refuse :
// - toute connexion qui ne vient pas de l'ordinateur lui-même (il n'écoute que 127.0.0.1) ;
// - un nom d'hôte autre que 127.0.0.1 ou localhost avec son port (une page piégée ne peut pas s'y faire passer pour
//   lui en détournant un nom de domaine) ;
// - une commande sans le jeton du relais (en-tête X-Densitron-Jeton), qui ne vit que dans cet ordinateur et dans
//   l'onglet ouvert par l'appli ; une commande venue d'une autre origine ; une commande qui n'est pas du JSON.
// Aucune réponse ne porte d'en-tête CORS : une autre page ne peut ni lire les réponses ni envoyer le jeton.
//
// Ce qu'il lit d'une connexion est borné : la tête de la requête (16 Kio, ligne par ligne), et le corps seulement
// d'une commande déjà acceptée sur sa tête (hôte, origine, jeton, JSON, commande connue). Une requête refusée ne lui
// fait donc rien garder en mémoire, d'où qu'elle vienne.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use std::time::Duration;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Wry};

use crate::hubeau::{hubeau_demander, Hubeau};
use crate::nextcloud::{
    nextcloud_configurer, nextcloud_connexion_annuler, nextcloud_connexion_attendre, nextcloud_connexion_ouvrir, nextcloud_oublier,
    nextcloud_reprendre, nextcloud_requete, Nextcloud, Requete,
};

pub const PORT: u16 = 47180;
/// Les commandes que l'onglet peut demander : celles de la passerelle, rien d'autre.
pub const COMMANDES: [&str; 13] = [
    "nextcloud_configurer",
    "nextcloud_reprendre",
    "nextcloud_oublier",
    "nextcloud_connexion_ouvrir",
    "nextcloud_connexion_attendre",
    "nextcloud_connexion_annuler",
    "nextcloud_requete",
    "hubeau_demander",
    "bureau_mode",
    "bureau_choisir",
    "bureau_quitter",
    "bureau_connexion_lire",
    "bureau_connexion_garder",
];
const TETE_MAX: usize = 16 * 1024;
const CORPS_MAX: usize = 16 * 1024 * 1024;
/// Le corps d'une requête refusée, ou qui n'en attend pas, se lit sans être gardé jusqu'à cette taille, pour que le
/// navigateur reçoive la réponse (un refus lisible plutôt qu'une connexion coupée) ; au-delà, on répond sans le lire.
const VIDANGE_MAX: usize = 1024 * 1024;
/// La même politique de sécurité du contenu que la fenêtre de l'appli (tauri.conf.json).
const CSP: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:";

/// Une requête HTTP lue sur la connexion.
#[derive(Debug, PartialEq)]
pub struct RequeteHttp {
    pub methode: String,
    pub chemin: String,
    pub en_tetes: Vec<(String, String)>,
    pub corps: Vec<u8>,
}

impl RequeteHttp {
    pub fn en_tete(&self, nom: &str) -> Option<&str> {
        self.en_tetes.iter().find(|(n, _)| n.eq_ignore_ascii_case(nom)).map(|(_, v)| v.as_str())
    }
}

/// Lit une ligne de la tête, sans jamais dépasser ce qu'il reste du budget de la tête : une ligne sans fin ne remplit
/// pas la mémoire.
fn lire_ligne(flux: &mut impl BufRead, reste: &mut usize, illisible: &'static str) -> Result<String, (u16, &'static str)> {
    let mut ligne = String::new();
    let n = flux.by_ref().take(*reste as u64 + 1).read_line(&mut ligne).map_err(|_| (400, illisible))?;
    if n > *reste {
        return Err((431, "en-têtes trop grands"));
    }
    *reste -= n;
    Ok(ligne)
}

/// Lit la tête d'une requête HTTP/1.1 : la ligne de requête et les en-têtes, TETE_MAX octets au plus. Rend la requête
/// sans son corps, et la taille du corps annoncée par Content-Length.
pub fn lire_tete(flux: &mut impl BufRead) -> Result<(RequeteHttp, usize), (u16, &'static str)> {
    let mut reste = TETE_MAX;
    let ligne = lire_ligne(flux, &mut reste, "requête illisible")?;
    let mut morceaux = ligne.trim_end().split(' ');
    let (Some(methode), Some(chemin), Some(version)) = (morceaux.next(), morceaux.next(), morceaux.next()) else {
        return Err((400, "requête illisible"));
    };
    if !version.starts_with("HTTP/1.") {
        return Err((400, "requête illisible"));
    }
    let (methode, chemin) = (methode.to_string(), chemin.to_string());
    let mut en_tetes = Vec::new();
    loop {
        let l = lire_ligne(flux, &mut reste, "en-têtes illisibles")?;
        let fin = l.is_empty();
        let l = l.trim_end();
        if fin || l.is_empty() {
            break;
        }
        let Some((nom, valeur)) = l.split_once(':') else { return Err((400, "en-tête illisible")) };
        en_tetes.push((nom.trim().to_string(), valeur.trim().to_string()));
    }
    let taille = en_tetes
        .iter()
        .find(|(n, _)| n.eq_ignore_ascii_case("content-length"))
        .map(|(_, v)| v.parse::<usize>().map_err(|_| (400, "longueur illisible")))
        .transpose()?
        .unwrap_or(0);
    if taille > CORPS_MAX {
        return Err((413, "corps trop grand"));
    }
    if en_tetes.iter().any(|(n, _)| n.eq_ignore_ascii_case("transfer-encoding")) {
        return Err((411, "longueur demandée"));
    }
    Ok((RequeteHttp { methode, chemin, en_tetes, corps: Vec::new() }, taille))
}

/// Lit une requête entière, tête et corps, sans rien décider : pour les essais.
#[cfg(test)]
pub fn lire_requete(flux: &mut impl BufRead) -> Result<RequeteHttp, (u16, &'static str)> {
    let (mut requete, taille) = lire_tete(flux)?;
    requete.corps = vec![0; taille];
    flux.read_exact(&mut requete.corps).map_err(|_| (400, "corps incomplet"))?;
    Ok(requete)
}

/// Lit une requête et décide quoi en faire, en ne lisant le corps que d'une commande déjà acceptée sur sa tête : le
/// bon hôte, la bonne origine, le jeton, du JSON, une commande connue. Une requête refusée, ou qui n'attend pas de
/// corps (un fichier de l'interface), ne fait rien garder en mémoire.
pub fn traiter(flux: &mut impl BufRead, jeton: &str, port: u16) -> Result<(RequeteHttp, Decision), (u16, &'static str)> {
    let (mut requete, taille) = lire_tete(flux)?;
    // La tête suffit à refuser : `decider` ne regarde le corps que pour y lire les arguments d'une commande.
    let sur_la_tete = decider(&requete, jeton, port);
    if !matches!(sur_la_tete, Decision::Commande(..)) {
        if taille <= VIDANGE_MAX {
            let _ = std::io::copy(&mut flux.by_ref().take(taille as u64), &mut std::io::sink());
        }
        return Ok((requete, sur_la_tete));
    }
    requete.corps = vec![0; taille];
    flux.read_exact(&mut requete.corps).map_err(|_| (400, "corps incomplet"))?;
    let decision = decider(&requete, jeton, port);
    Ok((requete, decision))
}

/// Ce que le relais fait d'une requête.
#[derive(Debug, PartialEq)]
pub enum Decision {
    /// Servir un fichier de l'interface (son chemin dans les fichiers embarqués).
    Fichier(String),
    /** Le relais se présente : une seconde copie de l'appli le reconnaît ainsi. */
    Presentation,
    /// Transmettre une commande à la passerelle, avec ses arguments.
    Commande(String, Value),
    Refus(u16, &'static str),
}

/// Deux chaînes égales, comparées en temps constant (le jeton).
fn egales(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Les noms sous lesquels le relais se reconnaît : 127.0.0.1 ou localhost, avec son port.
fn hote_permis(hote: &str, port: u16) -> bool {
    hote == format!("127.0.0.1:{port}") || hote == format!("localhost:{port}")
}

/// La décision, sans rien exécuter : de quoi l'essayer sans réseau ni fenêtre.
pub fn decider(r: &RequeteHttp, jeton: &str, port: u16) -> Decision {
    if !r.en_tete("host").is_some_and(|h| hote_permis(h, port)) {
        return Decision::Refus(421, "hôte inconnu");
    }
    let chemin = r.chemin.split(['?', '#']).next().unwrap_or("/");
    if chemin == "/.densitron" && r.methode == "GET" {
        return Decision::Presentation;
    }
    if let Some(commande) = chemin.strip_prefix("/api/") {
        if r.methode != "POST" {
            return Decision::Refus(405, "méthode refusée");
        }
        if let Some(o) = r.en_tete("origin")
            && !(o == format!("http://127.0.0.1:{port}") || o == format!("http://localhost:{port}"))
        {
            return Decision::Refus(403, "origine refusée");
        }
        if !r.en_tete("x-densitron-jeton").is_some_and(|j| egales(j, jeton)) {
            return Decision::Refus(401, "jeton du relais absent ou faux");
        }
        if !r.en_tete("content-type").is_some_and(|c| c.starts_with("application/json")) {
            return Decision::Refus(415, "JSON attendu");
        }
        if !COMMANDES.contains(&commande) {
            return Decision::Refus(404, "commande inconnue");
        }
        let args: Value = if r.corps.is_empty() { json!({}) } else {
            match serde_json::from_slice(&r.corps) {
                Ok(v @ Value::Object(_)) => v,
                _ => return Decision::Refus(400, "arguments illisibles"),
            }
        };
        return Decision::Commande(commande.to_string(), args);
    }
    if r.methode != "GET" && r.methode != "HEAD" {
        return Decision::Refus(405, "méthode refusée");
    }
    if chemin.contains("..") || chemin.contains('\\') {
        return Decision::Refus(400, "chemin refusé");
    }
    Decision::Fichier(if chemin == "/" { "index.html".to_string() } else { chemin.trim_start_matches('/').to_string() })
}

/// Ce que le relais répond à GET /.densitron : rien de secret, de quoi le reconnaître.
pub const PRESENTATION: &str = "densitron";

/// Un relais de Densitron tourne-t-il déjà sur cet ordinateur (l'appli lancée une seconde fois) ? Son port, si oui.
pub fn relais_deja_lance() -> Option<u16> {
    (PORT..PORT + 10).find(|&port| {
        let Ok(mut f) = TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_millis(300)) else { return false };
        let _ = f.set_read_timeout(Some(Duration::from_secs(2)));
        if f.write_all(format!("GET /.densitron HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n").as_bytes()).is_err() {
            return false;
        }
        let mut reponse = String::new();
        let _ = std::io::Read::read_to_string(&mut f, &mut reponse);
        reponse.starts_with("HTTP/1.1 200") && reponse.ends_with(&format!("\r\n\r\n{PRESENTATION}"))
    })
}

/// L'adresse du relais quand il tourne : http://127.0.0.1:<port>.
static ADRESSE: OnceLock<(u16, String)> = OnceLock::new();

/// Le jeton du relais, gardé dans le dossier de configuration de l'appli (lisible par cet utilisateur seul), pour
/// qu'un onglet mis en favori le garde d'un lancement à l'autre.
pub fn jeton(app: &AppHandle<Wry>) -> Result<String, String> {
    let dossier = app.path().app_config_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dossier).map_err(|e| e.to_string())?;
    let fichier = dossier.join("relais-jeton");
    if let Ok(t) = std::fs::read_to_string(&fichier)
        && t.trim().len() == 64
        && t.trim().bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Ok(t.trim().to_string());
    }
    let mut octets = [0u8; 32];
    rustls::crypto::ring::default_provider().secure_random.fill(&mut octets).map_err(|_| "pas de hasard".to_string())?;
    let t: String = octets.iter().map(|o| format!("{o:02x}")).collect();
    std::fs::write(&fichier, &t).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&fichier, std::fs::Permissions::from_mode(0o600));
    }
    Ok(t)
}

/// Démarre le relais (au lancement de l'appli de bureau). S'il ne peut pas, l'appli marche sans.
pub fn demarrer(app: AppHandle<Wry>) {
    let Ok(jeton) = jeton(&app) else { return };
    let ecoute = (PORT..PORT + 10).find_map(|p| TcpListener::bind(("127.0.0.1", p)).ok().map(|l| (p, l)));
    let Some((port, ecoute)) = ecoute else { return };
    let _ = ADRESSE.set((port, jeton.clone()));
    std::thread::spawn(move || {
        for flux in ecoute.incoming().flatten() {
            let (app, jeton) = (app.clone(), jeton.clone());
            std::thread::spawn(move || servir(&app, flux, &jeton, port));
        }
    });
}

fn repondre(flux: &mut TcpStream, statut: u16, type_: &str, corps: &[u8], tete_seule: bool) {
    let raison = match statut {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        411 => "Length Required",
        413 => "Payload Too Large",
        415 => "Unsupported Media Type",
        421 => "Misdirected Request",
        431 => "Request Header Fields Too Large",
        _ => "Error",
    };
    let tete = format!(
        "HTTP/1.1 {statut} {raison}\r\nContent-Type: {type_}\r\nContent-Length: {}\r\nContent-Security-Policy: {CSP}\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nX-Frame-Options: DENY\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        corps.len()
    );
    let _ = flux.write_all(tete.as_bytes());
    if !tete_seule {
        let _ = flux.write_all(corps);
    }
    let _ = flux.flush();
}

fn servir(app: &AppHandle<Wry>, mut flux: TcpStream, jeton: &str, port: u16) {
    let _ = flux.set_read_timeout(Some(Duration::from_secs(30)));
    let Ok(lecture) = flux.try_clone() else { return };
    let (requete, decision) = match traiter(&mut BufReader::new(lecture), jeton, port) {
        Ok(r) => r,
        Err((code, raison)) => return repondre(&mut flux, code, "text/plain; charset=utf-8", raison.as_bytes(), false),
    };
    match decision {
        Decision::Refus(code, raison) => repondre(&mut flux, code, "text/plain; charset=utf-8", raison.as_bytes(), false),
        Decision::Presentation => repondre(&mut flux, 200, "text/plain; charset=utf-8", PRESENTATION.as_bytes(), false),
        Decision::Fichier(chemin) => {
            let fichier = app.asset_resolver().get(chemin).or_else(|| app.asset_resolver().get("index.html".into()));
            match fichier {
                Some(f) => repondre(&mut flux, 200, &f.mime_type, &f.bytes, requete.methode == "HEAD"),
                None => repondre(&mut flux, 404, "text/plain; charset=utf-8", "introuvable".as_bytes(), false),
            }
        }
        Decision::Commande(commande, args) => {
            let resultat = tauri::async_runtime::block_on(executer(app, &commande, args));
            let corps = match resultat {
                Ok(v) => json!({ "ok": v }),
                Err(e) => json!({ "erreur": e }),
            };
            repondre(&mut flux, 200, "application/json; charset=utf-8", corps.to_string().as_bytes(), false);
        }
    }
}

fn texte(args: &Value, nom: &str) -> Result<String, String> {
    args.get(nom).and_then(Value::as_str).map(str::to_string).ok_or_else(|| format!("requete: argument {nom} manquant"))
}

fn en_json<T: serde::Serialize>(v: Result<T, String>) -> Result<Value, String> {
    v.and_then(|x| serde_json::to_value(x).map_err(|e| e.to_string()))
}

/// Une commande de la passerelle, comme si l'appli l'avait demandée.
async fn executer(app: &AppHandle<Wry>, commande: &str, args: Value) -> Result<Value, String> {
    let nc = || app.state::<Nextcloud>();
    match commande {
        "nextcloud_configurer" => en_json(nextcloud_configurer(app.clone(), nc(), texte(&args, "adresse")?, texte(&args, "utilisateur")?, texte(&args, "motDePasse")?).await),
        "nextcloud_reprendre" => en_json(nextcloud_reprendre(app.clone(), nc(), texte(&args, "adresse")?, texte(&args, "utilisateur")?).await),
        "nextcloud_oublier" => en_json(nextcloud_oublier(app.clone(), nc()).await),
        "nextcloud_connexion_ouvrir" => en_json(nextcloud_connexion_ouvrir(app.clone(), nc(), texte(&args, "adresse")?).await),
        "nextcloud_connexion_attendre" => en_json(nextcloud_connexion_attendre(app.clone(), nc(), texte(&args, "page")?).await),
        "nextcloud_connexion_annuler" => {
            nextcloud_connexion_annuler(nc());
            Ok(Value::Null)
        }
        "nextcloud_requete" => {
            let requete: Requete = serde_json::from_value(args.get("requete").cloned().unwrap_or(Value::Null)).map_err(|e| format!("requete: {e}"))?;
            en_json(nextcloud_requete(nc(), requete).await)
        }
        "hubeau_demander" => {
            let parametres: Vec<(String, String)> = serde_json::from_value(args.get("parametres").cloned().unwrap_or(json!([]))).map_err(|e| format!("requete: {e}"))?;
            en_json(hubeau_demander(app.state::<Hubeau>(), texte(&args, "service")?, parametres).await)
        }
        "bureau_mode" => Ok(Value::String(crate::bureau::bureau_mode(app.clone()))),
        "bureau_choisir" => en_json(crate::bureau::bureau_choisir(app.clone(), texte(&args, "mode")?)),
        "bureau_connexion_lire" => en_json(Ok::<_, String>(crate::bureau::bureau_connexion_lire(app.clone()))),
        "bureau_connexion_garder" => {
            let connexion = match args.get("connexion") {
                None | Some(Value::Null) => None,
                Some(v) => Some(serde_json::from_value::<crate::bureau::ConnexionBureau>(v.clone()).map_err(|_| "requete: connexion illisible".to_string())?),
            };
            en_json(crate::bureau::bureau_connexion_garder(app.clone(), connexion))
        }
        "bureau_quitter" => {
            crate::bureau::bureau_quitter(app.clone());
            Ok(Value::Null)
        }
        _ => Err("requete: commande inconnue".to_string()),
    }
}

/// L'adresse de l'onglet à ouvrir, avec le jeton et la connexion de l'appli dans le fragment (qui ne part jamais sur
/// le réseau) ; None si le relais ne tourne pas.
pub fn adresse_onglet(connexion: &[(String, String)]) -> Option<String> {
    let (port, jeton) = ADRESSE.get()?;
    let mut fragment = url::form_urlencoded::Serializer::new(String::new());
    fragment.append_pair("jeton", jeton);
    for (k, v) in connexion {
        if ["adresse", "utilisateur", "dossier"].contains(&k.as_str()) {
            fragment.append_pair(k, v);
        }
    }
    Some(format!("http://127.0.0.1:{port}/#{}", fragment.finish()))
}

/// « Ouvrir dans le navigateur » : rend vrai si l'onglet s'est ouvert ; faux si le relais ne tourne pas.
#[tauri::command]
pub fn relais_ouvrir(app: AppHandle<Wry>, connexion: Vec<(String, String)>) -> Result<bool, String> {
    use tauri_plugin_opener::OpenerExt;
    let Some(adresse) = adresse_onglet(&connexion) else { return Ok(false) };
    app.opener().open_url(adresse, None::<&str>).map_err(|e| format!("navigateur: {e}"))?;
    Ok(true)
}

/// Le relais tourne-t-il (l'appli de bureau) ? L'interface montre alors « Ouvrir dans le navigateur ».
#[tauri::command]
pub fn relais_disponible() -> bool {
    ADRESSE.get().is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    const J: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn requete(texte: &str) -> RequeteHttp {
        lire_requete(&mut std::io::Cursor::new(texte.as_bytes())).unwrap()
    }
    fn api(en_tetes: &str, corps: &str) -> RequeteHttp {
        requete(&format!("POST /api/nextcloud_requete HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n{en_tetes}Content-Length: {}\r\n\r\n{corps}", corps.len()))
    }

    #[test]
    fn le_relais_lit_une_requete_http() {
        let r = requete("GET /assets/a.js?v=1 HTTP/1.1\r\nHost: localhost:47180\r\nAccept: */*\r\n\r\n");
        assert_eq!(r.methode, "GET");
        assert_eq!(r.en_tete("HOST"), Some("localhost:47180"));
        assert_eq!(decider(&r, J, 47180), Decision::Fichier("assets/a.js".into()));
        let r = requete("POST /api/x HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\n\r\nbonjour");
        assert_eq!(r.corps, b"bonjo");
        assert!(lire_requete(&mut std::io::Cursor::new("n'importe quoi\r\n\r\n")).is_err());
        assert_eq!(lire_requete(&mut std::io::Cursor::new("POST / HTTP/1.1\r\nContent-Length: 999999999\r\n\r\n")).unwrap_err().0, 413);
        assert_eq!(lire_requete(&mut std::io::Cursor::new("POST / HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n")).unwrap_err().0, 411);
    }

    #[test]
    fn le_relais_se_presente_sans_rien_reveler() {
        assert_eq!(decider(&requete("GET /.densitron HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n\r\n"), J, 47180), Decision::Presentation);
        assert_eq!(decider(&requete("GET /.densitron HTTP/1.1\r\nHost: piege.exemple.test\r\n\r\n"), J, 47180), Decision::Refus(421, "hôte inconnu"));
        assert!(!PRESENTATION.contains(J));
    }

    #[test]
    fn le_relais_sert_l_interface_mais_rien_d_autre() {
        assert_eq!(decider(&requete("GET / HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n\r\n"), J, 47180), Decision::Fichier("index.html".into()));
        assert_eq!(decider(&requete("GET /../../etc/passwd HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n\r\n"), J, 47180), Decision::Refus(400, "chemin refusé"));
        assert_eq!(decider(&requete("DELETE / HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n\r\n"), J, 47180), Decision::Refus(405, "méthode refusée"));
        // Un nom de domaine détourné vers 127.0.0.1 ne passe pas.
        assert_eq!(decider(&requete("GET / HTTP/1.1\r\nHost: piege.exemple.test:47180\r\n\r\n"), J, 47180), Decision::Refus(421, "hôte inconnu"));
        assert_eq!(decider(&requete("GET / HTTP/1.1\r\n\r\n"), J, 47180), Decision::Refus(421, "hôte inconnu"));
    }

    #[test]
    fn une_commande_demande_le_jeton_l_origine_et_du_json() {
        let bon = format!("X-Densitron-Jeton: {J}\r\nContent-Type: application/json\r\nOrigin: http://127.0.0.1:47180\r\n");
        assert_eq!(decider(&api(&bon, "{\"requete\":{}}"), J, 47180), Decision::Commande("nextcloud_requete".into(), json!({ "requete": {} })));
        assert_eq!(decider(&api("Content-Type: application/json\r\n", "{}"), J, 47180), Decision::Refus(401, "jeton du relais absent ou faux"));
        let faux = format!("X-Densitron-Jeton: {}\r\nContent-Type: application/json\r\n", J.replace('0', "1"));
        assert_eq!(decider(&api(&faux, "{}"), J, 47180), Decision::Refus(401, "jeton du relais absent ou faux"));
        let ailleurs = format!("X-Densitron-Jeton: {J}\r\nContent-Type: application/json\r\nOrigin: https://piege.exemple.test\r\n");
        assert_eq!(decider(&api(&ailleurs, "{}"), J, 47180), Decision::Refus(403, "origine refusée"));
        let formulaire = format!("X-Densitron-Jeton: {J}\r\nContent-Type: text/plain\r\n");
        assert_eq!(decider(&api(&formulaire, "{}"), J, 47180), Decision::Refus(415, "JSON attendu"));
        assert_eq!(decider(&api(&bon, "[1]"), J, 47180), Decision::Refus(400, "arguments illisibles"));
        let autre = requete(&format!("POST /api/plugin:opener|open_url HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n{bon}Content-Length: 2\r\n\r\n{{}}"));
        assert_eq!(decider(&autre, J, 47180), Decision::Refus(404, "commande inconnue"));
        let get = requete(&format!("GET /api/nextcloud_requete HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n{bon}\r\n"));
        assert_eq!(decider(&get, J, 47180), Decision::Refus(405, "méthode refusée"));
    }

    #[test]
    fn le_jeton_se_compare_en_entier() {
        assert!(egales(J, J));
        assert!(!egales(J, &J[..63]));
        assert!(!egales("", J));
    }

    /// Une requête de commande : sa tête, et le corps annoncé (qui peut ne pas suivre).
    fn tete_api(commande: &str, en_tetes: &str, taille: usize) -> String {
        format!("POST /api/{commande} HTTP/1.1\r\nHost: 127.0.0.1:47180\r\n{en_tetes}Content-Length: {taille}\r\n\r\n")
    }

    #[test]
    fn une_tete_sans_fin_ne_remplit_pas_la_memoire() {
        // Une ligne qui ne finit jamais : la lecture s'arrête au budget de la tête, au lieu de tout garder.
        let mut sans_fin = BufReader::new(std::io::repeat(b'a'));
        assert_eq!(lire_tete(&mut sans_fin).unwrap_err(), (431, "en-têtes trop grands"));
        // Des en-têtes sans fin, après une ligne de requête correcte.
        let mut flux = BufReader::new(std::io::Cursor::new(b"GET / HTTP/1.1\r\nX: ".to_vec()).chain(std::io::repeat(b'a')));
        assert_eq!(lire_tete(&mut flux).unwrap_err(), (431, "en-têtes trop grands"));
        // Beaucoup de petits en-têtes : c'est leur somme qui compte.
        let beaucoup = format!("GET / HTTP/1.1\r\n{}\r\n", "X-Autre: 0123456789\r\n".repeat(1000));
        assert_eq!(lire_tete(&mut std::io::Cursor::new(beaucoup)).unwrap_err(), (431, "en-têtes trop grands"));
        // Une tête ordinaire passe, et rend la taille du corps sans le lire.
        let (r, taille) = lire_tete(&mut std::io::Cursor::new("POST /api/x HTTP/1.1\r\nHost: a\r\nContent-Length: 5\r\n\r\nbonjour")).unwrap();
        assert_eq!((r.methode.as_str(), r.corps.len(), taille), ("POST", 0, 5));
    }

    #[test]
    fn le_corps_ne_se_lit_qu_apres_le_jeton() {
        let bon = format!("X-Densitron-Jeton: {J}\r\nContent-Type: application/json\r\nOrigin: http://127.0.0.1:47180\r\n");
        // Seize mégaoctets annoncés, sans jeton, et rien derrière : refusé sur la tête. S'il fallait lire le corps, la
        // réponse serait « corps incomplet ».
        let sans_jeton = tete_api("nextcloud_requete", "Content-Type: application/json\r\n", CORPS_MAX);
        let (_, d) = traiter(&mut std::io::Cursor::new(sans_jeton), J, 47180).unwrap();
        assert_eq!(d, Decision::Refus(401, "jeton du relais absent ou faux"));
        // De même pour un hôte détourné, une autre origine, une commande inconnue.
        let ailleurs = format!("POST /api/nextcloud_requete HTTP/1.1\r\nHost: piege.exemple.test\r\n{bon}Content-Length: {CORPS_MAX}\r\n\r\n");
        assert_eq!(traiter(&mut std::io::Cursor::new(ailleurs), J, 47180).unwrap().1, Decision::Refus(421, "hôte inconnu"));
        let origine = format!("X-Densitron-Jeton: {J}\r\nContent-Type: application/json\r\nOrigin: https://piege.exemple.test\r\n");
        assert_eq!(traiter(&mut std::io::Cursor::new(tete_api("nextcloud_requete", &origine, CORPS_MAX)), J, 47180).unwrap().1, Decision::Refus(403, "origine refusée"));
        assert_eq!(traiter(&mut std::io::Cursor::new(tete_api("autre_chose", &bon, CORPS_MAX)), J, 47180).unwrap().1, Decision::Refus(404, "commande inconnue"));
        // Un fichier de l'interface n'attend pas de corps : il n'est pas lu non plus.
        let fichier = format!("GET /assets/a.js HTTP/1.1\r\nHost: 127.0.0.1:47180\r\nContent-Length: {CORPS_MAX}\r\n\r\n");
        assert_eq!(traiter(&mut std::io::Cursor::new(fichier), J, 47180).unwrap().1, Decision::Fichier("assets/a.js".into()));
    }

    #[test]
    fn une_commande_acceptee_lit_son_corps() {
        let bon = format!("X-Densitron-Jeton: {J}\r\nContent-Type: application/json\r\nOrigin: http://127.0.0.1:47180\r\n");
        let corps = "{\"requete\":{}}";
        let (r, d) = traiter(&mut std::io::Cursor::new(format!("{}{corps}", tete_api("nextcloud_requete", &bon, corps.len()))), J, 47180).unwrap();
        assert_eq!(r.corps, corps.as_bytes());
        assert_eq!(d, Decision::Commande("nextcloud_requete".into(), json!({ "requete": {} })));
        // Le corps annoncé doit arriver en entier, et se lire comme des arguments.
        assert_eq!(traiter(&mut std::io::Cursor::new(tete_api("nextcloud_requete", &bon, 50)), J, 47180).unwrap_err(), (400, "corps incomplet"));
        let (_, d) = traiter(&mut std::io::Cursor::new(format!("{}[1]", tete_api("nextcloud_requete", &bon, 3))), J, 47180).unwrap();
        assert_eq!(d, Decision::Refus(400, "arguments illisibles"));
    }

    #[test]
    fn le_petit_corps_d_une_requete_refusee_est_lu_sans_etre_garde() {
        // Pour que le navigateur reçoive le refus au lieu d'une connexion coupée : le corps est consommé, pas gardé.
        let mut flux = std::io::Cursor::new(format!("{}{{}}SUITE", tete_api("nextcloud_requete", "Content-Type: application/json\r\n", 2)));
        let (r, d) = traiter(&mut flux, J, 47180).unwrap();
        assert_eq!(d, Decision::Refus(401, "jeton du relais absent ou faux"));
        assert!(r.corps.is_empty());
        let mut reste = String::new();
        std::io::Read::read_to_string(&mut flux, &mut reste).unwrap();
        assert_eq!(reste, "SUITE");
    }
}
