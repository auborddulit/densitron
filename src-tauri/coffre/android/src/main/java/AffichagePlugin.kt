// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La taille du texte d'Android (Réglages › Affichage › Taille de la police) s'applique aussi à Densitron (liste de
// relecture, 3 décembre 2026) : la WebView ne la suit pas d'elle-même. Au chargement, son zoom de texte reprend
// l'échelle choisie sur le téléphone (100 % par défaut, 130 % pour « grand »…).
//
// Les icônes des barres du système (l'heure et la batterie en haut, les boutons en bas) suivent le thème affiché par
// Densitron (ticket 37, décidé le 4 décembre 2026) : Android, seul, garde celles du thème du téléphone. La page
// calcule le choix (interface/apparence.ts, `iconesDesBarres`) et la passerelle Rust (src-tauri/src/affichage.rs) le
// passe ici : `foncees` vrai pour un fond clair, faux pour un fond sombre. Rien d'autre ne se règle par là.
// Avant Android 8, la barre du bas ne sait pas prendre d'icônes foncées : elle garde les siennes.

package io.github.auborddulit.densitron.coffre

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowInsetsController
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import kotlin.math.roundToInt

@InvokeArg
class BarresArgs {
    var foncees: Boolean = false
}

@TauriPlugin
class AffichagePlugin(private val activity: Activity) : Plugin(activity) {
    override fun load(webView: WebView) {
        val echelle = activity.resources.configuration.fontScale
        webView.settings.textZoom = (echelle * 100).roundToInt().coerceIn(85, 200)
    }

    @Command
    fun barres(invoke: Invoke) {
        try {
            val foncees = invoke.parseArgs(BarresArgs::class.java).foncees
            // La fenêtre ne se touche que depuis son propre fil.
            activity.runOnUiThread {
                try {
                    regler(foncees)
                    invoke.resolve()
                } catch (e: Exception) {
                    invoke.reject("android: " + (e.message ?: e.javaClass.simpleName))
                }
            }
        } catch (e: Exception) {
            invoke.reject("android: " + (e.message ?: e.javaClass.simpleName))
        }
    }

    /** Icônes foncées ou claires, pour la barre d'état et la barre de navigation. */
    @Suppress("DEPRECATION")
    private fun regler(foncees: Boolean) {
        val fenetre = activity.window
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Android 11 et plus récent.
            val barres = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            fenetre.decorView.windowInsetsController?.setSystemBarsAppearance(if (foncees) barres else 0, barres)
        } else {
            // Android 7 à 10 : les anciens drapeaux de la vue ; celui de la barre du bas n'existe qu'à partir d'Android 8.
            var barres = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) barres = barres or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            val vue = fenetre.decorView
            vue.systemUiVisibility = if (foncees) vue.systemUiVisibility or barres else vue.systemUiVisibility and barres.inv()
        }
    }
}
