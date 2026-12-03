"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { AlertTriangle, Ban, Check, FileSpreadsheet, Info, Loader2, X } from "lucide-react";
import {
  AFAS_OVERSLAAN,
  afasSubtitel,
  bepaalMelding,
  chipTekst,
  formatDagMaand,
  formatDatumGroep,
  stelTrainingIdVoor,
  telMeldingen,
  toonTrainingNaam,
  trainingKeuzeLabel,
  type AfasKoppelRij,
  type AfasKoppelVoorstel,
  type AfasMelding,
  type AfasTrainingOptie,
} from "@/lib/trainers/afas-koppeling";

const SOORT_STIJL = {
  fysiek: "bg-amber-100 text-amber-800",
  online: "bg-blue-100 text-blue-700",
  voorbereiding: "bg-purple-100 text-purple-700",
} as const;

const SOORT_LABEL = { fysiek: "Fysiek", online: "Online", voorbereiding: "Voorbereiding" } as const;

export function AfasExportDialoog({
  bestandsnaam,
  laden,
  fout,
  voorstel,
  onSluiten,
  onOpgeslagen,
}: {
  bestandsnaam: string;
  laden: boolean;
  fout: string | null;
  voorstel: AfasKoppelVoorstel | null;
  onSluiten: () => void;
  onOpgeslagen: () => void;
}) {
  const titelId = useId();

  useEffect(() => {
    const vorige = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const opToets = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSluiten();
    };
    window.addEventListener("keydown", opToets);
    return () => {
      document.body.style.overflow = vorige;
      window.removeEventListener("keydown", opToets);
    };
  }, [onSluiten]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-donkerblauw/45 px-3 py-4 sm:px-6 sm:py-8">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titelId}
        className="flex max-h-[calc(100vh-2rem)] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-lg sm:max-h-[calc(100vh-4rem)]"
      >
        <div className="flex items-start justify-between gap-3 border-b border-grijs-100 px-4 py-3 sm:px-5">
          <h2 id={titelId} className="font-display text-h3 font-bold text-donkerblauw">
            Trainingen uit AFAS koppelen
          </h2>
          <button
            type="button"
            onClick={onSluiten}
            aria-label="Sluiten"
            className="rounded-lg p-1 text-grijs-500 transition-colors hover:bg-grijs-100 hover:text-grijs-900"
          >
            <X size={18} />
          </button>
        </div>

        {laden ? (
          <p className="flex items-center gap-2 px-5 py-8 text-body-sm text-grijs-600">
            <Loader2 size={16} className="animate-spin" />
            Bezig met lezen van {bestandsnaam}…
          </p>
        ) : fout ? (
          <p role="alert" className="m-5 rounded-lg bg-red-50 px-3 py-2 text-body-sm text-red-700">
            {fout}
          </p>
        ) : voorstel ? (
          <KoppelTabel voorstel={voorstel} onSluiten={onSluiten} onOpgeslagen={onOpgeslagen} />
        ) : null}
      </div>
    </div>
  );
}

function KoppelTabel({
  voorstel,
  onSluiten,
  onOpgeslagen,
}: {
  voorstel: AfasKoppelVoorstel;
  onSluiten: () => void;
  onOpgeslagen: () => void;
}) {
  const [rijen, setRijen] = useState(voorstel.rijen);
  const [trainingen, setTrainingen] = useState(voorstel.trainingen);
  const [vorigeVoorstel, setVorigeVoorstel] = useState(voorstel);
  if (vorigeVoorstel !== voorstel) {
    setVorigeVoorstel(voorstel);
    setRijen(voorstel.rijen);
    setTrainingen(voorstel.trainingen);
  }

  const [bevestigen, setBevestigen] = useState(false);
  const [bezig, setBezig] = useState(false);
  const [opslaanFout, setOpslaanFout] = useState<string | null>(null);
  const [succes, setSucces] = useState<string | null>(null);
  const [toonOntbrekend, setToonOntbrekend] = useState(false);

  const meldingen = rijen.map((rij) => bepaalMelding(rij, rijen, trainingen, voorstel.scholen));
  const chips = chipTekst(telMeldingen(meldingen));
  const groepen = useMemo(() => groepeerRijen(rijen), [rijen]);
  const trainingenPerSchool = useMemo(() => groepeerTrainingen(trainingen), [trainingen]);

  const overschrijvingen = rijen.flatMap((rij, index) => {
    const melding = meldingen[index];
    if (melding?.soort !== "andere_datum" || !rij.trainingId) return [];
    const training = trainingen.find((kandidaat) => kandidaat.id === rij.trainingId);
    const school = voorstel.scholen.find((kandidaat) => kandidaat.id === rij.schoolId);
    return [{ rij, training, school, oudeDatum: melding.datum }];
  });

  function wijzigSchool(index: number, schoolId: string | null) {
    setBevestigen(false);
    setSucces(null);
    setRijen((huidig) => {
      const bezet = new Set(
        huidig.flatMap((rij, i) => (i !== index && isGekozen(rij.trainingId) ? [rij.trainingId] : []))
      );
      return huidig.map((rij, i) => {
        if (i !== index) return rij;
        return {
          ...rij,
          schoolId,
          trainingId: stelTrainingIdVoor(rij.soort, schoolId, rij.datum, trainingen, bezet),
        };
      });
    });
  }

  function wijzigTraining(index: number, trainingId: string | null) {
    setBevestigen(false);
    setSucces(null);
    setRijen((huidig) => huidig.map((rij, i) => (i === index ? { ...rij, trainingId } : rij)));
  }

  async function opslaan(bevestigOverschrijven: boolean) {
    if (bezig || succes) return;
    if (rijen.some((rij) => !rij.trainingId)) {
      setToonOntbrekend(true);
      setOpslaanFout("Kies voor elke regel een training of kies Overslaan.");
      return;
    }
    if (meldingen.some((melding) => melding?.soort === "dubbel")) {
      setOpslaanFout("Een training mag maar één keer gekoppeld worden.");
      return;
    }
    const koppelingen = rijen
      .filter((rij) => isGekozen(rij.trainingId))
      .map((rij) => ({ trainingId: rij.trainingId as string, datum: rij.datum }));
    if (koppelingen.length === 0) {
      setOpslaanFout("Er is niets om op te slaan.");
      return;
    }
    if (overschrijvingen.length > 0 && !bevestigOverschrijven) {
      setBevestigen(true);
      setOpslaanFout(null);
      return;
    }

    setBezig(true);
    setOpslaanFout(null);
    try {
      const response = await fetch("/api/trainers/afas-export/opslaan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ koppelingen, bevestigOverschrijven }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        melding?: string;
        ietsOpgeslagen?: boolean;
        overschrijvingen?: { trainingId: string; huidigeDatum: string }[];
      };
      if (response.status === 409 && Array.isArray(data.overschrijvingen)) {
        const vers = new Map(data.overschrijvingen.map((regel) => [regel.trainingId, regel.huidigeDatum]));
        setTrainingen((huidig) =>
          huidig.map((training) =>
            vers.has(training.id) ? { ...training, datum: vers.get(training.id)! } : training
          )
        );
        setBevestigen(true);
        setOpslaanFout("De datum is intussen gewijzigd. Controleer de melding en bevestig opnieuw.");
        return;
      }
      if (!response.ok) {
        setOpslaanFout(data.error ?? "Opslaan is mislukt. Probeer het opnieuw.");
        return;
      }
      setSucces(data.melding ?? "De datums zijn opgeslagen.");
      setBevestigen(false);
      if (data.ietsOpgeslagen) onOpgeslagen();
    } catch {
      setOpslaanFout("Opslaan is mislukt — controleer je verbinding en probeer het opnieuw.");
    } finally {
      setBezig(false);
    }
  }

  return (
    <>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="px-4 py-3 sm:px-5">
          <p className="flex min-w-0 items-center gap-1.5 text-label text-grijs-600">
            <FileSpreadsheet size={14} className="shrink-0" />
            <span className="truncate">
              {afasSubtitel(voorstel.bestandsnaam, voorstel.totaalRegels, voorstel.reiskostenOvergeslagen)}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {chips.staanAlGoed && (
              <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-label font-medium text-green-700">
                <Check size={12} />
                {chips.staanAlGoed}
              </span>
            )}
            {chips.dezelfdeDag && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-label font-medium text-amber-700">
                <AlertTriangle size={12} />
                {chips.dezelfdeDag}
              </span>
            )}
            {chips.voorbereidingenOverslaan && (
              <span className="inline-flex items-center gap-1 rounded-full bg-grijs-100 px-2 py-0.5 text-label font-medium text-grijs-600">
                <Ban size={12} />
                {chips.voorbereidingenOverslaan}
              </span>
            )}
          </div>
        </div>

        {succes && (
          <p
            role="status"
            className="mx-4 mb-3 rounded-lg bg-green-50 px-3 py-2 text-body-sm text-green-800 sm:mx-5"
          >
            {succes}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left">
            <caption className="sr-only">Trainingen uit de AFAS-export</caption>
            <thead>
              <tr className="border-y border-grijs-100 text-label font-medium text-grijs-500">
                <th scope="col" className="px-4 py-2 font-medium sm:px-5">
                  Datum
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Soort
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  School in AFAS
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  School bij ons
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Training bij ons
                </th>
                <th scope="col" className="px-4 py-2 font-medium sm:px-5">
                  Melding
                </th>
              </tr>
            </thead>
            <tbody>
              {groepen.map((groep) => (
                <Groep
                  key={groep.datum}
                  groep={groep}
                  meldingen={meldingen}
                  scholen={voorstel.scholen}
                  trainingenPerSchool={trainingenPerSchool}
                  toonOntbrekend={toonOntbrekend}
                  vergrendeld={bezig || succes !== null}
                  onSchool={wijzigSchool}
                  onTraining={wijzigTraining}
                />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="border-t border-grijs-100 px-4 py-3 sm:px-5">
        {bevestigen && overschrijvingen.length > 0 && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-body-sm text-amber-900">
            <p className="font-medium">
              Deze trainingen hebben al een andere datum. Opslaan vervangt die datum door de datum uit AFAS.
            </p>
            <ul className="mt-1 list-disc pl-5">
              {overschrijvingen.map(({ rij, training, school, oudeDatum }) => (
                <li key={rij.sleutel}>
                  {school?.naam ?? "School"} · {training ? toonTrainingNaam(training.naam) : "Training"}:{" "}
                  {formatDagMaand(oudeDatum)} wordt {formatDagMaand(rij.datum)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {opslaanFout && (
          <p role="alert" className="mb-2 text-body-sm text-red-700">
            {opslaanFout}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex min-w-[12rem] flex-1 items-start gap-1.5 text-label text-grijs-500">
            <Info size={14} className="mt-0.5 shrink-0" />
            Er wordt niets opgeslagen tot je op “Opslaan” drukt. In de keuzelijsten kun je een andere school
            of training kiezen.
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {succes ? (
              <button
                type="button"
                onClick={onSluiten}
                className="rounded-lg bg-teal-600 px-4 py-2 text-body-sm font-semibold text-white transition-colors hover:bg-teal-700"
              >
                Sluiten
              </button>
            ) : bevestigen ? (
              <>
                <button
                  type="button"
                  disabled={bezig}
                  onClick={() => setBevestigen(false)}
                  className="rounded-lg border border-grijs-300 bg-white px-4 py-2 text-body-sm font-medium text-grijs-700 transition-colors hover:bg-grijs-50 disabled:opacity-50"
                >
                  Terug
                </button>
                <button
                  type="button"
                  disabled={bezig}
                  onClick={() => void opslaan(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-body-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-50"
                >
                  {bezig && <Loader2 size={14} className="animate-spin" />}
                  Toch opslaan
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={bezig}
                  onClick={onSluiten}
                  className="rounded-lg border border-grijs-300 bg-white px-4 py-2 text-body-sm font-medium text-grijs-700 transition-colors hover:bg-grijs-50 disabled:opacity-50"
                >
                  Annuleren
                </button>
                <button
                  type="button"
                  disabled={bezig}
                  onClick={() => void opslaan(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-body-sm font-semibold text-white transition-colors hover:bg-teal-700 disabled:opacity-50"
                >
                  {bezig && <Loader2 size={14} className="animate-spin" />}
                  Opslaan
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function Groep({
  groep,
  meldingen,
  scholen,
  trainingenPerSchool,
  toonOntbrekend,
  vergrendeld,
  onSchool,
  onTraining,
}: {
  groep: { datum: string; rijen: { rij: AfasKoppelRij; index: number }[] };
  meldingen: (AfasMelding | null)[];
  scholen: AfasKoppelVoorstel["scholen"];
  trainingenPerSchool: Map<string, AfasTrainingOptie[]>;
  toonOntbrekend: boolean;
  vergrendeld: boolean;
  onSchool: (index: number, schoolId: string | null) => void;
  onTraining: (index: number, trainingId: string | null) => void;
}) {
  return (
    <>
      <tr className="bg-grijs-50">
        <td colSpan={6} className="px-4 py-1.5 text-body-sm font-medium text-grijs-700 sm:px-5">
          {formatDatumGroep(groep.datum)}
        </td>
      </tr>
      {groep.rijen.map(({ rij, index }) => {
        const opties = rij.schoolId ? (trainingenPerSchool.get(rij.schoolId) ?? []) : [];
        const schoolOntbreekt = toonOntbrekend && !rij.schoolId && rij.trainingId !== AFAS_OVERSLAAN;
        const trainingOntbreekt = toonOntbrekend && !rij.trainingId;
        return (
          <tr key={rij.sleutel} className="border-b border-grijs-100">
            <td className="whitespace-nowrap px-4 py-2 text-body-sm text-grijs-700 sm:px-5">
              {formatDagMaand(rij.datum)}
            </td>
            <td className="px-2 py-2">
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-label font-medium ${SOORT_STIJL[rij.soort]}`}
              >
                {SOORT_LABEL[rij.soort]}
              </span>
            </td>
            <td className="whitespace-nowrap px-2 py-2 text-body-sm text-grijs-800">{rij.schoolInAfas}</td>
            <td className="px-2 py-2">
              <select
                aria-label={`School bij ons voor ${rij.schoolInAfas}`}
                disabled={vergrendeld}
                value={rij.schoolId ?? ""}
                onChange={(event) => onSchool(index, event.target.value || null)}
                className={`w-full min-w-[16rem] rounded-md border bg-white px-2 py-1 text-body-sm text-grijs-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 disabled:opacity-60 ${schoolOntbreekt ? "border-red-400" : "border-grijs-300"}`}
              >
                <option value="">Kies een school</option>
                {scholen.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.naam}
                  </option>
                ))}
              </select>
            </td>
            <td className="px-2 py-2">
              <select
                aria-label={`Training bij ons voor ${rij.schoolInAfas}`}
                disabled={vergrendeld}
                value={rij.trainingId ?? ""}
                onChange={(event) => onTraining(index, event.target.value || null)}
                className={`w-full min-w-[14rem] rounded-md border bg-white px-2 py-1 text-body-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 disabled:opacity-60 ${
                  rij.trainingId === AFAS_OVERSLAAN
                    ? "border-dashed border-grijs-300 text-grijs-600"
                    : trainingOntbreekt
                      ? "border-red-400 text-grijs-900"
                      : "border-grijs-300 text-grijs-900"
                }`}
              >
                <option value="">Kies een training</option>
                <option value={AFAS_OVERSLAAN}>Overslaan</option>
                {opties.map((training) => (
                  <option key={training.id} value={training.id}>
                    {trainingKeuzeLabel(training)}
                  </option>
                ))}
              </select>
            </td>
            <td className="px-4 py-2 sm:px-5">
              <MeldingWeergave melding={meldingen[index] ?? null} />
            </td>
          </tr>
        );
      })}
    </>
  );
}

function MeldingWeergave({ melding }: { melding: AfasMelding | null }) {
  if (!melding) return null;
  if (melding.soort === "staat_al_goed") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-label font-medium text-green-700">
        <Check size={13} /> Staat al goed
      </span>
    );
  }
  if (melding.soort === "ook_andere_school") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-label font-medium text-amber-700">
        <AlertTriangle size={13} /> Ook {opsomming(melding.scholen)} op deze dag
      </span>
    );
  }
  if (melding.soort === "geen_losse_voorbereiding" || melding.soort === "geen_trainingen") {
    const tekst =
      melding.soort === "geen_losse_voorbereiding"
        ? "Geen losse voorbereiding"
        : "Geen trainingen bij deze school";
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-label text-grijs-500">
        <Ban size={13} /> {tekst}
      </span>
    );
  }
  if (melding.soort === "andere_datum") {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap text-label font-medium text-amber-700">
        <AlertTriangle size={13} /> Andere datum: {formatDagMaand(melding.datum)}
      </span>
    );
  }
  return (
    <span className="whitespace-nowrap text-label font-medium text-red-700">Deze training is al gekozen</span>
  );
}

function groepeerRijen(
  rijen: AfasKoppelRij[]
): { datum: string; rijen: { rij: AfasKoppelRij; index: number }[] }[] {
  const groepen: { datum: string; rijen: { rij: AfasKoppelRij; index: number }[] }[] = [];
  rijen.forEach((rij, index) => {
    const laatste = groepen[groepen.length - 1];
    if (!laatste || laatste.datum !== rij.datum) groepen.push({ datum: rij.datum, rijen: [{ rij, index }] });
    else laatste.rijen.push({ rij, index });
  });
  return groepen;
}

function groepeerTrainingen(trainingen: AfasTrainingOptie[]): Map<string, AfasTrainingOptie[]> {
  const map = new Map<string, AfasTrainingOptie[]>();
  for (const training of trainingen) {
    if (!training.bewerkbaar || training.status === "geannuleerd") continue;
    const lijst = map.get(training.schoolId) ?? [];
    lijst.push(training);
    map.set(training.schoolId, lijst);
  }
  for (const lijst of map.values()) {
    lijst.sort(
      (a, b) =>
        (a.datum ?? "9999").localeCompare(b.datum ?? "9999") ||
        a.naam.localeCompare(b.naam, "nl") ||
        a.id.localeCompare(b.id)
    );
  }
  return map;
}

function isGekozen(trainingId: string | null): trainingId is string {
  return trainingId !== null && trainingId !== AFAS_OVERSLAAN && trainingId !== "";
}

function opsomming(namen: readonly string[]): string {
  if (namen.length <= 1) return namen[0] ?? "";
  if (namen.length === 2) return `${namen[0]} en ${namen[1]}`;
  return `${namen.slice(0, -1).join(", ")} en ${namen[namen.length - 1]}`;
}
