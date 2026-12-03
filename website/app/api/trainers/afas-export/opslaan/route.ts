import { NextResponse, type NextRequest } from "next/server";
import { getPayload } from "payload";
import config from "@/payload.config";
import { verifyTrainerSessionCookie, TRAINER_SESSION_COOKIE_NAME } from "@/lib/trainers/auth";
import { werkDatumsBij, type TrainingMutatieUitkomst } from "@/lib/trainers/writeback";
import { maakAfasOpslaanMelding } from "@/lib/trainers/afas-opslaan";
import { maakRateLimiter } from "@/lib/contact/validate";

// Zelfde schrijfpad als de datumkiezer (werkDatumsBij → pasTrainingwijzigingToe):
// status wordt server-side Gepland, en een Monday-mutatie maakt de leescache
// ongeldig. Een training die niet van deze trainer is, bestaat voor hem niet.
const beperkAanvragen = maakRateLimiter(60_000, 10);
const ISO_DATUM = /^\d{4}-\d{2}-\d{2}$/;
const TRAINING_ID = /^\d+$/;
const MIN_DATUM = "2000-01-01";
const MAX_DATUM = "2100-12-31";

export const maxDuration = 60;

interface KoppelingBody {
  trainingId?: unknown;
  datum?: unknown;
}

interface RequestBody {
  bevestigOverschrijven?: unknown;
  koppelingen?: unknown;
}

function leesKoppelingen(body: RequestBody): { trainingId: string; datum: string }[] | null {
  if (!Array.isArray(body.koppelingen) || body.koppelingen.length === 0 || body.koppelingen.length > 100)
    return null;
  const koppelingen: { trainingId: string; datum: string }[] = [];
  for (const ruw of body.koppelingen as KoppelingBody[]) {
    if (!ruw || typeof ruw.trainingId !== "string" || typeof ruw.datum !== "string") return null;
    if (!TRAINING_ID.test(ruw.trainingId)) return null;
    if (!ISO_DATUM.test(ruw.datum) || ruw.datum < MIN_DATUM || ruw.datum > MAX_DATUM) return null;
    koppelingen.push({ trainingId: ruw.trainingId, datum: ruw.datum });
  }
  if (new Set(koppelingen.map((koppeling) => koppeling.trainingId)).size !== koppelingen.length) return null;
  return koppelingen;
}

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

  let body: RequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Ongeldige aanvraag." }, { status: 400 });
  }
  const koppelingen = leesKoppelingen(body);
  if (!koppelingen || typeof body.bevestigOverschrijven !== "boolean") {
    return NextResponse.json(
      { error: "Ongeldige aanvraag — kies per regel een training of sla hem over." },
      { status: 400 }
    );
  }

  try {
    const uitkomst = await werkDatumsBij(payload, sessie.trainer, koppelingen, {
      bevestigOverschrijven: body.bevestigOverschrijven,
    });
    if (uitkomst.soort === "niet_gevonden")
      return NextResponse.json({ error: "Training niet gevonden." }, { status: 404 });
    if (uitkomst.soort === "niet_bewerkbaar")
      return NextResponse.json({ error: uitkomst.boodschap }, { status: 422 });
    if (uitkomst.soort === "overschrijven_nodig") {
      return NextResponse.json(
        {
          error:
            "Een of meer trainingen hebben al een andere datum. Bevestig dat die datum overschreven mag worden.",
          overschrijvingen: uitkomst.trainingen,
        },
        { status: 409 }
      );
    }

    const samenvatting = maakAfasOpslaanMelding(
      uitkomst.perTraining.map((regel) => naarSchrijfUitkomst(regel.uitkomst))
    );
    return NextResponse.json(samenvatting);
  } catch (error) {
    console.error("[api/trainers/afas-export/opslaan] mislukt:", error);
    return NextResponse.json({ error: "Opslaan is mislukt. Probeer het opnieuw." }, { status: 500 });
  }
}

function naarSchrijfUitkomst(uitkomst: TrainingMutatieUitkomst): {
  soort: "niet_gevonden" | "niet_bewerkbaar" | "resultaat";
  algeheleStatus?:
    "volledig_geslaagd" | "deels_geslaagd" | "geweigerd_conflict" | "volledig_mislukt" | "niet_geactiveerd";
} {
  if (uitkomst.soort !== "resultaat") return { soort: uitkomst.soort };
  return { soort: "resultaat", algeheleStatus: uitkomst.resultaat.algeheleStatus };
}
