import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const unstableCache = vi.fn();
const revalidateTag = vi.fn();
let renderModus = true;

vi.mock("next/cache", () => ({
  unstable_cache: (...args: unknown[]) => unstableCache(...args),
  revalidateTag: (...args: unknown[]) => revalidateTag(...args),
}));
// React `cache()` memoïseert alleen binnen een render; de test schakelt dat na.
vi.mock("react", () => ({
  cache: <A extends unknown[], R>(fn: (...args: A) => R) => {
    let waarde: R;
    let gezet = false;
    return (...args: A): R => {
      if (!renderModus) return fn(...args);
      if (!gezet) {
        waarde = fn(...args);
        gezet = true;
      }
      return waarde;
    };
  },
}));

import { metMondayCache, invalideerMondayCache, mondayCacheSeconden, MONDAY_CACHE_TAG } from "./monday-cache";

beforeEach(() => {
  unstableCache.mockReset();
  revalidateTag.mockReset();
  renderModus = true;
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("TRAINERS_MONDAY_CACHE_SECONDS", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("mondayCacheSeconden", () => {
  it("is standaard 30, begrensd op 300 en 0 bij uit/ongeldig", () => {
    expect(mondayCacheSeconden()).toBe(30);
    vi.stubEnv("TRAINERS_MONDAY_CACHE_SECONDS", "45");
    expect(mondayCacheSeconden()).toBe(45);
    vi.stubEnv("TRAINERS_MONDAY_CACHE_SECONDS", "9999");
    expect(mondayCacheSeconden()).toBe(300);
    vi.stubEnv("TRAINERS_MONDAY_CACHE_SECONDS", "0");
    expect(mondayCacheSeconden()).toBe(0);
    vi.stubEnv("TRAINERS_MONDAY_CACHE_SECONDS", "abc");
    expect(mondayCacheSeconden()).toBe(0);
  });
});

describe("metMondayCache", () => {
  it("leest live buiten de Next-runtime (tests, scripts)", async () => {
    vi.stubEnv("NEXT_RUNTIME", "");
    const lees = vi.fn().mockResolvedValue("vers");
    expect(await metMondayCache(["a"], lees)).toBe("vers");
    expect(unstableCache).not.toHaveBeenCalled();
  });

  it("leest live buiten een paginarender (route handler / mutatie)", async () => {
    renderModus = false;
    const lees = vi.fn().mockResolvedValue("vers");
    expect(await metMondayCache(["a"], lees)).toBe("vers");
    expect(unstableCache).not.toHaveBeenCalled();
  });

  it("leest live als de cache is uitgezet", async () => {
    vi.stubEnv("TRAINERS_MONDAY_CACHE_SECONDS", "0");
    const lees = vi.fn().mockResolvedValue("vers");
    expect(await metMondayCache(["a"], lees)).toBe("vers");
    expect(unstableCache).not.toHaveBeenCalled();
  });

  it("gebruikt unstable_cache met sleutel, tag en TTL tijdens een paginarender", async () => {
    unstableCache.mockImplementation((fn: () => Promise<unknown>) => fn);
    const lees = vi.fn().mockResolvedValue({ x: 1 });
    expect(await metMondayCache(["master", "1,2"], lees)).toEqual({ x: 1 });
    expect(unstableCache).toHaveBeenCalledWith(expect.any(Function), ["trainers-monday", "master", "1,2"], {
      revalidate: 30,
      tags: [MONDAY_CACHE_TAG],
    });
  });

  it("geeft een gecachete waarde terug zonder opnieuw te lezen", async () => {
    unstableCache.mockImplementation(() => async () => ({
      opgehaaldOp: Date.now() - 5_000,
      waarde: "uit-cache",
    }));
    const lees = vi.fn().mockResolvedValue("vers");
    expect(await metMondayCache(["a"], lees)).toBe("uit-cache");
    expect(lees).not.toHaveBeenCalled();
  });

  it("serveert nooit een entry ouder dan 2x de TTL (stale-vangnet)", async () => {
    unstableCache.mockImplementation(() => async () => ({
      opgehaaldOp: Date.now() - 61_000,
      waarde: "te-oud",
    }));
    const lees = vi.fn().mockResolvedValue("vers");
    expect(await metMondayCache(["a"], lees)).toBe("vers");
    expect(lees).toHaveBeenCalledTimes(1);
  });

  it("laat fouten van de Monday-read gewoon doorlopen", async () => {
    unstableCache.mockImplementation((fn: () => Promise<unknown>) => fn);
    const lees = vi.fn().mockRejectedValue(new Error("Monday API-aanroep mislukt (HTTP 500)."));
    await expect(metMondayCache(["a"], lees)).rejects.toThrow("HTTP 500");
  });
});

describe("invalideerMondayCache", () => {
  it("verloopt de tag direct binnen de Next-runtime", () => {
    invalideerMondayCache();
    expect(revalidateTag).toHaveBeenCalledWith(MONDAY_CACHE_TAG, { expire: 0 });
  });

  it("is een no-op buiten de Next-runtime en slikt een ontbrekende request-scope", () => {
    vi.stubEnv("NEXT_RUNTIME", "");
    invalideerMondayCache();
    expect(revalidateTag).not.toHaveBeenCalled();

    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    revalidateTag.mockImplementation(() => {
      throw new Error("Invariant: static generation store missing");
    });
    expect(() => invalideerMondayCache()).not.toThrow();
  });
});
