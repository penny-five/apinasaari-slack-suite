import { describe, expect, it } from "vitest";
import { SlackRequestVerifier } from "./verifier";

describe("SlackRequestVerifier", () => {
  it("accepts a valid HMAC-SHA256 signature within the replay window", async () => {
    const verifier = new SlackRequestVerifier({
      signingSecret: "secret-key",
      maxDriftSeconds: 300,
    });
    const timestamp = "1798545600";
    const rawBody = "command=%2Fsi&text=help";
    const signature = await verifier.computeSignature(timestamp, rawBody);

    const ok = await verifier.verify({
      timestamp,
      signature,
      rawBody,
      nowSeconds: 1798545650,
    });
    expect(ok).toBe(true);
  });

  it("rejects tampered bodies and expired timestamps", async () => {
    const verifier = new SlackRequestVerifier({
      signingSecret: "secret-key",
      maxDriftSeconds: 300,
    });
    const timestamp = "1798545600";
    const rawBody = "command=%2Fsi&text=help";
    const signature = await verifier.computeSignature(timestamp, rawBody);

    const tampered = await verifier.verify({
      timestamp,
      signature,
      rawBody: `${rawBody}&extra=1`,
      nowSeconds: 1798545650,
    });
    expect(tampered).toBe(false);

    const expired = await verifier.verify({
      timestamp,
      signature,
      rawBody,
      nowSeconds: 1798546001,
    });
    expect(expired).toBe(false);
  });
});
