import { describe, expect, it } from "vitest";

// "?raw" matters: a plain glob makes Fallow count every export as used, which hides dead code.
const srcFiles = Object.keys(import.meta.glob("../src/**/*.ts", { query: "?raw" }));
const testFiles = Object.keys(import.meta.glob("../tests/**/*.ts", { query: "?raw" }));

describe("unit test co-location convention", () => {
  it("uses *.spec.ts under src/ and pairs each spec with a companion source file", () => {
    const srcSet = new Set(srcFiles);
    const violations: string[] = [];

    for (const file of srcFiles) {
      if (file.endsWith(".test.ts")) {
        violations.push(`${file}: unit tests under src/ must use *.spec.ts, not *.test.ts`);
        continue;
      }

      if (!file.endsWith(".spec.ts")) {
        continue;
      }

      const companion = `${file.slice(0, -".spec.ts".length)}.ts`;
      if (!srcSet.has(companion)) {
        violations.push(`${file}: missing companion source file (${companion})`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("keeps *.spec.ts unit tests out of tests/", () => {
    const misplaced = testFiles.filter((file) => file.endsWith(".spec.ts"));
    expect(misplaced).toEqual([]);
  });
});
