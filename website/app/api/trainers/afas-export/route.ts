import { NextResponse, type NextRequest } from "next/server";
import { getPayload } from "payload";
import config from "@/payload.config";
import { verifyTrainerSessionCookie, TRAINER_SESSION_COOKIE_NAME } from "@/lib/trainers/auth";
import { haalDashboardData } from "@/lib/trainers/monday-links";
import { parseAfasExport } from "@/lib/trainers/afas-xlsx";
import { bouwAfasKoppeling, type AfasTrainingOptie } from "@/lib/trainers/afas-koppeling";
import { maakRateLimiter } from "@/lib/contact/validate";

// De trainer uploadt in zijn eigen omgeving. Het voorstel koppelt alleen
// aan scholen en trainingen uit zijn Monday-context; opslaan gebeurt pas
// via /opslaan.
const beperkAanvragen = maakRateLimiter(60_000, 10);
const MAX_BYTES = 2_000_000;

function isUpload(waarde: FormDataEntryValue | null): waarde is File {
  if (!waarde || typeof waarde === "string") return false;
  return typeof waarde.name === "string" && typeof waarde.size === "number" && typeof waarde.arrayBuffer === "function";
}

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const payload = await getPayload({ config });
  const sessie = await verifyTrainerSessionCookie(
    payload,
    request.cookies.get(TRAINER_SESSION_COOKIE_NAME)?.value
  );
  if (!sessie.trainer) return NextResponse.json({ error: "Niet ingelogd." }, { status: 401 });
  if (!beperkAanvragen.magVerder(String(sessie.trainer.id))) {
    return NextResponse.json(
      { error: "Te veel aanvragen — probeer het over een minuut opnieuw." },
      { status: 429 }
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Het bestand kon niet worden gelezen." }, { status: 400 });
  }

  const bestand = form.get("bestand");
  // Geen `instanceof File`: in sommige runtimes (en in de test) komt het
  // multipart-bestand uit een ander realm, waardoor instanceof faalt terwijl
  // name/size/arrayBuffer er gewoon zijn.
  if (!isUpload(bestand))
    return NextResponse.json({ error: "Kies een AFAS-export (.xlsx)." }, { status: 400 });
  const naam = bestand.name.toLowerCase();
  if (naam.endsWith(".xls") && !naam.endsWith(".xlsx")) {
    return NextResponse.json(
      { error: "Sla de AFAS-export op als .xlsx en probeer het opnieuw." },
      { status: 400 }
    );
  }
  if (bestand.size <= 0 || bestand.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "Dit bestand is leeg of te groot. Een AFAS-export is een klein .xlsx-bestand." },
      { status: 400 }
    );
  }

  const geparsed = parseAfasExport(new Uint8Array(await bestand.arrayBuffer()));
  if (!geparsed.ok) return NextResponse.json({ error: geparsed.fout }, { status: 422 });

  try {
    const data = await haalDashboardData(sessie.trainer);
    const trainingen: AfasTrainingOptie[] = data.alleTrainingen
      .filter((training) => training.status !== "geannuleerd")
      .map((training) => ({
        id: training.id,
        schoolId: training.schoolId,
        naam: training.naam,
        status: training.status,
        datum: training.datum,
        bewerkbaar: training.bron === "mijnleerlijn" && training.trainerboardItemId !== null,
      }));
    const voorstel = bouwAfasKoppeling({
      bestandsnaam: bestand.name.split(/[/\\]/).pop()?.slice(0, 180) || "export.xlsx",
      totaalRegels: geparsed.totaalRegels,
      reiskostenOvergeslagen: geparsed.reiskostenOvergeslagen,
      rijen: geparsed.rijen,
      scholen: data.bevestigdeScholen,
      trainingen,
    });
    return NextResponse.json(voorstel);
  } catch (error) {
    console.error("[api/trainers/afas-export] mislukt:", error);
    return NextResponse.json(
      { error: "De trainingen konden niet worden opgehaald. Probeer het opnieuw." },
      { status: 500 }
    );
  }
}
