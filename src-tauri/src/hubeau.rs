// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La passerelle vers Hub'eau, le service public de données sur l'eau potable (étape 7) : l'eau de votre commune, en
// option (cahier, « Fonction 3 : eau de brassage »). Aussi étroite que celle du Nextcloud :
// - un seul serveur, https://hubeau.eaufrance.fr, une seule API, celle de la qualité de l'eau potable ;
// - deux services, en lecture (GET) : les réseaux d'une commune, et les résultats d'analyse d'un réseau ;
// - quelques paramètres connus, et rien d'autre. Seul le nom de la commune (puis le code du réseau choisi) part.
// La page reçoit le texte JSON de la réponse, et le lit elle-même (interface/hubeau/hubeau.ts).

use std::time::Duration;

use url::Url;

use crate::nextcloud::client_https;

pub const RACINE: &str = "https://hubeau.eaufrance.fr/api/v1/qualite_eau_potable/";
pub const SERVICES: [&str; 2] = ["communes_udi", "resultats_dis"];
pub const PARAMETRES: [&str; 9] = ["nom_commune", "code_commune", "code_reseau", "annee", "code_parametre", "date_min_prelevement", "size", "sort", "fields"];
/// Une réponse plus grande est refusée : quelques centaines de lignes suffisent.
const TAILLE_MAX: usize = 4 * 1024 * 1024;

fn erreur(code: &str, detail: impl std::fmt::Display) -> String {
    format!("{code}: {detail}")
}

/// Vrai pour une date écrite « AAAA-MM-JJ ».
fn est_une_date(valeur: &str) -> bool {
    let o = valeur.as_bytes();
    o.len() == 10 && o.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() })
}

/// L'adresse d'une demande, si elle est permise : un service connu, des paramètres connus, des valeurs courtes.
pub fn adresse(service: &str, parametres: &[(String, String)]) -> Result<Url, String> {
    if !SERVICES.contains(&service) {
        return Err(erreur("requete", format!("service refusé : {service}")));
    }
    let mut url = Url::parse(RACINE).and_then(|r| r.join(service)).map_err(|e| erreur("requete", e))?;
    {
        let mut q = url.query_pairs_mut();
        for (nom, valeur) in parametres {
            if !PARAMETRES.contains(&nom.as_str()) {
                return Err(erreur("requete", format!("paramètre refusé : {nom}")));
            }
            if valeur.is_empty() || valeur.chars().count() > 200 || valeur.chars().any(char::is_control) {
                return Err(erreur("requete", format!("valeur refusée pour {nom}")));
            }
            // La période : une date, « 2023-01-01 », et rien d'autre.
            if nom == "date_min_prelevement" && !est_une_date(valeur) {
                return Err(erreur("requete", format!("valeur refusée pour {nom}")));
            }
            q.append_pair(nom, valeur);
        }
    }
    Ok(url)
}

pub struct Hubeau {
    client: reqwest::Client,
}

impl Hubeau {
    pub fn new() -> Result<Self, String> {
        Ok(Self { client: client_https()? })
    }

    /// Une demande à Hub'eau ; rend le texte JSON de la réponse (200, ou 206 quand il y a d'autres pages).
    pub async fn demander(&self, service: &str, parametres: &[(String, String)]) -> Result<String, String> {
        let url = adresse(service, parametres)?;
        let r = self
            .client
            .get(url)
            .header("Accept", "application/json")
            .timeout(Duration::from_secs(30))
            .send()
            .await
            .map_err(|e| erreur("reseau", e))?;
        let statut = r.status().as_u16();
        if statut != 200 && statut != 206 {
            return Err(erreur("serveur", format!("Hub’eau a répondu {statut}")));
        }
        if r.content_length().is_some_and(|n| n as usize > TAILLE_MAX) {
            return Err(erreur("serveur", "réponse de Hub’eau trop grande"));
        }
        let corps = r.bytes().await.map_err(|e| erreur("reseau", e))?;
        if corps.len() > TAILLE_MAX {
            return Err(erreur("serveur", "réponse de Hub’eau trop grande"));
        }
        String::from_utf8(corps.to_vec()).map_err(|_| erreur("serveur", "réponse de Hub’eau illisible"))
    }
}

#[tauri::command]
pub async fn hubeau_demander(etat: tauri::State<'_, Hubeau>, service: String, parametres: Vec<(String, String)>) -> Result<String, String> {
    etat.demander(&service, &parametres).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(l: &[(&str, &str)]) -> Vec<(String, String)> {
        l.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }

    #[test]
    fn hubeau_ne_joint_que_l_api_de_l_eau_potable() {
        let u = adresse("communes_udi", &p(&[("nom_commune", "Val-Claire"), ("size", "200")])).unwrap();
        assert_eq!(u.as_str(), "https://hubeau.eaufrance.fr/api/v1/qualite_eau_potable/communes_udi?nom_commune=Val-Claire&size=200");
        let u = adresse("resultats_dis", &p(&[("code_reseau", "000000001"), ("code_parametre", "1374,1372")])).unwrap();
        assert_eq!(u.host_str(), Some("hubeau.eaufrance.fr"));
        assert!(u.path().ends_with("/qualite_eau_potable/resultats_dis"));
    }

    #[test]
    fn hubeau_accepte_une_periode_ecrite_comme_une_date() {
        let u = adresse("resultats_dis", &p(&[("code_reseau", "000000001"), ("date_min_prelevement", "2023-01-01")])).unwrap();
        assert_eq!(u.query(), Some("code_reseau=000000001&date_min_prelevement=2023-01-01"));
        for refusee in ["2023", "2023-1-1", "01/01/2023", "2023-01-01T00:00:00", "2023-01-0a", "hier"] {
            assert!(adresse("resultats_dis", &p(&[("date_min_prelevement", refusee)])).is_err(), "{refusee}");
        }
    }

    #[test]
    fn hubeau_refuse_ce_qui_n_est_pas_prevu() {
        assert!(adresse("../../autre", &[]).is_err());
        assert!(adresse("https://ailleurs.exemple.test", &[]).is_err());
        assert!(adresse("communes_udi", &p(&[("adresse", "1 rue des Essais")])).is_err(), "aucun autre paramètre ne part");
        assert!(adresse("communes_udi", &p(&[("nom_commune", "")])).is_err());
        assert!(adresse("communes_udi", &p(&[("nom_commune", "a\nb")])).is_err());
        // Une valeur bizarre reste une valeur : elle est encodée, pas interprétée.
        let u = adresse("communes_udi", &p(&[("nom_commune", "x&code_reseau=1#y")])).unwrap();
        assert_eq!(u.query_pairs().count(), 1);
        assert_eq!(u.fragment(), None);
    }
}
