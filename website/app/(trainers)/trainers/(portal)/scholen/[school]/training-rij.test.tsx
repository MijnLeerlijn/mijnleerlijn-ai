import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TrainingRij } from "./training-rij";

// TrainingRij roept useRouter() rechtstreeks aan (router.refresh() na een
// geslaagde schrijving) — buiten een echte Next-navigatiecontext geeft dat
// "invariant expected app router to be mounted". Zelfde patroon als
// components/layouts/KnowledgeLayout.test.tsx (daar via een gemockt
// kindcomponent, hier rechtstreeks op de hook omdat TrainingRij 'm zelf
// gebruikt) — dit test uitsluitend TrainingRij se eigen gedrag, niet
// Next.js se router.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
}));

// Traineromgeving V1, Ronde 2 vervolg (2026-08-19) — dekt de nieuwe
// StatusPopover/DatumPopover/TrainingRij-interactie die de grote modal
// vervangt. jsdom (dit project se testomgeving) mist een echte native HTML
// popover-API-implementatie (geen showPopover/hidePopover-methodes op
// HTMLElement.prototype), maar levert wél zijn eigen UA-stylesheetregel
// "[popover]:not(:popover-open) { display: none }"
// (node_modules/jsdom/lib/jsdom/browser/default-stylesheet.css) — zonder een
// echte showPopover()-koppeling aan :popover-open blijft elke
// <div popover="auto"> daardoor permanent onzichtbaar voor Testing Library
// se rolgebaseerde queries, ook al staat de inhoud gewoon in de DOM. Deze
// polyfill zet daarom een expliciete inline display (wint in de CSS-cascade
// van de niet-!important stylesheetregel hierboven) i.p.v. een kale no-op.
// Alleen voor dít testbestand (geen wijziging aan vitest.setup.ts). De
// werkelijke positionering en native light-dismiss (klik buiten/Escape)
// zijn in jsdom sowieso niet zinvol te testen — dat blijft de taak van de
// losse, ad-hoc Playwright-verificatie tegen een echte browser. React's
// eigen open-state (niet de native popover-zichtbaarheid) bepaalt hier wat
// er getoond wordt, dus de daadwerkelijke interactielogica (fetch-aanroepen,
// laad-/conflict-/foutweergave, retry) is hier wél volledig betrouwbaar te
// testen.
beforeAll(() => {
  if (!("showPopover" in HTMLElement.prototype)) {
    Object.assign(HTMLElement.prototype, {
      showPopover(this: HTMLElement) {
        this.style.display = "block";
      },
      hidePopover(this: HTMLElement) {
        this.style.display = "none";
      },
      togglePopover(this: HTMLElement) {
        const zichtbaar = this.style.display !== "none";
        this.style.display = zichtbaar ? "none" : "block";
        return !zichtbaar;
      },
    });
  }
});

const BEWERKBARE_TRAINING = {
  id: "700",
  naam: "Training Montessori Gorinchem",
  status: "open" as const,
  ruweStatusTekst: null,
  datum: null,
  trainerboardItemId: "800",
  bron: "mijnleerlijn" as const,
};

function mockFetchEenmaal(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function geschrevenResultaat(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    kolomResultaten: [
      { record: "trainerboard", veld: "status", status: "geschreven", boodschap: "ok" },
      { record: "centraal", veld: "status", status: "geschreven", boodschap: "ok" },
    ],
    algeheleStatus: "volledig_geslaagd",
    opnieuwProberen: { trainerboard: false, centraal: false },
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TrainingRij — StatusPopover", () => {
  it("toont de 4 statuskeuzes met hun labels zodra de statusbadge wordt aangeklikt", async () => {
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: "Nieuw" }));

    expect(screen.getByRole("button", { name: /Gepland/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Gedaan/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Geannuleerd/ })).toBeInTheDocument();
  });

  it("stuurt bij het kiezen van een status een PATCH met de verwachte body en credentials: same-origin", async () => {
    const fetchMock = mockFetchEenmaal(200, geschrevenResultaat());
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: "Nieuw" }));
    await user.click(screen.getByRole("button", { name: /Gedaan/ }));

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/trainers/trainingen/700",
      expect.objectContaining({
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: { nieuweWaarde: "gedaan", verwachteHuidigeRuweTekst: null } }),
      })
    );
  });

  it("toont een compacte succesbevestiging (statustekst blijft zichtbaar, niet uitsluitend kleur) na een geslaagde schrijving", async () => {
    mockFetchEenmaal(200, geschrevenResultaat());
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: "Nieuw" }));
    await user.click(screen.getByRole("button", { name: /Gedaan/ }));

    await waitFor(() => expect(screen.getAllByText("Opgeslagen")).toHaveLength(2)); // trainerboard + centraal, allebei geschreven
    expect(screen.getAllByText(/Status$/).length).toBeGreaterThan(0); // statustekst blijft zichtbaar, niet uitsluitend kleur
  });

  it("toont conflictdetails (laatst gezien/nu op Monday/gewenste wijziging) en een 'opnieuw proberen'-knop bij een conflict", async () => {
    mockFetchEenmaal(
      200,
      geschrevenResultaat({
        kolomResultaten: [
          {
            record: "centraal",
            veld: "status",
            status: "conflict",
            boodschap: "Conflict",
            conflict: { laatstGezienDoorTrainer: null, huidigOpMonday: "Geannuleerd", gebruikerWildeZetten: "gedaan" },
          },
        ],
        algeheleStatus: "geweigerd_conflict",
        opnieuwProberen: { trainerboard: false, centraal: true },
      })
    );
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: "Nieuw" }));
    await user.click(screen.getByRole("button", { name: /Gedaan/ }));

    await waitFor(() => expect(screen.getByText(/Nu op Monday: Geannuleerd/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /Centrale training opnieuw proberen/ })).toBeInTheDocument();
  });

  it("'opnieuw proberen' stuurt een nieuw PATCH-verzoek met alleenRecord gescoped naar het mislukte record", async () => {
    const fetchMock = mockFetchEenmaal(
      200,
      geschrevenResultaat({
        kolomResultaten: [{ record: "trainerboard", veld: "status", status: "mislukt", boodschap: "Monday tijdelijk onbereikbaar" }],
        algeheleStatus: "volledig_mislukt",
        opnieuwProberen: { trainerboard: true, centraal: false },
      })
    );
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: "Nieuw" }));
    await user.click(screen.getByRole("button", { name: /Gedaan/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Trainerboard opnieuw proberen/ })).toBeInTheDocument());

    fetchMock.mockClear();
    await user.click(screen.getByRole("button", { name: /Trainerboard opnieuw proberen/ }));

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/trainers/trainingen/700",
      expect.objectContaining({
        body: JSON.stringify({ status: { nieuweWaarde: "gedaan", verwachteHuidigeRuweTekst: null }, alleenRecord: "trainerboard" }),
      })
    );
  });

  it("toont een generieke foutmelding bij een netwerkfout, zonder de popover te laten crashen", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("network down"))
    );
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: "Nieuw" }));
    await user.click(screen.getByRole("button", { name: /Gedaan/ }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/verbinding/i));
  });
});

function klikDatumTrigger(user: ReturnType<typeof userEvent.setup>) {
  // Formattering is locale-afhankelijk (formatKorteDatum) — zoek daarom op
  // het jaartal i.p.v. de exacte tekst "1 sep 2026".
  const trigger = screen.getAllByRole("button").find((el) => /2026|sep/i.test(el.textContent ?? ""));
  if (!trigger) throw new Error("datumtrigger niet gevonden");
  return user.click(trigger);
}

function patchBody(fetchMock: ReturnType<typeof mockFetchEenmaal>) {
  const [, init] = fetchMock.mock.calls[0]!;
  return JSON.parse((init as RequestInit).body as string) as {
    datum: { nieuweWaarde: string | null; verwachteHuidigeWaarde: string | null };
  };
}

describe("TrainingRij — DatumPopover", () => {
  it("toont 'Datum plannen' zolang er nog geen datum is, en de aankondiging dat opslaan de status op Gepland zet", async () => {
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));

    expect(screen.getByText(/status op Gepland/)).toBeInTheDocument();
    expect(screen.getByLabelText("Datum plannen")).toHaveAttribute("min", "2000-01-01");
    expect(screen.getByLabelText("Datum plannen")).toHaveAttribute("max", "2100-12-31");
  });

  it("stuurt pas na een klik op Opslaan een PATCH met de verwachte body", async () => {
    const fetchMock = mockFetchEenmaal(
      200,
      geschrevenResultaat({
        kolomResultaten: [
          { record: "trainerboard", veld: "datum", status: "geschreven", boodschap: "ok" },
          { record: "centraal", veld: "datum", status: "geschreven", boodschap: "ok" },
        ],
      })
    );
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));
    // Een directe waarde-set is betrouwbaarder dan userEvent.type op een
    // date-input in jsdom (die werkt per segment).
    fireEvent.change(screen.getByLabelText("Datum plannen"), { target: { value: "2026-09-01" } });
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Opslaan" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/trainers/trainingen/700",
      expect.objectContaining({ method: "PATCH", credentials: "same-origin" })
    );
    const body = patchBody(fetchMock);
    expect(body.datum.nieuweWaarde).toBe("2026-09-01");
    expect(body.datum.verwachteHuidigeWaarde).toBeNull();
  });

  it("slaat niets op zolang je alleen een andere datum kiest, en verstuurt daarna de laatst gekozen datum", async () => {
    const fetchMock = mockFetchEenmaal(
      200,
      geschrevenResultaat({
        kolomResultaten: [
          { record: "trainerboard", veld: "datum", status: "geschreven", boodschap: "ok" },
          { record: "centraal", veld: "datum", status: "geschreven", boodschap: "ok" },
        ],
      })
    );
    const user = userEvent.setup();
    render(<TrainingRij training={{ ...BEWERKBARE_TRAINING, datum: "2026-09-01" }} schoolId="500" />);

    await klikDatumTrigger(user);
    const invoer = screen.getByLabelText("Datum wijzigen");
    fireEvent.change(invoer, { target: { value: "2026-10-01" } });
    fireEvent.change(invoer, { target: { value: "2026-11-01" } });

    expect(invoer).toHaveValue("2026-11-01");
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Opslaan" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = patchBody(fetchMock);
    expect(body.datum.nieuweWaarde).toBe("2026-11-01");
    expect(body.datum.verwachteHuidigeWaarde).toBe("2026-09-01");
  });

  it("Annuleren sluit zonder iets te versturen", async () => {
    const fetchMock = mockFetchEenmaal(200, geschrevenResultaat({ kolomResultaten: [] }));
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));
    fireEvent.change(screen.getByLabelText("Datum plannen"), { target: { value: "2026-09-01" } });
    await user.click(screen.getByRole("button", { name: "Annuleren" }));

    expect(fetchMock).not.toHaveBeenCalled();
    // Heropenen toont weer de oorspronkelijke (lege) waarde, niet de geannuleerde keuze.
    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));
    expect(screen.getByLabelText("Datum plannen")).toHaveValue("");
  });

  it("houdt Opslaan uitgeschakeld bij een lege of ongewijzigde datum", async () => {
    const user = userEvent.setup();
    render(<TrainingRij training={{ ...BEWERKBARE_TRAINING, datum: "2026-09-01" }} schoolId="500" />);

    await klikDatumTrigger(user);
    const opslaan = screen.getByRole("button", { name: "Opslaan" });
    expect(opslaan).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Datum wijzigen"), { target: { value: "2026-10-05" } });
    expect(opslaan).toBeEnabled();

    fireEvent.change(screen.getByLabelText("Datum wijzigen"), { target: { value: "" } });
    expect(opslaan).toBeDisabled();
  });

  it("houdt Opslaan uitgeschakeld voor een datum buiten 2000-2100, ook bij submit", async () => {
    const fetchMock = mockFetchEenmaal(200, geschrevenResultaat({ kolomResultaten: [] }));
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));
    const invoer = screen.getByLabelText("Datum plannen");
    const opslaan = screen.getByRole("button", { name: "Opslaan" });

    for (const waarde of ["0002-09-01", "1999-12-31", "2101-01-01"]) {
      fireEvent.change(invoer, { target: { value: waarde } });
      expect(opslaan).toBeDisabled();
      expect(screen.getByRole("alert")).toHaveTextContent(/tussen 2000 en 2100/);
      fireEvent.submit(invoer.closest("form")!);
      expect(fetchMock).not.toHaveBeenCalled();
    }

    for (const waarde of ["2000-01-01", "2100-12-31"]) {
      fireEvent.change(invoer, { target: { value: waarde } });
      expect(opslaan).toBeEnabled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    }
  });

  it("slaat ook op wanneer het formulier wordt verstuurd (Enter)", async () => {
    const fetchMock = mockFetchEenmaal(
      200,
      geschrevenResultaat({ kolomResultaten: [{ record: "centraal", veld: "datum", status: "geschreven", boodschap: "ok" }] })
    );
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);

    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));
    const invoer = screen.getByLabelText("Datum plannen");
    fireEvent.change(invoer, { target: { value: "2026-09-01" } });
    // jsdom levert geen betrouwbare Enter-naar-submit op <input type="date">.
    // Het formulier is precies het pad dat Enter in de browser neemt.
    fireEvent.submit(invoer.closest("form")!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(patchBody(fetchMock).datum.nieuweWaarde).toBe("2026-09-01");
  });

  it("Datum verwijderen negeert een nog niet opgeslagen keuze en stuurt null", async () => {
    const fetchMock = mockFetchEenmaal(
      200,
      geschrevenResultaat({
        kolomResultaten: [
          { record: "trainerboard", veld: "datum", status: "geschreven", boodschap: "ok" },
          { record: "centraal", veld: "datum", status: "geschreven", boodschap: "ok" },
        ],
      })
    );
    const user = userEvent.setup();
    render(<TrainingRij training={{ ...BEWERKBARE_TRAINING, datum: "2026-09-01" }} schoolId="500" />);

    await klikDatumTrigger(user);
    fireEvent.change(screen.getByLabelText("Datum wijzigen"), { target: { value: "2026-10-01" } });
    await user.click(screen.getByRole("button", { name: /Datum verwijderen/ }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const body = patchBody(fetchMock);
    expect(body.datum.nieuweWaarde).toBeNull();
    expect(body.datum.verwachteHuidigeWaarde).toBe("2026-09-01");
  });

  it("toont geen 'Datum verwijderen' zolang er nog geen datum is", async () => {
    const user = userEvent.setup();
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);
    await user.click(screen.getByRole("button", { name: /Datum plannen/ }));
    expect(screen.queryByRole("button", { name: /Datum verwijderen/ })).not.toBeInTheDocument();
  });

  it("toont 'Datum verwijderen' als secundaire actie zodra er al een datum is", async () => {
    // Een NIEUWE render (niet rerender() op dezelfde instance) — in de echte
    // app krijgt TrainingRij nooit een levende prop-wijziging op een reeds
    // gemount instance: na een geslaagde schrijving doet router.refresh() de
    // hele server-boom opnieuw ophalen, waardoor dit component met de nieuwe
    // training-data vers remount. baselineDatum (useState) volgt daarom
    // terecht alleen de INITIËLE prop, niet een latere prop-wijziging op
    // dezelfde instance.
    const user = userEvent.setup();
    render(<TrainingRij training={{ ...BEWERKBARE_TRAINING, datum: "2026-09-01" }} schoolId="500" />);
    // Formattering is locale-afhankelijk (formatKorteDatum) — zoek daarom op
    // de accessible name via het label-patroon i.p.v. de exacte tekst.
    const triggers = screen.getAllByRole("button");
    const datumTrigger = triggers.find((el) => /2026|sep/i.test(el.textContent ?? ""));
    expect(datumTrigger).toBeTruthy();
    await user.click(datumTrigger!);
    expect(screen.getByRole("button", { name: /Datum verwijderen/ })).toBeInTheDocument();
  });
});

describe("TrainingRij — niet-bewerkbare training (geen trainerboardItemId)", () => {
  it("toont statische, niet-klikbare badge/datum in plaats van de popovers", () => {
    render(<TrainingRij training={{ ...BEWERKBARE_TRAINING, trainerboardItemId: null }} schoolId="500" />);
    expect(screen.queryByRole("button", { name: "Nieuw" })).not.toBeInTheDocument();
    expect(screen.getByText("Nieuw")).toBeInTheDocument(); // wél als platte tekst/badge zichtbaar
  });
});

// Upsell-ronde (2026-09-02, spec §A4) — een aanvullende training heeft
// ALTIJD trainerboardItemId: null (geen Monday-tegenhanger), maar mag —
// anders dan een gewone ML-training zonder trainerboardItemId hierboven —
// wél altijd de verslag-CTA tonen: "behandel een aanvullende training
// verder als een normale training", alleen de Monday-status/datum-popovers
// blijven terecht onbereikbaar (er is niets om naar te schrijven).
const AANVULLENDE_TRAINING = { ...BEWERKBARE_TRAINING, id: "aanvullend:1", trainerboardItemId: null, bron: "aanvullend" as const };

describe("TrainingRij — aanvullende training (spec §A4/§A5)", () => {
  it("toont, anders dan een ML-training zonder trainerboardItemId, wél de verslag-CTA", () => {
    render(<TrainingRij training={AANVULLENDE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} />);
    const link = screen.getByRole("link", { name: /Verslag maken/ });
    expect(link).toHaveAttribute("href", "/scholen/500/trainingen/aanvullend:1/verslag");
  });

  it("toont een 'Aanvullend'-label naast de trainingnaam", () => {
    render(<TrainingRij training={AANVULLENDE_TRAINING} schoolId="500" />);
    expect(screen.getByText("Aanvullend")).toBeInTheDocument();
  });

  it("toont geen 'Aanvullend'-label bij een gewone MijnLeerlijn-training", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);
    expect(screen.queryByText("Aanvullend")).not.toBeInTheDocument();
  });

  it("toont, net als elke andere training zonder trainerboardItemId, de statische badge/datum i.p.v. de Monday-popovers", () => {
    render(<TrainingRij training={AANVULLENDE_TRAINING} schoolId="500" />);
    expect(screen.queryByRole("button", { name: "Nieuw" })).not.toBeInTheDocument();
  });
});

// Traineromgeving V1, Ronde 3 (2026-08-24) — spec §16 CTA-wiring. Uitsluitend
// zichtbaar wanneer toonLogboekStatus true is (verslag_nog_invullen/gedaan-
// secties, zie scholen/[school]/page.tsx) — nooit op Open/Komend, waar een
// verslagprompt nog geen zin heeft.
describe("TrainingRij — trainingsverslag-CTA (spec §16)", () => {
  it("toont geen verslag-CTA wanneer toonLogboekStatus niet is meegegeven (bv. Open/Komend-secties)", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);
    expect(screen.queryByRole("link", { name: /Verslag/ })).not.toBeInTheDocument();
  });

  it("toont 'Verslag maken' (prominente knop) wanneer het logboek nog niet is ingevuld en er geen lokaal verslag bestaat", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} />);
    const link = screen.getByRole("link", { name: /Verslag maken/ });
    expect(link).toHaveAttribute("href", "/scholen/500/trainingen/700/verslag");
  });

  it("toont 'Verslag afronden' zodra er al een lokaal verslag met status 'gedeeltelijk' bestaat, ook al zegt Monday nog 'niet ingevuld' (lokale staat wint)", () => {
    render(
      <TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} verslag={{ status: "gedeeltelijk" }} />
    );
    expect(screen.getByRole("link", { name: /Verslag afronden/ })).toBeInTheDocument();
  });

  it("toont de rustigere 'Verslag bekijken'-link wanneer Monday's logboekvlag al true is en er geen lokaal verslag bekend is", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={true} />);
    expect(screen.getByRole("link", { name: /Verslag bekijken/ })).toBeInTheDocument();
  });

  it("toont 'Verslag bekijken' voor een lokaal 'voltooid' verslag", () => {
    render(
      <TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={true} verslag={{ status: "voltooid" }} />
    );
    expect(screen.getByRole("link", { name: /Verslag bekijken/ })).toBeInTheDocument();
  });

  it("toont geen verslag-CTA voor een niet-bewerkbare training (geen trainerboardItemId), ook al is toonLogboekStatus true", () => {
    render(
      <TrainingRij training={{ ...BEWERKBARE_TRAINING, trainerboardItemId: null }} schoolId="500" toonLogboekStatus logboekIngevuld={false} />
    );
    expect(screen.queryByRole("link", { name: /Verslag/ })).not.toBeInTheDocument();
  });

  // Ronde 3.5 (telefonie, spec §13) — een nog-te-controleren ingesproken
  // concept krijgt een eigen, herkenbare CTA i.p.v. het gewone "Verslag
  // afmaken" (dat impliceert "nog beginnen", terwijl hier al een
  // AI-voorstel klaarstaat).
  it("toont 'Ingesproken verslag controleren' voor een concept met bron='telefoon', in plaats van het gewone 'Verslag afmaken'", () => {
    render(
      <TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} verslag={{ status: "concept", bron: "telefoon" }} />
    );
    const link = screen.getByRole("link", { name: /Ingesproken verslag controleren/ });
    expect(link).toHaveAttribute("href", "/scholen/500/trainingen/700/verslag");
    expect(link).toHaveClass("bg-teal-600"); // opvallend, net als de andere actie-vereisende CTA's
    expect(screen.queryByRole("link", { name: /^Verslag afmaken$/ })).not.toBeInTheDocument();
  });

  it("een portalconcept (bron='portal' of onbekend) blijft gewoon 'Verslag afmaken' tonen — geen telefonie-specifieke tekst zonder telefonie", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} verslag={{ status: "concept" }} />);
    expect(screen.getByRole("link", { name: /Verslag afmaken/ })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Ingesproken/ })).not.toBeInTheDocument();
  });
});

// Schooldetail-UX-ronde (2026-08-25) — opdrachtseis: "'Verslag maken' moet
// opvallend zijn; 'Logboek niet ingevuld' mag niet de primaire boodschap
// zijn; 'Verslag bekijken' mag juist een kleine, secundaire actie zijn."
describe("TrainingRij — CTA-nadruk en verwijderde systeemtaal (Schooldetail-UX-ronde)", () => {
  it("'Verslag maken' is de opvallende (prominente knop-stijl) CTA", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} />);
    const link = screen.getByRole("link", { name: /Verslag maken/ });
    expect(link).toHaveClass("bg-teal-600");
  });

  it("'Verslag afronden' (lokaal concept al onderweg) is óók de opvallende CTA", () => {
    render(
      <TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} verslag={{ status: "gedeeltelijk" }} />
    );
    expect(screen.getByRole("link", { name: /Verslag afronden/ })).toHaveClass("bg-teal-600");
  });

  it("'Verslag bekijken' is bewust de rustige, kleine CTA (geen prominente knop-stijl) — ook wanneer er al een lokaal 'voltooid' verslag bestaat", () => {
    render(
      <TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={true} verslag={{ status: "voltooid" }} />
    );
    const link = screen.getByRole("link", { name: /Verslag bekijken/ });
    expect(link).not.toHaveClass("bg-teal-600");
    expect(link).toHaveClass("hover:underline");
  });

  it("'Verslag bekijken' is ook rustig zonder lokaal verslag (Monday's logboekvlag al true)", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={true} />);
    expect(screen.getByRole("link", { name: /Verslag bekijken/ })).not.toHaveClass("bg-teal-600");
  });

  it("toont nergens meer de systeemtaal 'Logboek ingevuld'/'Logboek niet ingevuld' (opdrachtseis: de CTA is de primaire boodschap, niet dit badge)", () => {
    const { rerender } = render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={false} />);
    expect(screen.queryByText(/Logboek niet ingevuld/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Logboek ingevuld$/)).not.toBeInTheDocument();

    rerender(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" toonLogboekStatus logboekIngevuld={true} />);
    expect(screen.queryByText(/Logboek niet ingevuld/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Logboek ingevuld$/)).not.toBeInTheDocument();
  });

  it("de statusbadge van een niet-bewerkbare training is vlakgevuld/duidelijk (TRAINING_STATUS_BADGE), niet de vroegere bleke pastelversie", () => {
    render(<TrainingRij training={{ ...BEWERKBARE_TRAINING, trainerboardItemId: null, status: "open" }} schoolId="500" />);
    const badge = screen.getByText("Nieuw");
    expect(badge).toHaveClass("bg-amber-500");
    expect(badge).toHaveClass("text-white");
  });

  it("de klikbare statustrigger (StatusPopover) is óók vlakgevuld/duidelijk, dezelfde kleuridentiteit als de popoverkeuzes zelf", () => {
    render(<TrainingRij training={BEWERKBARE_TRAINING} schoolId="500" />);
    const trigger = screen.getByRole("button", { name: "Nieuw" });
    expect(trigger).toHaveClass("bg-amber-500");
    expect(trigger).toHaveClass("text-white");
  });
});
