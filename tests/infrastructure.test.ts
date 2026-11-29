import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_CACHE_TTL_MS, TtlCache } from "@/lib/cache";
import { InMemoryRateLimiter } from "@/lib/rateLimit";

describe("Backend-Only Infrastructure, Caching, Rate Limits & Repo Footprint", () => {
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
    const r1 = limiter.check("ip-1", 1000);
    const r2 = limiter.check("ip-1", 2000);
    const r3 = limiter.check("ip-1", 3000);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    expect(limiter.check("ip-1", 12_000).allowed).toBe(true);
  });

  it("configures security headers and removes frontend UI dependencies & files", () => {
    const root = process.cwd();
    expect(fs.existsSync(path.join(root, "src/components"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/app/globals.css"))).toBe(false);
    expect(fs.existsSync(path.join(root, "tailwind.config.ts"))).toBe(false);
    expect(fs.existsSync(path.join(root, "postcss.config.mjs"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/lib/advisorEngine.ts"))).toBe(false);

    const pkg = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    ) as {
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(pkg.scripts["train:model"]).toBe("node scripts/train-risk-model.mjs");
    for (const removed of [
      "tailwindcss",
      "postcss",
      "autoprefixer",
      "@testing-library/react",
      "@testing-library/jest-dom",
      "@testing-library/user-event",
      "jsdom",
    ]) {
      expect(pkg.dependencies[removed]).toBeUndefined();
      expect(pkg.devDependencies[removed]).toBeUndefined();
    }

    const nextConfig = fs.readFileSync(path.join(root, "next.config.mjs"), "utf8");
    expect(nextConfig).toContain("X-Content-Type-Options");
    expect(nextConfig).toContain("X-Frame-Options");
    expect(nextConfig).toContain("Content-Security-Policy");
  });
});
