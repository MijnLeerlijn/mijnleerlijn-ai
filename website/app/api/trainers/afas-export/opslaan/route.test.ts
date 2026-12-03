import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { verifyTrainerSessionCookie } from "@/lib/trainers/auth";
import { werkDatumsBij } from "@/lib/trainers/writeback";
import type { AuthTrainer } from "@/lib/trainers/auth";

vi.mock("payload", () => ({ getPayload: vi.fn().mockResolvedValue({}) }));
vi.mock("@/payload.config", () => ({ default: {} }));
vi.mock("@/lib/trainers/auth", async (importOriginal) => {
  const echt = await importOriginal<typeof import("@/lib/trainers/auth")>();
  return { ...echt, verifyTrainerSessionCookie: vi.fn() };
});
vi.mock("@/lib/trainers/writeback", async (importOriginal) => {
  const echt = await importOriginal<typeof import("@/lib/trainers/writeback")>();
  return { ...echt, werkDatumsBij: vi.fn() };
});

const mockVerify = vi.mocked(verifyTrainerSessionCookie);
const mockWerk = vi.mocked(werkDatumsBij);

const TRAINER: AuthTrainer = {
  id: 7,
  name: "Wessel Kok",
  email: "wessel@mijnleerlijn.nl",
  mondayTrainerboardId: "1",
  mondayUitvoerderItemId: "2",
  actief: true,
};

function verzoek(body: unknown) {
  return new NextRequest("http://localhost:3000/api/trainers/afas-export/opslaan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  mockVerify.mockReset();
  mockWerk.mockReset();
  mockVerify.mockResolvedValue({ trainer: TRAINER, cookieAanwezig: true });
});

describe("POST /api/trainers/afas-export/opslaan", () => {
  it("weigert zonder trainersessie en schrijft niets", async () => {
    mockVerify.mockResolvedValue({ trainer: null, cookieAanwezig: false, reden: "geen-cookie" });
    const response = await POST(
      verzoek({ bevestigOverschrijven: false, koppelingen: [{ trainingId: "700", datum: "2026-12-04" }] })
    );
    expect(response.status).toBe(401);
    expect(mockWerk).not.toHaveBeenCalled();
  });

  it("weigert een training-id die geen Monday-item van deze trainer kan zijn", async () => {
    const response = await POST(
      verzoek({
        bevestigOverschrijven: false,
        koppelingen: [{ trainingId: "aanvullend:4", datum: "2026-12-04" }],
      })
    );
    expect(response.status).toBe(400);
    expect(mockWerk).not.toHaveBeenCalled();
  });

  it("schrijft nog niets wanneer een bestaande datum bevestiging nodig heeft", async () => {
    mockWerk.mockResolvedValue({
      soort: "overschrijven_nodig",
      trainingen: [{ trainingId: "700", huidigeDatum: "2026-01-12", nieuweDatum: "2026-12-04" }],
    });
    const response = await POST(
      verzoek({ bevestigOverschrijven: false, koppelingen: [{ trainingId: "700", datum: "2026-12-04" }] })
    );
    expect(response.status).toBe(409);
    expect(mockWerk).toHaveBeenCalledWith(
      expect.anything(),
      TRAINER,
      [{ trainingId: "700", datum: "2026-12-04" }],
      { bevestigOverschrijven: false }
    );
    expect((await response.json()).overschrijvingen).toEqual([
      { trainingId: "700", huidigeDatum: "2026-01-12", nieuweDatum: "2026-12-04" },
    ]);
  });

  it("geeft 404 wanneer de training niet van deze trainer is", async () => {
    mockWerk.mockResolvedValue({ soort: "niet_gevonden" });
    const response = await POST(
      verzoek({ bevestigOverschrijven: true, koppelingen: [{ trainingId: "999", datum: "2026-12-04" }] })
    );
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe("Training niet gevonden.");
  });

  it("geeft de Nederlandse bevestiging terug na een geslaagde schrijfactie", async () => {
    mockWerk.mockResolvedValue({
      soort: "resultaat",
      perTraining: [
        {
          trainingId: "700",
          uitkomst: {
            soort: "resultaat",
            resultaat: {
              kolomResultaten: [],
              algeheleStatus: "volledig_geslaagd",
              opnieuwProberen: { trainerboard: false, centraal: false },
            },
          },
        },
      ],
    });
    const response = await POST(
      verzoek({ bevestigOverschrijven: true, koppelingen: [{ trainingId: "700", datum: "2026-12-04" }] })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      melding: "De datums zijn opgeslagen.",
      allesGelukt: true,
      ietsOpgeslagen: true,
    });
  });
});
