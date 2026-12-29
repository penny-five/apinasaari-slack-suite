import { describe, expect, it } from "vitest";
import pkg from "../package.json";

const EXACT_SEMVER_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

describe("package.json exact dependency pinning", () => {
  it("pins every dependency and devDependency to an exact version without range prefixes", () => {
    const sections = [
      ["dependencies", pkg.dependencies],
      ["devDependencies", pkg.devDependencies],
    ] as const;

    const unpinned: string[] = [];

    for (const [sectionName, deps] of sections) {
      for (const [name, version] of Object.entries(deps)) {
        if (!EXACT_SEMVER_PATTERN.test(version)) {
          unpinned.push(`${sectionName}.${name}=${version}`);
        }
      }
    }

    expect(unpinned).toEqual([]);
  });
});
