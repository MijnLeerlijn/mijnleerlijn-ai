import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { parseAfasExport } from "@/lib/trainers/afas-xlsx";
import { bouwAfasKoppeling, type AfasTrainingOptie } from "@/lib/trainers/afas-koppeling";
import { AfasExportDialoog } from "./afas-export-dialoog";
import { AfasExportKnop } from "./afas-export-knop";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

const CONTEXT = JSON.parse(
  readFileSync(join(__dirname, "../../../../lib/trainers/fixtures/afas-voorbeeld-context.json"), "utf8")
) as {
  scholen: { id: string; naam: string }[];
  trainingen: AfasTrainingOptie[];
};
const geparsed = parseAfasExport(
  new Uint8Array(
    readFileSync(join(__dirname, "../../../../lib/trainers/fixtures/afas-nacalculatie-voorbeeld.xlsx"))
  )
);
if (!geparsed.ok) throw new Error(geparsed.fout);
const VOORSTEL = bouwAfasKoppeling({
  bestandsnaam: "Nacalculatie uitgebreid.xlsx",
  totaalRegels: geparsed.totaalRegels,
  reiskostenOvergeslagen: geparsed.reiskostenOvergeslagen,
  rijen: geparsed.rijen,
  scholen: CONTEXT.scholen,
  trainingen: CONTEXT.trainingen,
});

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("AfasExportDialoog", () => {
  it("toont de voorbeeld-export zoals in de tekening, en slaat nog niets op", () => {
    render(
      <AfasExportDialoog
        bestandsnaam="Nacalculatie uitgebreid.xlsx"
        laden={false}
        fout={null}
        voorstel={VOORSTEL}
        onSluiten={() => {}}
        onOpgeslagen={() => {}}
      />
    );

    expect(screen.getByRole("dialog", { name: "Trainingen uit AFAS koppelen" })).toBeInTheDocument();
    expect(screen.getByText(/15 regels, waarvan 4 reiskosten niet getoond/)).toBeInTheDocument();
    expect(screen.getByText("6 staan al goed")).toBeInTheDocument();
    expect(screen.getByText("2 op dezelfde dag")).toBeInTheDocument();
    expect(screen.getByText("3 voorbereidingen overslaan")).toBeInTheDocument();
    expect(screen.getByText("dinsdag 3 november 2026")).toBeInTheDocument();
    expect(screen.getByText("vrijdag 4 december 2026")).toBeInTheDocument();
    expect(screen.getByText("Ook Bilthoven op deze dag")).toBeInTheDocument();
    expect(screen.getByText("Ook Oosterwold op deze dag")).toBeInTheDocument();
    expect(screen.getAllByText("Staat al goed")).toHaveLength(6);
    expect(screen.getAllByText("Geen losse voorbereiding")).toHaveLength(3);
    expect(
      screen.getByText(
        "Er wordt niets opgeslagen tot je op “Opslaan” drukt. In de keuzelijsten kun je een andere school of training kiezen."
      )
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole("option", { name: "Leerdoelen cyclus analyse · Gedaan 23 nov" }).length
    ).toBeGreaterThan(0);
  });

  it("schrijft pas na een bevestiging wanneer een training al een andere datum heeft", async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .fn()
      .mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          melding: "De datums zijn opgeslagen.",
          allesGelukt: true,
          ietsOpgeslagen: true,
        }),
      });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <AfasExportDialoog
        bestandsnaam="export.xlsx"
        laden={false}
        fout={null}
        voorstel={VOORSTEL}
        onSluiten={() => {}}
        onOpgeslagen={() => {}}
      />
    );

    const schatkist = screen.getAllByRole("combobox", {
      name: "Training bij ons voor Schatkist HHwaard",
    })[0]!;
    const optie = [...(schatkist as HTMLSelectElement).options].find(
      (option) => option.textContent === "Training · Gedaan 12 aug"
    );
    expect(optie).toBeTruthy();
    await user.selectOptions(schatkist, optie!.value);

    expect(screen.getByText("Andere datum: 12 aug")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Opslaan" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText(/al een andere datum/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Toch opslaan" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.bevestigOverschrijven).toBe(true);
    expect(
      body.koppelingen.some((koppeling: { trainingId: string }) => koppeling.trainingId === optie!.value)
    ).toBe(true);
    expect(body.koppelingen).toHaveLength(8);
  });
});

describe("AfasExportKnop", () => {
  it("staat op het dashboard als uploadknop", () => {
    render(<AfasExportKnop />);
    expect(screen.getByRole("button", { name: "AFAS-export uploaden" })).toBeInTheDocument();
  });
});
