// No imports: a page script loads this before any other Staff code, so its reads start as early as possible.
const earlyReads = new Map<string, { at: number; response: Promise<Response> }>();

/** Starts a screen's first read from the page's first script on a full page load, before the screen's code loads. */
export function startEarlyRead(url: string, headers: Record<string, string> = {}) {
  const response = fetch(url, { credentials: 'same-origin', cache: 'no-store', headers });
  response.catch(() => {});
  earlyReads.set(url, { at: Date.now(), response });
}

/** The early read of `url`, taken once while it is recent; later reads go to the Worker again. */
export function takeEarlyRead(url: string): Promise<Response> | undefined {
  const early = earlyReads.get(url);
  earlyReads.delete(url);
  return early && Date.now() - early.at < 10_000 ? early.response : undefined;
}
