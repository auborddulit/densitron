// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La taille du texte d'Android (Réglages › Affichage › Taille de la police) s'applique aussi à Densitron (liste de
// relecture, 3 décembre 2026) : la WebView ne la suit pas d'elle-même. Au chargement, son zoom de texte reprend
// l'échelle choisie sur le téléphone (100 % par défaut, 130 % pour « grand »…).

package io.github.auborddulit.densitron.coffre

import android.app.Activity
import android.webkit.WebView
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Plugin
import kotlin.math.roundToInt

@TauriPlugin
class AffichagePlugin(private val activity: Activity) : Plugin(activity) {
    override fun load(webView: WebView) {
        val echelle = activity.resources.configuration.fontScale
        webView.settings.textZoom = (echelle * 100).roundToInt().coerceIn(85, 200)
    }
}
