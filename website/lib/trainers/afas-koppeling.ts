import type { TrainingStatus } from "./monday-links";
import { TRAINING_STATUS_LABEL } from "./status-styles";
import type { AfasGelezenRij, AfasItemcode } from "./afas-xlsx";

// Voorstel voor de koppelpopup. `normaliseerSchoolnaamVoorMatch` vergelijkt
// alleen exact (na spaties en hoofdletters) en mist AFAS-schrijfwijzen als
// "Mont NIeuwekerk" of "PWA Harderwijk". Dit voorstel mag de trainer altijd
// overschrijven; het slaat niets op.

export type AfasSoort = "fysiek" | "online" | "voorbereiding";

export const AFAS_OVERSLAAN = "overslaan";

const ITEMCODE_NAAR_SOORT: Record<AfasItemcode, AfasSoort> = {
  TR20506: "fysiek",
  TR20507: "online",
  TR20508: "voorbereiding",
};

const GENERIEKE_TOKENS = new Set([
  "de",
  "het",
  "een",
  "van",
  "en",
  "voor",
  "op",
  "school",
  "cbs",
  "obs",
  "sbo",
  "ikc",
  "vso",
  "pcb",
  "basisschool",
  "kindcentrum",
]);

const LEIDENDE_WOORDEN =
  /^(de|het|cbs|obs|sbo|ikc|vso|pcb|montessori|montessorischool|vrije|school|basisschool|kindcentrum)\s+/i;

export interface AfasSchoolOptie {
  id: string;
  naam: string;
}

export interface AfasTrainingOptie {
  id: string;
  schoolId: string;
  naam: string;
  status: TrainingStatus;
  datum: string | null;
  bewerkbaar: boolean;
}

export interface AfasKoppelRij {
  sleutel: string;
  datum: string;
  soort: AfasSoort;
  schoolInAfas: string;
  schoolId: string | null;
  trainingId: string | null;
}

export interface AfasKoppelVoorstel {
  bestandsnaam: string;
  totaalRegels: number;
  reiskostenOvergeslagen: number;
  scholen: AfasSchoolOptie[];
  trainingen: AfasTrainingOptie[];
  rijen: AfasKoppelRij[];
}

export type AfasMelding =
  | { soort: "staat_al_goed" }
  | { soort: "ook_andere_school"; scholen: string[] }
  | { soort: "geen_losse_voorbereiding" }
  | { soort: "geen_trainingen" }
  | { soort: "andere_datum"; datum: string }
  | { soort: "dubbel" };

export function bouwAfasKoppeling(input: {
  bestandsnaam: string;
  totaalRegels: number;
  reiskostenOvergeslagen: number;
  rijen: AfasGelezenRij[];
  scholen: AfasSchoolOptie[];
  trainingen: AfasTrainingOptie[];
}): AfasKoppelVoorstel {
  const bronnen = input.rijen.map((rij, index) => ({
    index,
    datum: rij.datum,
    soort: ITEMCODE_NAAR_SOORT[rij.itemcode],
    schoolInAfas: schoolfragmentUitOmschrijving(rij.omschrijving),
  }));
  bronnen.sort((a, b) => a.datum.localeCompare(b.datum) || a.index - b.index);

  const rijen: AfasKoppelRij[] = [];
  const bezet = new Set<string>();
  for (const bron of bronnen) {
    const schoolId = stelSchoolVoor(bron.schoolInAfas, input.scholen);
    const trainingId = stelTrainingIdVoor(bron.soort, schoolId, bron.datum, input.trainingen, bezet);
    if (trainingId && trainingId !== AFAS_OVERSLAAN) bezet.add(trainingId);
    rijen.push({
      sleutel: `${bron.datum}-${bron.index}`,
      datum: bron.datum,
      soort: bron.soort,
      schoolInAfas: bron.schoolInAfas,
      schoolId,
      trainingId,
    });
  }

  return {
    bestandsnaam: input.bestandsnaam,
    totaalRegels: input.totaalRegels,
    reiskostenOvergeslagen: input.reiskostenOvergeslagen,
    scholen: [...input.scholen].sort((a, b) => a.naam.localeCompare(b.naam, "nl")),
    trainingen: input.trainingen,
    rijen,
  };
}

/** Het schooldeel van een AFAS-omschrijving, ná het activiteitstype en het pijltje. */
export function schoolfragmentUitOmschrijving(omschrijving: string): string {
  const ruw = omschrijving.trim().replace(/\s+/g, " ");
  const delen = ruw.split(/\s*(?:-->|->|→|—|–|--)\s*|\s+-\s+/);
  let rest = delen.length > 1 ? (delen[delen.length - 1] ?? "").trim() : ruw;
  if (delen.length === 1) {
    rest = rest
      .replace(
        /^(?:fysieke bijeenkomsten|online bijeenkomsten|voorbereiding|reiskosten vrijgesteld van btw|reiskosten)\b/i,
        ""
      )
      .trim();
    rest = rest.replace(/^mijnleerlijn\b/i, "").trim();
  }
  return rest.replace(/\s+/g, " ").trim() || ruw;
}

/**
 * Koppelt een AFAS-schoolnaam aan één school van deze trainer.
 * Alias-regels die de voorbeelden anders niet halen: "mont" → montessori,
 * "vrijeschool" → vrije school, "pwa" → willem alexander (Michel: PWA
 * Harderwijk is CBS Prins Willem Alexander). Een token telt bij een
 * bewerkingsafstand van 1 (Nieuwekerk/Nieuwerkerk) of als voorvoegsel
 * (Meidoorn/Meidoornlaan). Bij een gelijke stand wint niemand: de trainer kiest.
 */
export function stelSchoolVoor(schoolInAfas: string, scholen: readonly AfasSchoolOptie[]): string | null {
  const gezocht = tokensVoorVoorstel(schoolInAfas).filter((token) => !GENERIEKE_TOKENS.has(token));
  if (gezocht.length === 0) return null;

  const scores = scholen.map((school) => ({
    id: school.id,
    score: telTokenMatches(
      gezocht,
      tokensVoorVoorstel(school.naam).filter((token) => !GENERIEKE_TOKENS.has(token))
    ),
  }));
  scores.sort((a, b) => b.score - a.score);
  const beste = scores[0];
  const tweede = scores[1];
  if (!beste || beste.score < 1) return null;
  if (tweede && tweede.score === beste.score) return null;
  return beste.id;
}

export function stelTrainingIdVoor(
  soort: AfasSoort,
  schoolId: string | null,
  datum: string,
  trainingen: readonly AfasTrainingOptie[],
  bezet: ReadonlySet<string>
): string | null {
  if (!schoolId) return null;
  const vanSchool = bewerkbareTrainingen(schoolId, trainingen);
  if (vanSchool.length === 0) return AFAS_OVERSLAAN;
  if (
    soort === "voorbereiding" &&
    !vanSchool.some((training) => soortVanTraining(training.naam) === "voorbereiding")
  )
    return AFAS_OVERSLAAN;

  const kandidaten = vanSchool.filter(
    (training) => soortVanTraining(training.naam) === soort && !bezet.has(training.id)
  );
  if (kandidaten.length === 0) return soort === "voorbereiding" ? AFAS_OVERSLAAN : null;

  kandidaten.sort((a, b) => {
    const verschil = scoreTraining(b, soort, datum) - scoreTraining(a, soort, datum);
    if (verschil !== 0) return verschil;
    return a.naam.localeCompare(b.naam, "nl") || a.id.localeCompare(b.id);
  });
  return kandidaten[0]!.id;
}

export function soortVanTraining(naam: string): AfasSoort {
  const n = naam.toLowerCase();
  if (n.includes("voorbereiding")) return "voorbereiding";
  if (n.includes("online") || n.includes("spreekuur")) return "online";
  return "fysiek";
}

export function overslaanReden(
  soort: AfasSoort,
  schoolId: string | null,
  trainingen: readonly AfasTrainingOptie[]
): "geen_losse_voorbereiding" | "geen_trainingen" | null {
  if (!schoolId) return null;
  const vanSchool = bewerkbareTrainingen(schoolId, trainingen);
  if (vanSchool.length === 0) return "geen_trainingen";
  if (
    soort === "voorbereiding" &&
    !vanSchool.some((training) => soortVanTraining(training.naam) === "voorbereiding")
  ) {
    return "geen_losse_voorbereiding";
  }
  return null;
}

export function bepaalMelding(
  rij: AfasKoppelRij,
  rijen: readonly AfasKoppelRij[],
  trainingen: readonly AfasTrainingOptie[],
  scholen: readonly AfasSchoolOptie[]
): AfasMelding | null {
  if (rij.trainingId && rij.trainingId !== AFAS_OVERSLAAN) {
    const zelfde = rijen.filter((andere) => andere.trainingId === rij.trainingId).length;
    if (zelfde > 1) return { soort: "dubbel" };
  }

  if (rij.trainingId === AFAS_OVERSLAAN) {
    const reden = overslaanReden(rij.soort, rij.schoolId, trainingen);
    return reden ? { soort: reden } : null;
  }
  if (!rij.trainingId) return null;

  const gekozen = trainingen.find((training) => training.id === rij.trainingId);
  if (gekozen?.datum && gekozen.datum !== rij.datum) return { soort: "andere_datum", datum: gekozen.datum };

  const andereScholen = andereScholenOpDezeDag(rij, rijen, trainingen, scholen);
  if (andereScholen.length > 0) return { soort: "ook_andere_school", scholen: andereScholen };
  if (gekozen?.datum === rij.datum) return { soort: "staat_al_goed" };
  return null;
}

export function meldingTekst(melding: AfasMelding | null): string | null {
  if (!melding) return null;
  switch (melding.soort) {
    case "staat_al_goed":
      return "Staat al goed";
    case "ook_andere_school":
      return `Ook ${opsomming(melding.scholen)} op deze dag`;
    case "geen_losse_voorbereiding":
      return "Geen losse voorbereiding";
    case "geen_trainingen":
      return "Geen trainingen bij deze school";
    case "andere_datum":
      return `Andere datum: ${formatDagMaand(melding.datum)}`;
    case "dubbel":
      return "Deze training is al gekozen";
  }
}

export function telMeldingen(meldingen: readonly (AfasMelding | null)[]): {
  staanAlGoed: number;
  dezelfdeDag: number;
  voorbereidingenOverslaan: number;
} {
  return {
    staanAlGoed: meldingen.filter((melding) => melding?.soort === "staat_al_goed").length,
    dezelfdeDag: meldingen.filter((melding) => melding?.soort === "ook_andere_school").length,
    voorbereidingenOverslaan: meldingen.filter((melding) => melding?.soort === "geen_losse_voorbereiding")
      .length,
  };
}

export function chipTekst(telling: ReturnType<typeof telMeldingen>): {
  staanAlGoed: string | null;
  dezelfdeDag: string | null;
  voorbereidingenOverslaan: string | null;
} {
  return {
    staanAlGoed:
      telling.staanAlGoed === 0
        ? null
        : telling.staanAlGoed === 1
          ? "1 staat al goed"
          : `${telling.staanAlGoed} staan al goed`,
    dezelfdeDag: telling.dezelfdeDag === 0 ? null : `${telling.dezelfdeDag} op dezelfde dag`,
    voorbereidingenOverslaan:
      telling.voorbereidingenOverslaan === 0
        ? null
        : telling.voorbereidingenOverslaan === 1
          ? "1 voorbereiding overslaan"
          : `${telling.voorbereidingenOverslaan} voorbereidingen overslaan`,
  };
}

export function afasSubtitel(bestandsnaam: string, totaalRegels: number, reiskosten: number): string {
  const regelWoord = totaalRegels === 1 ? "regel" : "regels";
  const basis = `${bestandsnaam} · ${totaalRegels} ${regelWoord}`;
  if (reiskosten <= 0) return basis;
  return `${basis}, waarvan ${reiskosten} reiskosten niet getoond`;
}

export function formatDatumGroep(iso: string): string {
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(kalenderDatum(iso));
}

export function formatDagMaand(iso: string): string {
  return new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" })
    .format(kalenderDatum(iso))
    .replace(/\./g, "");
}

/** Zonder het verpakkende "training “MijnLeerlijn …""; "Training dagdeel" blijft staan. */
export function toonTrainingNaam(naam: string): string {
  const zonderQuotes = naam.replace(/[“”"]/g, "").replace(/\s+/g, " ").trim();
  const verpakt =
    zonderQuotes.match(/^training\s*\*?\s+mijnleerlijn\s+(.+)$/i) ??
    zonderQuotes.match(/^training\s*\*\s+(.+)$/i);
  if (!verpakt) return naam.trim();
  const kern = verpakt[1]!.trim();
  return kern.charAt(0).toUpperCase() + kern.slice(1);
}

export function trainingKeuzeLabel(training: Pick<AfasTrainingOptie, "naam" | "status" | "datum">): string {
  const basis = toonTrainingNaam(training.naam);
  const status = TRAINING_STATUS_LABEL[training.status];
  if (!training.datum) return `${basis} · ${status}`;
  return `${basis} · ${status} ${formatDagMaand(training.datum)}`;
}

/** Korte schoolnaam in "Ook Bilthoven op deze dag": leidende soortwoorden eraf. */
export function kortSchoolVoorMelding(naam: string): string {
  let rest = naam
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let vorige = "";
  while (rest && rest !== vorige) {
    vorige = rest;
    rest = rest.replace(LEIDENDE_WOORDEN, "").trim();
  }
  const gekozen = rest || naam.trim();
  return gekozen.charAt(0).toUpperCase() + gekozen.slice(1);
}

function bewerkbareTrainingen(
  schoolId: string,
  trainingen: readonly AfasTrainingOptie[]
): AfasTrainingOptie[] {
  return trainingen.filter(
    (training) => training.schoolId === schoolId && training.bewerkbaar && training.status !== "geannuleerd"
  );
}

function scoreTraining(training: AfasTrainingOptie, soort: AfasSoort, datum: string): number {
  const datumScore = training.datum === datum ? 300 : training.datum ? 0 : 100;
  return datumScore + voorkeur(training.naam, soort);
}

function voorkeur(naam: string, soort: AfasSoort): number {
  const n = naam.toLowerCase();
  if (n.includes("nader te bepalen")) return 0;
  if (soort === "voorbereiding") return 3;
  if (soort === "online") {
    if (n.includes("beheerder")) return 1;
    if (n.includes("spreekuur") || n.includes("moment") || n.includes("sessie") || n.includes("online uur"))
      return 3;
    return 2;
  }
  if (/kick-?off|inrichten/.test(n)) return 1;
  if (
    n.trim() === "training" ||
    n.includes("training dagdeel") ||
    (n.includes("bijeenkomst") && n.includes("dagdeel"))
  )
    return 3;
  return 2;
}

function andereScholenOpDezeDag(
  rij: AfasKoppelRij,
  rijen: readonly AfasKoppelRij[],
  trainingen: readonly AfasTrainingOptie[],
  scholen: readonly AfasSchoolOptie[]
): string[] {
  if (!rij.schoolId) return [];
  const namen = new Map<string, string>();
  const onthoud = (schoolId: string | null) => {
    if (!schoolId || schoolId === rij.schoolId || namen.has(schoolId)) return;
    const school = scholen.find((kandidaat) => kandidaat.id === schoolId);
    if (school) namen.set(schoolId, kortSchoolVoorMelding(school.naam));
  };
  for (const training of trainingen) {
    if (training.datum !== rij.datum || training.id === rij.trainingId || training.status === "geannuleerd")
      continue;
    onthoud(training.schoolId);
  }
  for (const andere of rijen) {
    if (andere.sleutel === rij.sleutel || andere.datum !== rij.datum) continue;
    if (!andere.trainingId || andere.trainingId === AFAS_OVERSLAAN) continue;
    onthoud(andere.schoolId);
  }
  return [...namen.values()].sort((a, b) => a.localeCompare(b, "nl"));
}

function tokensVoorVoorstel(naam: string): string[] {
  const genormaliseerd = naam
    .toLowerCase()
    .replace(/vrijeschool/g, "vrije school")
    .replace(/\bmont\b/g, "montessori")
    .replace(/\bpwa\b/g, "willem alexander")
    .replace(/\bhhwaard\b/g, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*uur\b/g, " ")
    .replace(/[()[\].,"“”'’]/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/[^a-z0-9\s]/g, " ");
  return genormaliseerd.split(/\s+/).filter((token) => token.length >= 3);
}

function telTokenMatches(gezocht: readonly string[], schoolTokens: readonly string[]): number {
  let score = 0;
  const gebruikt = new Set<number>();
  for (const token of gezocht) {
    const index = schoolTokens.findIndex(
      (schoolToken, tokenIndex) => !gebruikt.has(tokenIndex) && tokensKomenOvereen(token, schoolToken)
    );
    if (index >= 0) {
      gebruikt.add(index);
      score += 1;
    }
  }
  return score;
}

function tokensKomenOvereen(a: string, b: string): boolean {
  if (a === b) return true;
  const [kort, lang] = a.length <= b.length ? [a, b] : [b, a];
  if (kort.length >= 6 && lang.startsWith(kort)) return true;
  if (kort.length >= 8 && lang.length >= 8 && levenshteinMax1(a, b)) return true;
  return false;
}

function levenshteinMax1(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let verschillen = 0;
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    verschillen += 1;
    if (verschillen > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  if (i < a.length || j < b.length) verschillen += 1;
  return verschillen <= 1;
}

function kalenderDatum(iso: string): Date {
  const [jaar, maand, dag] = iso.split("-").map(Number);
  return new Date(jaar ?? 1970, (maand ?? 1) - 1, dag ?? 1);
}

function opsomming(namen: readonly string[]): string {
  if (namen.length <= 1) return namen[0] ?? "";
  if (namen.length === 2) return `${namen[0]} en ${namen[1]}`;
  return `${namen.slice(0, -1).join(", ")} en ${namen[namen.length - 1]}`;
}
