// SPDX-License-Identifier: AGPL-3.0-or-later

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeErrors, validateBeerJson } from "#validate";
import { etapesEbullition, momentAjout, timingDe, type MomentAjout } from "./ajouts.ts";
import type { AjoutHoublon, RecetteBeerJson } from "./beerjson.ts";
import { exemple, fichier } from "./essais.ts";

const c = (value: number) => ({ unit: "C" as const, value });
const min = (value: number) => ({ unit: "min" as const, value });

test("un houblon à l'ébullition se lit en minutes avant la fin, par time ou à défaut par duration", () => {
  const r = exemple("west-coast-ipa");
  assert.deepEqual(momentAjout(r, { use: "add_to_boil", time: min(15) }, { houblon: true }), { etape: "ebullition", minutesAvantFin: 15 });
  assert.deepEqual(momentAjout(r, { use: "add_to_boil", duration: min(10) }, { houblon: true }), { etape: "ebullition", minutesAvantFin: 10 });
});

test("l'étape d'avant ébullition fait un premier moût pour un houblon, une infusion pour un grain", () => {
  const r = exemple("oatmeal-stout");
  r.boil = { boil_time: min(60), boil_steps: [
    { name: "Montée en température", start_temperature: c(70), end_temperature: c(100), step_time: min(30) },
    { name: "Ébullition", start_temperature: c(100), step_time: min(60) },
    { name: "Hopstand à 80 °C", start_temperature: c(80), step_time: min(20) },
  ] };
  assert.deepEqual(momentAjout(r, { use: "add_to_boil", step: 1 }, { houblon: true }), { etape: "premier-mout" });
  assert.deepEqual(momentAjout(r, { use: "add_to_boil", step: 1, duration: min(30) }, { grain: true }), { etape: "infusion", minutes: 30 });
  assert.deepEqual(momentAjout(r, { use: "add_to_boil", step: 3, duration: min(20) }, { houblon: true }), { etape: "hopstand", minutes: 20, temperature: 80 });
  assert.deepEqual(momentAjout(r, { use: "add_to_boil", step: 2, time: min(10) }, { houblon: true }), { etape: "ebullition", minutesAvantFin: 10 });
});

test("l'extension add_to_whirlpool de Werb se lit comme un hopstand", () => {
  const r = exemple("west-coast-ipa");
  const m = momentAjout(r, { use: "add_to_whirlpool" as never, time: min(20), temperature: c(85) }, { houblon: true });
  assert.deepEqual(m, { etape: "hopstand", minutes: 20, temperature: 85 });
});

test("un ajout de fermentation se déclenche à un jour, à une densité ou à un pH", () => {
  const r = exemple("west-coast-ipa");
  assert.deepEqual(momentAjout(r, { use: "add_to_fermentation", time: { unit: "day", value: 3 }, duration: { unit: "day", value: 4 } }), { etape: "fermentation", declencheur: { type: "jour", jour: 3 }, jours: 4 });
  assert.deepEqual(momentAjout(r, { use: "add_to_fermentation", specific_gravity: { unit: "plato", value: 4.6 } }), { etape: "fermentation", declencheur: { type: "densite", plato: 4.6 } });
  const sg = momentAjout(r, { use: "add_to_fermentation", specific_gravity: { unit: "sg", value: 1.018 } });
  assert.ok(sg.etape === "fermentation" && sg.declencheur?.type === "densite" && Math.abs(sg.declencheur.plato - 4.58) < 0.05, JSON.stringify(sg));
  assert.deepEqual(momentAjout(r, { use: "add_to_fermentation", pH: { unit: "pH", value: 4.2 } }), { etape: "fermentation", declencheur: { type: "ph", ph: 4.2 } });
});

test("chaque moment s'écrit puis se relit à l'identique, et le fichier passe le schéma officiel", () => {
  const moments: MomentAjout[] = [
    { etape: "empatage" }, { etape: "premier-mout" }, { etape: "ebullition", minutesAvantFin: 60 }, { etape: "ebullition", minutesAvantFin: 10 },
    { etape: "hopstand", minutes: 20, temperature: 80 }, { etape: "hopstand", minutes: 15, temperature: 95 },
    { etape: "fermentation", declencheur: { type: "densite", plato: 4.6 }, jours: 4 }, { etape: "fermentation", declencheur: { type: "ph", ph: 4.2 } },
    { etape: "fermentation", declencheur: { type: "jour", jour: 3 } }, { etape: "conditionnement" },
  ];
  const r: RecetteBeerJson = exemple("west-coast-ipa");
  const etapes = etapesEbullition(60, moments);
  r.boil = { boil_time: min(60), boil_steps: etapes };
  const modele = r.ingredients.hop_additions![0]!;
  r.ingredients.hop_additions = moments.map((m): AjoutHoublon => ({ ...modele, timing: timingDe(m, etapes) }));
  for (const [i, m] of moments.entries()) assert.deepEqual(momentAjout(r, r.ingredients.hop_additions[i]!.timing, { houblon: true }), m, `moment ${i}`);
  const v = validateBeerJson(fichier(r));
  assert.ok(v.valid, v.valid ? "" : describeErrors(fichier(r), v.errors));
  assert.ok(!JSON.stringify(r).includes("add_to_whirlpool"), "jamais add_to_whirlpool");
  assert.deepEqual(etapes.map((e) => e.name), ["Montée en température", "Ébullition", "Hopstand à 95 °C", "Hopstand à 80 °C"]);
});
