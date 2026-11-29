import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_CACHE_TTL_MS, TtlCache } from "@/lib/cache";
import { InMemoryRateLimiter } from "@/lib/rateLimit";

describe("Infrastructure, Caching, Rate Limiting, Security & Footprint", () => {
  it("enforces 10-minute TTL expiry and max entry eviction in TtlCache", () => {
    expect(DEFAULT_CACHE_TTL_MS).toBe(10 * 60 * 1000);
    const cache = new TtlCache<string>(1000, 2);
    cache.set("k1", "v1", 1000, 10_000);
    cache.set("k2", "v2", 1000, 10_000);

    expect(cache.get("k1", 10_500)).toBe("v1");
    expect(cache.get("k1", 11_000)).toBeUndefined();

    cache.set("k3", "v3", 1000, 10_500);
    cache.set("k4", "v4", 1000, 10_500);
    expect(cache.size(10_500)).toBeLessThanOrEqual(2);
  });

  it("enforces request limits and window resets in InMemoryRateLimiter", () => {
    const limiter = new InMemoryRateLimiter({ limit: 2, windowMs: 10_000 });
    expect(limiter.check("ip-1", 1000).allowed).toBe(true);
    expect(limiter.check("ip-1", 2000).allowed).toBe(true);
    const blocked = limiter.check("ip-1", 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(limiter.check("ip-1", 12_000).allowed).toBe(true);
  });

  it("configures security headers and gates unsafe-eval to development", async () => {
    const configPath = path.resolve(process.cwd(), "next.config.mjs");
    const rawConfig = fs.readFileSync(configPath, "utf8");
    expect(rawConfig).toContain("X-Content-Type-Options");
    expect(rawConfig).toContain("nosniff");
    expect(rawConfig).toContain("X-Frame-Options");
    expect(rawConfig).toContain("DENY");
    expect(rawConfig).toContain("Referrer-Policy");
    expect(rawConfig).toContain("strict-origin-when-cross-origin");
    expect(rawConfig).toContain("Content-Security-Policy");
    expect(rawConfig).toContain('process.env.NODE_ENV === "development"');

    const prevEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      const mod = await import(/* @vite-ignore */ `${configPath}?t=${Date.now()}`);
      const headersList = await mod.default.headers();
      const csp = headersList[0].headers.find(
        (h: { key: string; value: string }) => h.key === "Content-Security-Policy"
      )?.value;
      expect(csp).toBeDefined();
      expect(csp).not.toContain("unsafe-eval");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });

  it("avoids heavy UI/chart dependencies, prohibits dangerouslySetInnerHTML, and stays < 10 MB", () => {
    const root = process.cwd();
    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    ) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.scripts["train:model"]).toBe("node scripts/train-risk-model.mjs");

    for (const heavyPkg of [
      "tailwindcss",
      "postcss",
      "autoprefixer",
      "recharts",
      "chart.js",
      "d3",
      "@testing-library/react",
      "@testing-library/jest-dom",
      "jsdom",
    ]) {
      expect(pkg.dependencies[heavyPkg]).toBeUndefined();
      expect(pkg.devDependencies[heavyPkg]).toBeUndefined();
    }

    const walkFiles = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        if (entry.name === "node_modules" || entry.name === ".next") return [];
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walkFiles(full) : [full];
      });

    const srcText = walkFiles(path.join(root, "src"))
      .map((f) => fs.readFileSync(f, "utf8"))
      .join("\n");
    expect(srcText).not.toContain("dangerouslySetInnerHTML");

    const repoSizeBytes = walkFiles(root).reduce(
      (sum, f) => sum + fs.statSync(f).size,
      0
    );
    expect(repoSizeBytes).toBeLessThan(10 * 1024 * 1024);
  });
});
