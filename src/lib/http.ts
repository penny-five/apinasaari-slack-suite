export const fetchJsonWithTimeout = async (params: {
  readonly fetchFn: typeof fetch;
  readonly url: string;
  readonly timeoutMs: number;
  readonly userAgent: string;
  readonly label: string;
}): Promise<unknown> => {
  const controller = new AbortController();
  const timerId = setTimeout(() => controller.abort(), params.timeoutMs);

  try {
    const response = await params.fetchFn(params.url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": params.userAgent,
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`${params.label} HTTP ${response.status}`);
    }

    return await response.json();
  } finally {
    clearTimeout(timerId);
  }
};
