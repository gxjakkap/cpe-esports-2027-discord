import { describe, expect, it } from "vitest";

import { fetchCsv, parseSourceUrl, readCapped } from "../lib/import-source";

function responseAt(url: string, init: ResponseInit = {}) {
  const response = new Response("a,b\n", init);
  Object.defineProperty(response, "url", { value: url });
  return response;
}

describe(readCapped, () => {
  it("reads UTF-8 text", async () => {
    await expect(readCapped(new Response("กันต์,1\n"))).resolves.toStrictEqual({
      text: "กันต์,1\n",
    });
  });

  it("refuses a body past the limit, with or without a Content-Length", async () => {
    const tooLarge = { error: "The file is larger than 1 MiB." };
    await expect(readCapped(new Response("12345"), 4)).resolves.toStrictEqual(tooLarge);
    const declared = new Response("1", { headers: { "content-length": "9" } });
    await expect(readCapped(declared, 4)).resolves.toStrictEqual(tooLarge);
  });

  it("refuses bytes that aren't UTF-8", async () => {
    await expect(
      readCapped(new Response(new Uint8Array([0xff, 0xfe, 0x00]))),
    ).resolves.toStrictEqual({
      error: "The file isn't UTF-8 text.",
    });
  });
});

describe(fetchCsv, () => {
  it("returns the text of an HTTPS response", async () => {
    const fetcher = async () => responseAt("https://x.test/a.csv");
    await expect(fetchCsv("https://x.test/a.csv", fetcher)).resolves.toStrictEqual({
      text: "a,b\n",
    });
  });

  it("reports a failed fetch, an error status and a redirect to HTTP", async () => {
    const failing = async () => {
      throw new Error("timed out");
    };
    await expect(fetchCsv("https://x.test", failing)).resolves.toStrictEqual({
      error: "Couldn't fetch the file: timed out",
    });
    const missing = async () => responseAt("https://x.test", { status: 404 });
    await expect(fetchCsv("https://x.test", missing)).resolves.toStrictEqual({
      error: "Fetching the file returned HTTP 404.",
    });
    const downgraded = async () => responseAt("http://x.test");
    await expect(fetchCsv("https://x.test", downgraded)).resolves.toStrictEqual({
      error: "The file must be served over HTTPS.",
    });
  });
});

describe(parseSourceUrl, () => {
  it("accepts HTTPS only", () => {
    expect(parseSourceUrl(" https://x.test/a.csv ")).toHaveProperty("url");
    expect(parseSourceUrl("http://x.test")).toStrictEqual({
      error: "The `url` must start with `https://`.",
    });
    expect(parseSourceUrl("nope")).toStrictEqual({ error: "The `url` isn't a valid URL." });
  });
});
