import { cache } from "react";
import { revalidateTag, unstable_cache } from "next/cache";

// Snelheid (2026-12-02) — korte, gedeelde cache voor de Monday-READS die de
// trainerportal-PAGINA's renderen (scan van bord 4, trainerbord, Master Data,
// logboekupdates). Gemeten (zie CHANGELOG.md): één scan van bord 4 kost
// ~4,7 s Monday-tijd en wordt bij ELKE paginanavigatie opnieuw gedaan.
//
// Bewuste, beperkte afwijking van de keuze "elke paginalaad is live":
//  - alleen tijdens een React-render van een pagina (zie `isPaginaRender`);
//    API-routes/mutaties/autorisatiechecks lezen ALTIJD live uit Monday;
//  - maximaal TRAINERS_MONDAY_CACHE_SECONDS seconden oud (standaard 30, max
//    300; "0" zet de cache volledig uit, zonder codewijziging);
//  - elke Monday-mutatie via mondayQuery() gooit de cache direct weg
//    (invalideerMondayCache), zodat "datum opslaan -> router.refresh()" altijd
//    de nieuwe waarde toont, ook als die refresh op een andere instance landt;
//  - een entry ouder dan 2x de TTL wordt nooit geserveerd (unstable_cache
//    kan een verlopen entry nog één keer "stale" teruggeven; dat vangen we
//    af door de ophaaltijd mee te bewaren en dan live te lezen).
// Wijzigingen die iemand rechtstreeks in Monday maakt zijn dus hooguit ~30 s
// later zichtbaar in de portal.

export const MONDAY_CACHE_TAG = "trainers-monday";
const STANDAARD_SECONDEN = 30;
const MAX_SECONDEN = 300;

export function mondayCacheSeconden(): number {
  const ruw = process.env.TRAINERS_MONDAY_CACHE_SECONDS;
  if (ruw === undefined || ruw.trim() === "") return STANDAARD_SECONDEN;
  const waarde = Number(ruw);
  if (!Number.isFinite(waarde) || waarde <= 0) return 0;
  return Math.min(Math.floor(waarde), MAX_SECONDEN);
}

// React `cache()` memoïseert uitsluitend binnen een render (Server Component);
// in een route handler/test is het een doorgeefluik. Zo herkennen we een
// paginarender zonder Next-internals: twee aanroepen geven alleen dan
// hetzelfde object terug.
const renderProbe = cache(() => ({}));
function isPaginaRender(): boolean {
  return renderProbe() === renderProbe();
}

/**
 * Leest via de gedeelde cache wanneer dat veilig is (paginarender, Next-
 * runtime, TTL > 0), anders direct live. `sleutel` moet alles bevatten wat de
 * uitkomst bepaalt (ids, limiet). De waarde moet JSON-serialiseerbaar zijn.
 */
export async function metMondayCache<T>(sleutel: string[], lees: () => Promise<T>): Promise<T> {
  const seconden = mondayCacheSeconden();
  if (seconden <= 0 || !process.env.NEXT_RUNTIME || !isPaginaRender()) return lees();

  const gecachet = unstable_cache(
    async () => ({ opgehaaldOp: Date.now(), waarde: await lees() }),
    ["trainers-monday", ...sleutel],
    {
      revalidate: seconden,
      tags: [MONDAY_CACHE_TAG],
    }
  );
  const item = await gecachet();
  if (Date.now() - item.opgehaaldOp > seconden * 2000) return lees();
  return item.waarde;
}

/** Gooit alle gecachete Monday-reads weg (direct verlopen). Buiten een Next-request (cron, scripts, tests) een no-op. */
export function invalideerMondayCache(): void {
  if (!process.env.NEXT_RUNTIME) return;
  try {
    revalidateTag(MONDAY_CACHE_TAG, { expire: 0 });
  } catch {
    // Geen request-scope (bv. cron-context): er is dan ook geen render die
    // hier op wacht; het TTL van de entries regelt de rest.
  }
}
