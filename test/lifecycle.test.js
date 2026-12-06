import { describe, it, expect, vi } from "vitest";
import { activate } from "../extension.js";
import { createHostDouble } from "./host-double.js";

describe("activate (WL-06)", () => {
  it("throws when host.apiVersion is not exactly '1'", () => {
    for (const version of ["0", "2", 1, undefined, null]) {
      const { host } = createHostDouble({ apiVersion: version });
      expect(() => activate(host)).toThrow(/host API version 1/);
    }
  });

  it("throws when host is missing entirely", () => {
    expect(() => activate(undefined)).toThrow(/host API version 1/);
  });

  it("registers the 'status' page and returns an unregister disposer", () => {
    const double = createHostDouble();
    const { host } = double;
    const unregister = activate(host);
    expect(typeof unregister).toBe("function");
    expect(double.registeredCount).toBe(1);
    unregister();
    expect(double.registeredCount).toBe(0);
  });

  it("unregister is idempotent", () => {
    const double = createHostDouble();
    const { host } = double;
    const unregister = activate(host);
    unregister();
    unregister();
    expect(double.registeredCount).toBe(0);
  });
});