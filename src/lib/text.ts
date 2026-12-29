export const escapeSlackMrkdwn = (input: string): string => {
  return input.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
};

export const truncateText = (input: string, maxLength: number): string => {
  if (maxLength <= 0) {
    throw new Error("truncateText requires a positive maxLength");
  }

  const normalized = input.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  if (maxLength === 1) {
    return "…";
  }

  const sliced = normalized.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const minBoundary = Math.floor(maxLength * 0.6);
  if (lastSpace >= minBoundary) {
    return `${sliced.slice(0, lastSpace).trimEnd()}…`;
  }

  return `${sliced.trimEnd()}…`;
};

export const normalizeImageUrl = (uri: string | null | undefined): string | undefined => {
  if (!uri) {
    return undefined;
  }

  const trimmed = uri.trim();
  if (trimmed.length === 0 || /\s/.test(trimmed)) {
    return undefined;
  }

  if (trimmed.startsWith("//")) {
    return `https:${trimmed}`;
  }

  if (trimmed.startsWith("https://")) {
    return trimmed;
  }

  return undefined;
};
