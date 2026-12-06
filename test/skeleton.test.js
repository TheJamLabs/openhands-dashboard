import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "..");

describe("repo skeleton (WL-01)", () => {
  it("package.json has no runtime dependencies and dev-only tooling", () => {
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
    expect(pkg.dependencies).toBeUndefined();
    expect(pkg.devDependencies).toHaveProperty("vitest");
    expect(pkg.devDependencies).toHaveProperty("jsdom");
    expect(pkg.type).toBe("module");
    expect(pkg.private).toBe(true);
  });
});