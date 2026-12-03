import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { parseAfasExport } from "./afas-xlsx";
import {
  AFAS_OVERSLAAN,
  bouwAfasKoppeling,
  bepaalMelding,
  chipTekst,
  meldingTekst,
  schoolfragmentUitOmschrijving,
  stelSchoolVoor,
  telMeldingen,
  toonTrainingNaam,
  trainingKeuzeLabel,
  type AfasTrainingOptie,
} from "./afas-koppeling";
import { maakAfasOpslaanMelding } from "./afas-opslaan";

const FIXTURE = join(__dirname, "fixtures", "afas-nacalculatie-voorbeeld.xlsx");
const CONTEXT = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "afas-voorbeeld-context.json"), "utf8")
) as {
  scholen: { id: string; naam: string }[];
  trainingen: AfasTrainingOptie[];
};

function maakXlsx(rijen: string[][]): Uint8Array {
  const strings: string[] = [];
  const indexVan = (tekst: string) => {
    const bestaand = strings.indexOf(tekst);
    if (bestaand >= 0) return bestaand;
    strings.push(tekst);
    return strings.length - 1;
  };
  const alle = [["Datum", "Itemcode", "Omschrijving"], ...rijen];
  const rowXml = alle
    .map((rij, rijIndex) => {
      const cellen = rij
        .map((waarde, kolom) => {
          const ref = `${String.fromCharCode(65 + kolom)}${rijIndex + 1}`;
          if (kolom === 0 && rijIndex > 0 && /^\d+(\.\d+)?$/.test(waarde))
            return `<c r="${ref}"><v>${waarde}</v></c>`;
          return `<c r="${ref}" t="s"><v>${indexVan(waarde)}</v></c>`;
        })
        .join("");
      return `<row r="${rijIndex + 1}">${cellen}</row>`;
    })
    .join("");
  const shared = `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings
    .map((tekst) => `<si><t>${tekst}</t></si>`)
    .join("")}</sst>`;
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="1 Nacalculatie uitgebreid" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
  return zipSync({
    "xl/workbook.xml": strToU8(workbook),
    "xl/_rels/workbook.xml.rels": strToU8(rels),
    "xl/sharedStrings.xml": strToU8(shared),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  });
}

describe("parseAfasExport", () => {
  const bytes = new Uint8Array(readFileSync(FIXTURE));
  const geparsed = parseAfasExport(bytes);

  it("leest de voorbeeld-export: itemcodes, reiskosten weg, datums als Excel-seriën", () => {
    expect(geparsed.ok).toBe(true);
    if (!geparsed.ok) return;
    expect(geparsed.totaalRegels).toBe(15);
    expect(geparsed.reiskostenOvergeslagen).toBe(4);
    expect(geparsed.rijen).toHaveLength(11);
    expect(geparsed.rijen.map((rij) => rij.itemcode).sort()).toEqual([
      "TR20506",
      "TR20506",
      "TR20506",
      "TR20506",
      "TR20506",
      "TR20507",
      "TR20507",
      "TR20508",
      "TR20508",
      "TR20508",
      "TR20508",
    ]);
    expect(new Set(geparsed.rijen.map((rij) => rij.datum))).toEqual(
      new Set(["2026-11-03", "2026-11-11", "2026-11-16", "2026-11-18", "2026-11-23", "2026-12-04"])
    );
    expect(
      geparsed.rijen
        .filter((rij) => rij.datum === "2026-12-04")
        .map((rij) => rij.itemcode)
        .sort()
    ).toEqual(["TR20506", "TR20508"]);
  });

  it("weigert een bestand dat geen xlsx is", () => {
    const uitkomst = parseAfasExport(strToU8("dit is geen excel"));
    expect(uitkomst.ok).toBe(false);
    if (uitkomst.ok) return;
    expect(uitkomst.fout).toMatch(/\.xlsx/);
  });

  it("weigert een xlsx zonder de AFAS-kolommen", () => {
    const workbook = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Blad1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    const rels = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;
    const shared = `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Naam</t></si><si><t>Wessel</t></si></sst>`;
    const sheet = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row></sheetData></worksheet>`;
    const uitkomst = parseAfasExport(
      zipSync({
        "xl/workbook.xml": strToU8(workbook),
        "xl/_rels/workbook.xml.rels": strToU8(rels),
        "xl/sharedStrings.xml": strToU8(shared),
        "xl/worksheets/sheet1.xml": strToU8(sheet),
      })
    );
    expect(uitkomst.ok).toBe(false);
    if (uitkomst.ok) return;
    expect(uitkomst.fout).toMatch(/Datum, Itemcode en Omschrijving/);
  });

  it("weigert een onbekende itemcode", () => {
    const uitkomst = parseAfasExport(
      maakXlsx([["46360", "TR99999", "Fysieke bijeenkomsten MijnLeerlijn -> Montessori Gorinchem"]])
    );
    expect(uitkomst.ok).toBe(false);
    if (uitkomst.ok) return;
    expect(uitkomst.fout).toMatch(/TR99999/);
  });

  it("leest een datum die als tekst is opgeslagen", () => {
    const uitkomst = parseAfasExport(
      maakXlsx([["4-12-2026", "TR20506", "Fysieke bijeenkomsten MijnLeerlijn -> Montessori Gorinchem"]])
    );
    expect(uitkomst.ok).toBe(true);
    if (!uitkomst.ok) return;
    expect(uitkomst.rijen[0]?.datum).toBe("2026-12-04");
    expect(uitkomst.reiskostenOvergeslagen).toBe(0);
  });
});

describe("schoolfragment en schoolvoorstel", () => {
  it("haalt het schooldeel achter het pijltje vandaan, inclusief de duur", () => {
    expect(
      schoolfragmentUitOmschrijving("Online Bijeenkomsten MijnLeerlijn --> De vrijeschool Oosterwold 1,5 uur")
    ).toBe("De vrijeschool Oosterwold 1,5 uur");
    expect(schoolfragmentUitOmschrijving("Fysieke bijeenkomsten MijnLeerlijn -- Montessori Bilthoven")).toBe(
      "Montessori Bilthoven"
    );
    expect(schoolfragmentUitOmschrijving("Fysieke bijeenkomsten MijnLeerlijn --> Mont NIeuwekerk")).toBe(
      "Mont NIeuwekerk"
    );
    expect(schoolfragmentUitOmschrijving("Online Bijeenkomsten MijnLeerlijn PWA Harderwijk")).toBe(
      "PWA Harderwijk"
    );
    expect(schoolfragmentUitOmschrijving("Reiskosten vrijgesteld van btw Schatkist HHwaard")).toBe(
      "Schatkist HHwaard"
    );
    expect(schoolfragmentUitOmschrijving("Fysieke bijeenkomsten MijnLeerlijn - Regenboog Meidoorn")).toBe(
      "Regenboog Meidoorn"
    );
  });

  it("koppelt de voorbeeldscholen, ook als de spelling afwijkt", () => {
    const idVan = (fragment: string) =>
      CONTEXT.scholen.find((school) => school.id === stelSchoolVoor(fragment, CONTEXT.scholen))?.naam;
    expect(idVan("De vrijeschool Oosterwold 1,5 uur")).toBe("Vrije school Oosterwold");
    expect(idVan("Montessori Bilthoven")).toBe("Montessori Bilthoven");
    expect(idVan("Mont NIeuwekerk")).toBe("Montessori Nieuwerkerk");
    expect(idVan("Mont nieuwekerk")).toBe("Montessori Nieuwerkerk");
    expect(idVan("PWA Harderwijk")).toBe("CBS Willem Alexander");
    expect(idVan("Schatkist HHwaard")).toBe("De schatkist");
    expect(idVan("Regenboog Meidoorn")).toBe("De Regenboog Meidoornlaan (2)");
    expect(idVan("Montessori Gorinchem")).toBe("Montessori Gorinchem");
  });

  it("kiest niet zelf als alleen 'Montessori' overblijft", () => {
    expect(stelSchoolVoor("Montessori", CONTEXT.scholen)).toBeNull();
  });
});

describe("koppelvoorstel voor de voorbeeld-export", () => {
  const geparsed = parseAfasExport(new Uint8Array(readFileSync(FIXTURE)));
  if (!geparsed.ok) throw new Error(geparsed.fout);
  const voorstel = bouwAfasKoppeling({
    bestandsnaam: "Nacalculatie uitgebreid.xlsx",
    totaalRegels: geparsed.totaalRegels,
    reiskostenOvergeslagen: geparsed.reiskostenOvergeslagen,
    rijen: geparsed.rijen,
    scholen: CONTEXT.scholen,
    trainingen: CONTEXT.trainingen,
  });

  const verwacht = [
    {
      datum: "2026-11-03",
      soort: "online",
      afas: "De vrijeschool Oosterwold 1,5 uur",
      school: "Vrije school Oosterwold",
      training: "Online moment | 1 uur",
      trainingDatum: "2026-11-03",
      melding: "Ook Bilthoven op deze dag",
    },
    {
      datum: "2026-11-03",
      soort: "fysiek",
      afas: "Montessori Bilthoven",
      school: "Montessori Bilthoven",
      training: "Training dagdeel",
      trainingDatum: "2026-11-03",
      melding: "Ook Oosterwold op deze dag",
    },
    {
      datum: "2026-11-11",
      soort: "fysiek",
      afas: "Mont NIeuwekerk",
      school: "Montessori Nieuwerkerk",
      training: "Training dagdeel",
      trainingDatum: "2026-11-11",
      melding: "Staat al goed",
    },
    {
      datum: "2026-11-11",
      soort: "voorbereiding",
      afas: "Mont nieuwekerk",
      school: "Montessori Nieuwerkerk",
      training: "Voorbereiding",
      trainingDatum: "2026-11-11",
      melding: "Staat al goed",
    },
    {
      datum: "2026-11-16",
      soort: "online",
      afas: "PWA Harderwijk",
      school: "CBS Willem Alexander",
      training: "Online spreekuur",
      trainingDatum: "2026-11-16",
      melding: "Staat al goed",
    },
    {
      datum: "2026-11-18",
      soort: "fysiek",
      afas: "Schatkist HHwaard",
      school: "De schatkist",
      training: "Training",
      trainingDatum: "2026-11-18",
      melding: "Staat al goed",
    },
    {
      datum: "2026-11-18",
      soort: "voorbereiding",
      afas: "Schatkist HHwaard",
      school: "De schatkist",
      training: null,
      melding: "Geen losse voorbereiding",
    },
    {
      datum: "2026-11-23",
      soort: "fysiek",
      afas: "Regenboog Meidoorn",
      school: "De Regenboog Meidoornlaan (2)",
      training: "training “MijnLeerlijn leerdoelen cyclus analyse”",
      trainingDatum: "2026-11-23",
      melding: "Staat al goed",
    },
    {
      datum: "2026-11-23",
      soort: "voorbereiding",
      afas: "Regenboog Meidoorn",
      school: "De Regenboog Meidoornlaan (2)",
      training: null,
      melding: "Geen losse voorbereiding",
    },
    {
      datum: "2026-12-04",
      soort: "fysiek",
      afas: "Montessori Gorinchem",
      school: "Montessori Gorinchem",
      training: "Training",
      trainingDatum: "2026-12-04",
      melding: "Staat al goed",
    },
    {
      datum: "2026-12-04",
      soort: "voorbereiding",
      afas: "Montessori Gorinchem",
      school: "Montessori Gorinchem",
      training: null,
      melding: "Geen losse voorbereiding",
    },
  ] as const;

  it("stelt per regel de school, de training en de melding uit de tekening voor", () => {
    expect(voorstel.rijen).toHaveLength(verwacht.length);
    verwacht.forEach((regel, index) => {
      const rij = voorstel.rijen[index]!;
      const school = voorstel.scholen.find((kandidaat) => kandidaat.id === rij.schoolId);
      const training = voorstel.trainingen.find((kandidaat) => kandidaat.id === rij.trainingId);
      const melding = meldingTekst(bepaalMelding(rij, voorstel.rijen, voorstel.trainingen, voorstel.scholen));
      expect(rij, regel.afas).toMatchObject({
        datum: regel.datum,
        soort: regel.soort,
        schoolInAfas: regel.afas,
      });
      expect(school?.naam, regel.afas).toBe(regel.school);
      if (regel.training === null) expect(rij.trainingId, regel.afas).toBe(AFAS_OVERSLAAN);
      else expect(training, regel.afas).toMatchObject({ naam: regel.training, datum: regel.trainingDatum });
      expect(melding, regel.afas).toBe(regel.melding);
    });
  });

  it("telt de chips uit de tekening", () => {
    const meldingen = voorstel.rijen.map((rij) =>
      bepaalMelding(rij, voorstel.rijen, voorstel.trainingen, voorstel.scholen)
    );
    expect(chipTekst(telMeldingen(meldingen))).toEqual({
      staanAlGoed: "6 staan al goed",
      dezelfdeDag: "2 op dezelfde dag",
      voorbereidingenOverslaan: "3 voorbereidingen overslaan",
    });
  });

  it("kort de leerdoelen-training in het keuzelabel in, en laat 'Training dagdeel' staan", () => {
    expect(toonTrainingNaam("training “MijnLeerlijn leerdoelen cyclus analyse”")).toBe(
      "Leerdoelen cyclus analyse"
    );
    const dagdeel = voorstel.trainingen.find(
      (training) => training.naam === "Training dagdeel" && training.datum === "2026-11-11"
    );
    expect(dagdeel && trainingKeuzeLabel(dagdeel)).toBe("Training dagdeel · Gedaan 11 nov");
  });

  it("waarschuwt bij een training die al een andere datum heeft", () => {
    const rij = voorstel.rijen.find(
      (kandidaat) => kandidaat.datum === "2026-11-18" && kandidaat.soort === "fysiek"
    )!;
    const andere = voorstel.trainingen.find(
      (training) =>
        training.schoolId === rij.schoolId && training.naam === "Training" && training.datum === "2026-08-12"
    );
    expect(andere).toBeTruthy();
    const aangepast = { ...rij, trainingId: andere!.id };
    const rijen = voorstel.rijen.map((kandidaat) =>
      kandidaat.sleutel === rij.sleutel ? aangepast : kandidaat
    );
    expect(meldingTekst(bepaalMelding(aangepast, rijen, voorstel.trainingen, voorstel.scholen))).toBe(
      "Andere datum: 12 aug"
    );
  });
});

describe("maakAfasOpslaanMelding", () => {
  it("zegt dat Monday-schrijven uitstaat zonder van een succes te spreken", () => {
    expect(
      maakAfasOpslaanMelding([{ soort: "resultaat", algeheleStatus: "niet_geactiveerd" }])
    ).toMatchObject({
      melding: "Schrijven naar Monday staat nog niet aan. Er is niets gewijzigd.",
      allesGelukt: false,
      ietsOpgeslagen: false,
    });
  });

  it("bevestigt als elke training volledig is opgeslagen", () => {
    expect(
      maakAfasOpslaanMelding([{ soort: "resultaat", algeheleStatus: "volledig_geslaagd" }]).melding
    ).toBe("De datums zijn opgeslagen.");
  });
});
