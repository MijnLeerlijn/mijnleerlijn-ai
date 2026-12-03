import { strFromU8, unzipSync } from "fflate";

// AFAS levert één eenvoudig werkblad (gedeelde strings + Excel-datumseriën).
// Een eigen lezer op de xlsx-zip houdt die parser klein en testbaar, zonder
// een volledig spreadsheetpakket voor dit ene exportformaat.

const VERPLICHTE_KOLOMMEN = ["datum", "itemcode", "omschrijving"] as const;
const REISKOSTEN_CODE = "KS10007";
const TRAINING_CODES = {
  TR20506: "fysiek",
  TR20507: "online",
  TR20508: "voorbereiding",
} as const;

const DATUM_NUMFMT = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const MIN_DATUM = "2000-01-01";
const MAX_DATUM = "2100-12-31";
const MS_PER_DAG = 86_400_000;

export type AfasItemcode = keyof typeof TRAINING_CODES;

export interface AfasGelezenRij {
  datum: string;
  itemcode: AfasItemcode;
  omschrijving: string;
}

export type AfasParseUitkomst =
  | { ok: true; totaalRegels: number; reiskostenOvergeslagen: number; rijen: AfasGelezenRij[] }
  | { ok: false; fout: string };

const FOUT_GEEN_XLSX =
  "Dit bestand is geen Excel-export (.xlsx). Sla de AFAS-export op als .xlsx en probeer het opnieuw.";
const FOUT_GEEN_EXPORT =
  "Dit lijkt geen AFAS-nacalculatie. De export moet de kolommen Datum, Itemcode en Omschrijving bevatten.";
const FOUT_GEEN_REGELS = "Geen trainingsregels gevonden. Reiskostenregels worden niet gekoppeld.";

export function parseAfasExport(bytes: Uint8Array): AfasParseUitkomst {
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { ok: false, fout: FOUT_GEEN_XLSX };

  let bestanden: Record<string, Uint8Array>;
  try {
    bestanden = unzipSync(bytes);
  } catch {
    return { ok: false, fout: FOUT_GEEN_XLSX };
  }

  const workbookXml = leesTekst(bestanden, "xl/workbook.xml");
  const relsXml = leesTekst(bestanden, "xl/_rels/workbook.xml.rels");
  if (!workbookXml || !relsXml) return { ok: false, fout: FOUT_GEEN_XLSX };

  const date1904 = /date1904="1"/.test(workbookXml);
  const gedeelde = leesTekst(bestanden, "xl/sharedStrings.xml");
  const strings = gedeelde ? leesSharedStrings(gedeelde) : [];
  const datumStijlen = (() => {
    const styles = leesTekst(bestanden, "xl/styles.xml");
    return styles ? leesDatumStijlen(styles) : new Set<number>();
  })();

  const rels = leesRelaties(relsXml);
  const bladen = leesBladen(workbookXml)
    .map((blad) => {
      const doel = rels.get(blad.relId);
      if (!doel) return null;
      const pad = doel.startsWith("/") ? doel.slice(1) : `xl/${doel.replace(/^\.\//, "")}`;
      const xml = leesTekst(bestanden, pad);
      return xml ? { naam: blad.naam, xml } : null;
    })
    .filter((blad): blad is { naam: string; xml: string } => blad !== null);

  const voorkeur = bladen.find((blad) => /nacalculatie/i.test(blad.naam));
  const volgorde = voorkeur ? [voorkeur, ...bladen.filter((blad) => blad !== voorkeur)] : bladen;

  for (const blad of volgorde) {
    const uitkomst = leesNacalculatie(blad.xml, strings, datumStijlen, date1904);
    if (uitkomst) return uitkomst;
  }
  return { ok: false, fout: FOUT_GEEN_EXPORT };
}

function leesNacalculatie(
  xml: string,
  strings: string[],
  datumStijlen: Set<number>,
  date1904: boolean
): AfasParseUitkomst | null {
  const rijen = leesRijen(xml, strings, datumStijlen);
  let kop: { rij: number; kolommen: Map<string, number> } | null = null;
  for (const rij of rijen) {
    const kolommen = new Map<string, number>();
    for (const [index, cel] of rij.cellen) {
      const naam = (cel.tekst ?? "").trim().toLowerCase();
      if (naam && !kolommen.has(naam)) kolommen.set(naam, index);
    }
    if (VERPLICHTE_KOLOMMEN.every((naam) => kolommen.has(naam))) {
      kop = { rij: rij.nummer, kolommen };
      break;
    }
  }
  if (!kop) return null;

  const datumKolom = kop.kolommen.get("datum")!;
  const codeKolom = kop.kolommen.get("itemcode")!;
  const omschrijvingKolom = kop.kolommen.get("omschrijving")!;

  const gelezen: AfasGelezenRij[] = [];
  let reiskostenOvergeslagen = 0;
  let totaalRegels = 0;

  for (const rij of rijen) {
    if (rij.nummer <= kop.rij) continue;
    const code = tekstVan(rij.cellen.get(codeKolom)).trim().toUpperCase();
    const omschrijving = tekstVan(rij.cellen.get(omschrijvingKolom)).trim();
    const datumCel = rij.cellen.get(datumKolom);
    if (!code && !omschrijving && !datumCel) continue;
    if (!code) continue;

    totaalRegels += 1;
    if (code === REISKOSTEN_CODE) {
      reiskostenOvergeslagen += 1;
      continue;
    }
    if (!(code in TRAINING_CODES)) {
      return {
        ok: false,
        fout: `Onbekende itemcode ${code}. Alleen TR20506 (fysiek), TR20507 (online), TR20508 (voorbereiding) en KS10007 (reiskosten) worden herkend.`,
      };
    }
    const datum = celNaarDatum(datumCel, date1904);
    if (!datum) return { ok: false, fout: `De datum in rij ${rij.nummer} is niet leesbaar.` };
    gelezen.push({ datum, itemcode: code as AfasItemcode, omschrijving });
  }

  if (gelezen.length === 0) return { ok: false, fout: FOUT_GEEN_REGELS };
  return { ok: true, totaalRegels, reiskostenOvergeslagen, rijen: gelezen };
}

interface Cel {
  tekst: string | null;
  getal: number | null;
  datumStijl: boolean;
}

function leesRijen(
  xml: string,
  strings: string[],
  datumStijlen: Set<number>
): { nummer: number; cellen: Map<number, Cel> }[] {
  const rijen: { nummer: number; cellen: Map<number, Cel> }[] = [];
  for (const rijMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const nummer = Number(attributen(rijMatch[1] ?? "").r ?? "0");
    const cellen = new Map<number, Cel>();
    for (const celMatch of (rijMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = attributen(celMatch[1] ?? "");
      const ref = attrs.r ?? "";
      const kolom = kolomIndex(ref);
      if (kolom < 0) continue;
      const binnen = celMatch[2] ?? "";
      const type = attrs.t ?? "";
      const stijl = Number(attrs.s ?? "0");
      let tekst: string | null = null;
      let getal: number | null = null;
      if (type === "s") {
        const index = Number(waardeVan(binnen));
        tekst = strings[index] ?? "";
      } else if (type === "inlineStr") {
        tekst = [...binnen.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
          .map((deel) => decodeXml(deel[1] ?? ""))
          .join("");
      } else if (type === "str") {
        tekst = decodeXml(waardeVan(binnen));
      } else {
        const ruw = waardeVan(binnen);
        if (ruw !== "") {
          const getalWaarde = Number(ruw);
          getal = Number.isFinite(getalWaarde) ? getalWaarde : null;
        }
      }
      cellen.set(kolom, { tekst, getal, datumStijl: datumStijlen.has(stijl) });
    }
    if (nummer > 0) rijen.push({ nummer, cellen });
  }
  return rijen;
}

function tekstVan(cel: Cel | undefined): string {
  if (!cel) return "";
  if (cel.tekst !== null) return cel.tekst;
  if (cel.getal !== null) return String(cel.getal);
  return "";
}

function celNaarDatum(cel: Cel | undefined, date1904: boolean): string | null {
  if (!cel) return null;
  if (cel.tekst) {
    const geparsed = parseDatumTekst(cel.tekst);
    if (geparsed) return geparsed;
  }
  // Zonder datumstijl nog steeds een Excel-serieel accepteren: AFAS zet de
  // trainingsdag in de kolom Datum, en een jaartal of aantal valt buiten dit bereik.
  if (cel.getal !== null && (cel.datumStijl || cel.getal >= 20_000))
    return excelSerieelNaarIso(cel.getal, date1904);
  return null;
}

function parseDatumTekst(tekst: string): string | null {
  const schoon = tekst.trim();
  const iso = schoon.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return binnenBereik(`${iso[1]}-${iso[2]}-${iso[3]}`);
  const nl = schoon.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (!nl) return null;
  return binnenBereik(`${nl[3]}-${nl[2]!.padStart(2, "0")}-${nl[1]!.padStart(2, "0")}`);
}

function excelSerieelNaarIso(serieel: number, date1904: boolean): string | null {
  if (!Number.isFinite(serieel)) return null;
  const heel = Math.floor(serieel + 1e-8);
  // 1900-systeem: seriël 1 = 1900-01-01, met de ingebouwde schrikkeldagfout.
  // Epoch 1899-12-30 maakt seriën ná februari 1900 kloppend (geverifieerd op 46360 = 2026-12-04).
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return binnenBereik(new Date(epoch + heel * MS_PER_DAG).toISOString().slice(0, 10));
}

function binnenBereik(iso: string): string | null {
  return iso >= MIN_DATUM && iso <= MAX_DATUM ? iso : null;
}

function leesSharedStrings(xml: string): string[] {
  const uit: string[] = [];
  for (const si of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const delen = [...(si[1] ?? "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((deel) =>
      decodeXml(deel[1] ?? "")
    );
    uit.push(delen.join(""));
  }
  return uit;
}

function leesDatumStijlen(xml: string): Set<number> {
  const custom = new Map<number, boolean>();
  for (const fmt of xml.matchAll(/<numFmt\b([^>]*)\/>/g)) {
    const attrs = attributen(fmt[1] ?? "");
    const id = Number(attrs.numFmtId ?? "");
    if (!Number.isFinite(id) || !attrs.formatCode) continue;
    custom.set(id, isDatumFormat(attrs.formatCode));
  }
  const blok = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
  const stijlen = new Set<number>();
  let index = 0;
  for (const xf of (blok?.[1] ?? "").matchAll(/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g)) {
    const numFmtId = Number(attributen(xf[1] ?? "").numFmtId ?? "0");
    if (DATUM_NUMFMT.has(numFmtId) || custom.get(numFmtId) === true) stijlen.add(index);
    index += 1;
  }
  return stijlen;
}

function isDatumFormat(code: string): boolean {
  const zonderQuotes = code.replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"/g, "");
  return /[yd]/i.test(zonderQuotes) || /m{3,}/i.test(zonderQuotes);
}

function leesBladen(xml: string): { naam: string; relId: string }[] {
  const uit: { naam: string; relId: string }[] = [];
  for (const blad of xml.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const attrs = attributen(blad[1] ?? "");
    const relId = attrs["r:id"];
    if (attrs.name && relId) uit.push({ naam: attrs.name, relId });
  }
  return uit;
}

function leesRelaties(xml: string): Map<string, string> {
  const uit = new Map<string, string>();
  for (const rel of xml.matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const attrs = attributen(rel[1] ?? "");
    if (attrs.Id && attrs.Target) uit.set(attrs.Id, attrs.Target);
  }
  return uit;
}

function leesTekst(bestanden: Record<string, Uint8Array>, naam: string): string | null {
  const gezocht = naam.replace(/^\/+/, "");
  for (const [pad, inhoud] of Object.entries(bestanden)) {
    const norm = pad.replace(/\\/g, "/").replace(/^\/+/, "");
    if (norm === gezocht) return strFromU8(inhoud);
  }
  return null;
}

function attributen(tag: string): Record<string, string> {
  const uit: Record<string, string> = {};
  for (const match of tag.matchAll(/([A-Za-z0-9:]+)="([^"]*)"/g)) {
    uit[match[1]!] = decodeXml(match[2] ?? "");
  }
  return uit;
}

function waardeVan(binnen: string): string {
  const match = binnen.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
  return match ? decodeXml(match[1] ?? "") : "";
}

function kolomIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "";
  if (!letters) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function decodeXml(tekst: string): string {
  return tekst
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
