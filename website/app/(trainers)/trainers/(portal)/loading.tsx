// Snelheid (2026-12-02) — directe laadstatus voor ALLE portalpagina's.
//
// Elke portalpagina doet een live Monday-read (zie lib/trainers/monday-links.ts,
// bewust zonder cache tussen aanroepen) en bleef daardoor tot die klaar was
// een leeg/oud scherm tonen. Met dit bestand zet Next.js de pagina in een
// Suspense-grens: de layout (nav) staat meteen, deze skeleton verschijnt direct
// bij navigeren, en de echte pagina streamt erin zodra de data er is. Ook Link-
// prefetch werkt hierdoor voor deze (dynamische) routes tot aan deze grens.
//
// Puur presentatie: geen data, geen auth — de auth-gate blijft in layout.tsx en
// in elke page.tsx.
export default function PortalLoading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Laden…</span>
      <div className="flex flex-col gap-2">
        <div className="h-8 w-56 animate-pulse rounded-lg bg-grijs-200" />
        <div className="h-4 w-32 animate-pulse rounded bg-grijs-100" />
      </div>
      {[0, 1, 2].map((i) => (
        <div key={i} className="rounded-xl border border-grijs-200 bg-white p-4 shadow-sm">
          <div className="h-5 w-40 animate-pulse rounded bg-grijs-200" />
          <div className="mt-4 flex flex-col gap-3">
            <div className="h-4 w-full animate-pulse rounded bg-grijs-100" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-grijs-100" />
          </div>
        </div>
      ))}
    </div>
  );
}
