// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { lireRecettes } from "./lecture.ts";

describe("Lecture d'un fichier BeerJSON", () => {
  it("rend les recettes d'un fichier valide", () => {
    assert.equal(lireRecettes('{"beerjson":{"version":2.06,"recipes":[]}}').length, 0);
  });

  it("refuse un texte qui n'est pas du JSON, avec un message en français", () => {
    assert.throws(() => lireRecettes("pas du json"), /n'est pas du JSON lisible/);
  });

  it("refuse un JSON sans racine « beerjson »", () => {
    assert.throws(() => lireRecettes('{"recettes":[]}'), /racine « beerjson »/);
  });
});
