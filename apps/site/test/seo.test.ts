import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

const read = (name: string) => readFile(new URL(`../public/${name}`, import.meta.url), "utf8");

describe("site SEO", () => {
  it("declares the apex domain as canonical", async () => {
    expect(await read("index.html")).toContain('<link rel="canonical" href="https://jaantrik.dev"');
  });

  it("points crawlers at the sitemap index", async () => {
    expect(await read("robots.txt")).toContain("Sitemap: https://jaantrik.dev/sitemap.xml");
  });

  it("lists only sitemaps that exist", async () => {
    const index = await read("sitemap.xml");
    const names = [...index.matchAll(/<loc>https:\/\/jaantrik\.dev\/(sitemap-[^<]+)<\/loc>/g)];

    expect(names.length).toBeGreaterThan(0);
    for (const [, name = ""] of names) {
      await expect(read(name)).resolves.toContain("<urlset");
    }
  });

  it("lists the game's sitemap", async () => {
    expect(await read("sitemap.xml")).toContain(
      "<loc>https://jaantrik.dev/games/wheel-of-nothing/sitemap.xml</loc>",
    );
  });

  it("keeps workers.dev hostnames out of search results", async () => {
    expect(await read("_headers")).toMatch(/workers\.dev\/\*\n\s+X-Robots-Tag: noindex/);
  });
});
