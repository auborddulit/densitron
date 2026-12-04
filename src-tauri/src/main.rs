// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Point d'entrée sur ordinateur. Sur Windows, en version finale, aucune
// fenêtre de console ne s'ouvre à côté de l'appli.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    densitron_lib::run();
}
