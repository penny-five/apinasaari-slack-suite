import { describe, expect, it } from "vitest";
import { PollRenderer } from "./renderer";
import type { PollRecord } from "./store";

const createBasePoll = (overrides: Partial<PollRecord> = {}): PollRecord => {
  return {
    id: "poll-1",
    channelId: "C123",
    messageTs: "1700000000.000100",
    creatorUserId: "U_CREATOR",
    question: "Kahvi vai tee?",
    options: ["Kahvi", "Tee"],
    allowMultiple: false,
    isAnonymous: false,
    isClosed: false,
    createdAt: "2026-12-29T20:00:00Z",
    closedAt: null,
    ...overrides,
  };
};

describe("PollRenderer", () => {
  const renderer = new PollRenderer();

  it("renders open poll with vote buttons, progress bars, voter mentions, and close button", () => {
    const rendered = renderer.render({
      poll: createBasePoll(),
      votes: [
        { pollId: "poll-1", userId: "U1", optionIndex: 0, votedAt: "2026-12-29T20:01:00Z" },
        { pollId: "poll-1", userId: "U2", optionIndex: 0, votedAt: "2026-12-29T20:02:00Z" },
        { pollId: "poll-1", userId: "U3", optionIndex: 1, votedAt: "2026-12-29T20:03:00Z" },
      ],
    });

    expect(rendered.text).toBe("Äänestys: Kahvi vai tee?");
    const serialized = JSON.stringify(rendered.blocks);
    expect(serialized).toContain("poll_vote:poll-1:0");
    expect(serialized).toContain("poll_vote:poll-1:1");
    expect(serialized).toContain("poll_close:poll-1");
    expect(serialized).toContain("67 % (2 ääntä)");
    expect(serialized).toContain("33 % (1 ääni)");
    expect(serialized).toContain("<@U1>, <@U2>");
    expect(serialized).toContain("Ääniä yhteensä: 3 · Yksivalinta · Luoja: <@U_CREATOR>");
  });

  it("hides voter mentions for anonymous polls", () => {
    const rendered = renderer.render({
      poll: createBasePoll({ isAnonymous: true, allowMultiple: true }),
      votes: [{ pollId: "poll-1", userId: "U1", optionIndex: 0, votedAt: "2026-12-29T20:01:00Z" }],
    });

    const serialized = JSON.stringify(rendered.blocks);
    expect(serialized).not.toContain("<@U1>");
    expect(serialized).toContain("Monivalinta · Anonyymi");
  });

  it("omits buttons and marks the leading option when closed", () => {
    const rendered = renderer.render({
      poll: createBasePoll({ isClosed: true, closedAt: "2026-12-29T20:10:00Z" }),
      votes: [{ pollId: "poll-1", userId: "U1", optionIndex: 1, votedAt: "2026-12-29T20:01:00Z" }],
    });

    expect(rendered.text).toBe("Äänestys (suljettu): Kahvi vai tee?");
    const serialized = JSON.stringify(rendered.blocks);
    expect(serialized).not.toContain("poll_vote:");
    expect(serialized).not.toContain("poll_close:");
    expect(serialized).toContain("(Eniten ääniä)");
  });
});
