// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le module `attendre` remplace Vitest pour les tests du moteur. S'il laissait
// passer une valeur fausse, tous ces tests seraient verts pour rien : on
// vérifie donc qu'il accepte ce qu'il doit accepter, et refuse le reste.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expect } from "./attendre.ts";

const refuse = (essai: () => void): void => assert.throws(essai, assert.AssertionError);

describe("attendre : équivalent de expect", () => {
  it("toBe compare à l'identique", () => {
    expect(3).toBe(3);
    refuse(() => expect(3).toBe(4));
    refuse(() => expect({}).toBe({}));
  });

  it("toBeCloseTo suit la règle de Vitest (écart < 10^-n / 2)", () => {
    expect(18.69).toBeCloseTo(18.7, 1);
    expect(0.2306).toBeCloseTo(0.23062, 3);
    refuse(() => expect(18.8).toBeCloseTo(18.69, 1));
    refuse(() => expect(1.006).toBeCloseTo(1, 2));
    expect(1.004).toBeCloseTo(1);
  });

  it("toEqual compare en profondeur en ignorant les propriétés indéfinies", () => {
    expect({ a: 1, b: [1, 2], c: undefined }).toEqual({ a: 1, b: [1, 2] });
    refuse(() => expect({ a: 1 }).toEqual({ a: 2 }));
    refuse(() => expect([1, 2]).toEqual([1, 2, 3]));
  });

  it("toMatchObject accepte un sous-ensemble, pas une valeur différente", () => {
    expect({ a: 1, b: { c: 2, d: 3 } }).toMatchObject({ b: { c: 2 } });
    refuse(() => expect({ a: 1 }).toMatchObject({ a: 1, b: 2 }));
  });

  it("les comparaisons de nombres respectent leurs bornes", () => {
    expect(5).toBeGreaterThan(4);
    refuse(() => expect(4).toBeGreaterThan(4));
    expect(4).toBeGreaterThanOrEqual(4);
    expect(3).toBeLessThan(4);
    refuse(() => expect(4).toBeLessThan(4));
    expect(4).toBeLessThanOrEqual(4);
  });

  it("null, undefined et défini", () => {
    expect(null).toBeNull();
    refuse(() => expect(undefined).toBeNull());
    expect(undefined).toBeUndefined();
    refuse(() => expect(0).toBeUndefined());
    expect(0).toBeDefined();
  });

  it("toContain, toHaveLength, toMatch et toHaveProperty", () => {
    expect([1, 2, 3]).toContain(2);
    expect("houblon").toContain("blon");
    refuse(() => expect([1, 2, 3]).toContain(4));
    expect([1, 2]).toHaveLength(2);
    refuse(() => expect("abc").toHaveLength(2));
    expect("Tinseth").toMatch(/^Tin/);
    refuse(() => expect("Rager").toMatch("Tin"));
    expect({ a: { b: 1 } }).toHaveProperty("a.b");
    refuse(() => expect({ a: {} }).toHaveProperty("a.b"));
  });

  it("toThrow vérifie qu'une erreur est levée, et laquelle", () => {
    const leve = (): never => {
      throw new RangeError("densité hors plage");
    };
    expect(leve).toThrow();
    expect(leve).toThrow("hors plage");
    expect(leve).toThrow(/densité/);
    expect(leve).toThrow(RangeError);
    refuse(() => expect(() => 1).toThrow());
    refuse(() => expect(leve).toThrow(TypeError));
  });

  it("not inverse chaque assertion", () => {
    expect(3).not.toBe(4);
    refuse(() => expect(3).not.toBe(3));
    expect([1]).not.toContain(2);
    expect(1).not.toBeNull();
    expect({}).not.toHaveProperty("a");
  });

  it("le message donné accompagne l'échec", () => {
    assert.throws(() => expect(1, "recette d'essai").toBe(2), /recette d'essai/);
  });
});
