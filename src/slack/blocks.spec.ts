import { describe, expect, it } from "vitest";
import { headerBlock, sectionBlock, urlButtonActionsBlock } from "./blocks";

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
});
