import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { verifyTrainerSessionCookie } from "@/lib/trainers/auth";
import { haalDashboardData } from "@/lib/trainers/monday-links";
import type { AuthTrainer } from "@/lib/trainers/auth";

vi.mock("payload", () => ({ getPayload: vi.fn().mockResolvedValue({}) }));
vi.mock("@/payload.config", () => ({ default: {} }));
vi.mock("@/lib/trainers/auth", async (importOriginal) => {
  const echt = await importOriginal<typeof import("@/lib/trainers/auth")>();
  return { ...echt, verifyTrainerSessionCookie: vi.fn() };
});
vi.mock("@/lib/trainers/monday-links", async (importOriginal) => {
  const echt = await importOriginal<typeof import("@/lib/trainers/monday-links")>();
  return { ...echt, haalDashboardData: vi.fn() };
});

const mockVerify = vi.mocked(verifyTrainerSessionCookie);
const mockDashboard = vi.mocked(haalDashboardData);

const TRAINER: AuthTrainer = {
  id: 7,
  name: "Wessel Kok",
  email: "wessel@mijnleerlijn.nl",
  mondayTrainerboardId: "1",
  mondayUitvoerderItemId: "2",
  actief: true,
};

const FIXTURE = new Uint8Array(
  readFileSync(join(__dirname, "../../../../lib/trainers/fixtures/afas-nacalculatie-voorbeeld.xlsx"))
);

function verzoek(bestand?: File) {
  // NextRequest se formData() in deze testomgeving maakt binaire uploads
  // stuk. De route leest alleen form.get("bestand"); die aanroep stubben we
  // met het echte bestand. De parser zelf wordt tegen de xlsx-bytes getest
  // in lib/trainers/afas-koppeling.test.ts.
  const request = new NextRequest("http://localhost:3000/api/trainers/afas-export", { method: "POST" });
  vi.spyOn(request, "formData").mockResolvedValue({
    get: (naam: string) => (naam === "bestand" ? (bestand ?? null) : null),
  } as unknown as FormData);
  return request;
}

beforeEach(() => {
  mockVerify.mockReset();
  mockDashboard.mockReset();
  mockVerify.mockResolvedValue({ trainer: TRAINER, cookieAanwezig: true });
});

describe("POST /api/trainers/afas-export", () => {
  it("weigert zonder trainersessie", async () => {
    mockVerify.mockResolvedValue({ trainer: null, cookieAanwezig: false, reden: "geen-cookie" });
    const response = await POST(verzoek(new File([FIXTURE], "export.xlsx")));
    expect(response.status).toBe(401);
    expect(mockDashboard).not.toHaveBeenCalled();
  });

  it("koppelt alleen de scholen en trainingen van de ingelogde trainer", async () => {
    const training = (extra: {
      id: string;
      naam: string;
      status: "gepland" | "gedaan";
      datum: string;
      schoolId: string;
      schoolNaam: string;
    }) => ({
      ...extra,
      ruweStatusTekst: extra.status,
      logboekIngevuld: false,
      trainerboardItemId: `tb-${extra.id}`,
      bron: "mijnleerlijn" as const,
    });
    mockDashboard.mockResolvedValue({
      trainingenVandaag: [],
      komendeTrainingen: [],
      aantalScholen: 2,
      logboekOpenstaand: [],
      bevestigdeScholen: [
        { id: "school-1", naam: "Montessori Gorinchem" },
        { id: "school-2", naam: "Montessori Bilthoven" },
      ],
      totaalTrainingen: 2,
      alleTrainingen: [
        training({
          id: "700",
          naam: "Training",
          status: "gepland",
          datum: "2026-12-04",
          schoolId: "school-1",
          schoolNaam: "Montessori Gorinchem",
        }),
        training({
          id: "701",
          naam: "Training dagdeel",
          status: "gedaan",
          datum: "2026-11-03",
          schoolId: "school-2",
          schoolNaam: "Montessori Bilthoven",
        }),
      ],
    });
    const response = await POST(verzoek(new File([FIXTURE], "Nacalculatie uitgebreid.xlsx")));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.reiskostenOvergeslagen).toBe(4);
    expect(body.scholen).toEqual([
      { id: "school-2", naam: "Montessori Bilthoven" },
      { id: "school-1", naam: "Montessori Gorinchem" },
    ]);
    const gorinchem = body.rijen.find(
      (rij: { datum: string; soort: string }) => rij.datum === "2026-12-04" && rij.soort === "fysiek"
    );
    expect(gorinchem.schoolId).toBe("school-1");
    expect(gorinchem.trainingId).toBe("700");
    expect(mockDashboard).toHaveBeenCalledWith(TRAINER);
  });

  it("geeft een Nederlandse fout bij een bestand dat geen AFAS-export is", async () => {
    const response = await POST(verzoek(new File(["geen excel"], "aantekeningen.xlsx")));
    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/\.xlsx|AFAS-nacalculatie/);
    expect(mockDashboard).not.toHaveBeenCalled();
  });
});
