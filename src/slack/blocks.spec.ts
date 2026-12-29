import { describe, expect, it } from "vitest";
import {
  buildJobFailureBlocks,
  buildJobRecoveryBlocks,
  headerBlock,
  joinMetaParts,
  metaContextBlock,
  sectionBlock,
  urlButtonActionsBlock,
} from "./blocks";

describe("Slack Block Kit helpers", () => {
  it("enforces Slack Block Kit character limits in block helpers", () => {
    const header = headerBlock("A".repeat(200));
    expect(header.text.text.length).toBeLessThanOrEqual(150);

    const actions = urlButtonActionsBlock(
      "B".repeat(120),
      "https://example.com",
      "action_".repeat(50),
    );
    const button = actions.elements[0];
    expect(button?.type).toBe("button");
    if (button?.type === "button") {
      expect(button.text.text.length).toBeLessThanOrEqual(75);
      expect((button.action_id ?? "").length).toBeLessThanOrEqual(255);
    }

    const section = sectionBlock(`Line 1\n\n${"C".repeat(3200)}`);
    expect(section.text?.text).toContain("Line 1\n\n");
    expect((section.text?.text ?? "").length).toBeLessThanOrEqual(3000);
  });

  it("joins metadata parts with a consistent middle dot and omits empty values", () => {
    expect(
      joinMetaParts(["Alue: FI", undefined, null, "   ", "Aikavyöhyke: Europe/Helsinki"]),
    ).toBe("Alue: FI · Aikavyöhyke: Europe/Helsinki");
    expect(metaContextBlock(["Aihe: sauna", undefined, "Pyytäjä: <@U1>"])).toEqual({
      type: "context",
      elements: [{ type: "mrkdwn", text: "Aihe: sauna · Pyytäjä: <@U1>" }],
    });
  });

  it("formats job failure and recovery alert blocks in Finnish with consistent footers", () => {
    const failure = buildJobFailureBlocks({
      appEnv: "prod",
      jobId: "epic",
      errorMessage: "Timeout",
      timestamp: "29.12. klo 18.00",
    });
    expect(failure[0]).toMatchObject({
      type: "header",
      text: { text: "Ajastettu työ epäonnistui: epic" },
    });
    expect(failure[2]).toMatchObject({
      type: "context",
      elements: [{ text: "Ympäristö: prod · Aika: 29.12. klo 18.00" }],
    });

    const recovery = buildJobRecoveryBlocks({
      appEnv: "prod",
      jobId: "epic",
      timestamp: "29.12. klo 19.00",
    });
    expect(recovery[0]).toMatchObject({
      type: "header",
      text: { text: "Ajastettu työ palautui: epic" },
    });
    expect(recovery[2]).toMatchObject({
      type: "context",
      elements: [{ text: "Ympäristö: prod · Aika: 29.12. klo 19.00" }],
    });
  });
});
