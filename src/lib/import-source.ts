// Fetches a roster CSV from an attachment or HTTPS URL, capped in size. No DB import, so tests can
// load it. Design: docs/feature/11-csv-import/requirement.md.

export const MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 15_000;

/** Reads the body as UTF-8, giving up once it passes `limit` bytes. */
export async function readCapped(
  response: Response,
  limit = MAX_BYTES,
): Promise<{ text: string } | { error: string }> {
  const tooLarge = { error: "The file is larger than 1 MiB." };
  if (Number(response.headers.get("content-length") ?? 0) > limit) {
    return tooLarge;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) {
      // Leaving the loop cancels the stream.
      return tooLarge;
    }
    chunks.push(chunk);
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)) };
  } catch {
    return { error: "The file isn't UTF-8 text." };
  }
}

/** Fetches `url` (an attachment's or the admin's) with a timeout and the size cap. */
export async function fetchCsv(
  url: string,
  fetcher: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Promise<{ text: string } | { error: string }> {
  let response: Response;
  try {
    response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (error) {
    return {
      error: `Couldn't fetch the file: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  // Redirects are followed; one that ends on plain HTTP is refused.
  if (response.url !== "" && !response.url.startsWith("https://")) {
    await response.body?.cancel();
    return { error: "The file must be served over HTTPS." };
  }
  if (!response.ok) {
    await response.body?.cancel();
    return { error: `Fetching the file returned HTTP ${response.status}.` };
  }
  return await readCapped(response);
}

/** The URL if it is HTTPS, else the reason it isn't usable. */
export function parseSourceUrl(raw: string): { url: URL } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { error: "The `url` isn't a valid URL." };
  }
  return url.protocol === "https:" ? { url } : { error: "The `url` must start with `https://`." };
}
