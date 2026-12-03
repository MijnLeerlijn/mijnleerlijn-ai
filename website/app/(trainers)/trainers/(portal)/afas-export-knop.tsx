"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import type { AfasKoppelVoorstel } from "@/lib/trainers/afas-koppeling";
import { AfasExportDialoog } from "./afas-export-dialoog";

export function AfasExportKnop() {
  const router = useRouter();
  const invoerRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [bestandsnaam, setBestandsnaam] = useState("");
  const [laden, setLaden] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const [voorstel, setVoorstel] = useState<AfasKoppelVoorstel | null>(null);

  const sluiten = useCallback(() => {
    setOpen(false);
    setLaden(false);
    setFout(null);
    setVoorstel(null);
  }, []);
  const ververs = useCallback(() => router.refresh(), [router]);

  async function leesBestand(file: File) {
    setBestandsnaam(file.name);
    setVoorstel(null);
    setFout(null);
    setLaden(true);
    setOpen(true);
    try {
      const form = new FormData();
      form.set("bestand", file);
      const response = await fetch("/api/trainers/afas-export", {
        method: "POST",
        body: form,
        credentials: "same-origin",
      });
      const data = (await response.json().catch(() => ({}))) as AfasKoppelVoorstel & { error?: string };
      if (!response.ok) {
        setFout(data.error ?? "Het bestand kon niet worden gelezen.");
        return;
      }
      setVoorstel(data);
    } catch {
      setFout("Het bestand kon niet worden gelezen — controleer je verbinding en probeer het opnieuw.");
    } finally {
      setLaden(false);
    }
  }

  return (
    <>
      <input
        ref={invoerRef}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void leesBestand(file);
        }}
      />
      <button
        type="button"
        onClick={() => invoerRef.current?.click()}
        className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-body-sm font-semibold text-white shadow-sm transition-colors hover:bg-teal-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-donkerblauw focus-visible:ring-offset-2"
      >
        <Upload size={16} />
        AFAS-export uploaden
      </button>
      {open && (
        <AfasExportDialoog
          bestandsnaam={bestandsnaam}
          laden={laden}
          fout={fout}
          voorstel={voorstel}
          onSluiten={sluiten}
          onOpgeslagen={ververs}
        />
      )}
    </>
  );
}
