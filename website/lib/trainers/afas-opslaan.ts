// Vat de uitkomsten van werkDatumsBij samen tot één zin voor de popup.
// De kolomteksten uit de writeback blijven op de server: die noemen Monday-kolom-id's.

export interface AfasSchrijfUitkomst {
  soort: "niet_gevonden" | "niet_bewerkbaar" | "resultaat";
  algeheleStatus?:
    "volledig_geslaagd" | "deels_geslaagd" | "geweigerd_conflict" | "volledig_mislukt" | "niet_geactiveerd";
}

export function maakAfasOpslaanMelding(uitkomsten: readonly AfasSchrijfUitkomst[]): {
  melding: string;
  allesGelukt: boolean;
  ietsOpgeslagen: boolean;
} {
  const statussen = uitkomsten.map((uitkomst) =>
    uitkomst.soort === "resultaat" ? uitkomst.algeheleStatus : "mislukt"
  );
  if (statussen.length > 0 && statussen.every((status) => status === "niet_geactiveerd")) {
    return {
      melding: "Schrijven naar Monday staat nog niet aan. Er is niets gewijzigd.",
      allesGelukt: false,
      ietsOpgeslagen: false,
    };
  }
  const gelukt = statussen.filter((status) => status === "volledig_geslaagd").length;
  if (gelukt === statussen.length && gelukt > 0) {
    return { melding: "De datums zijn opgeslagen.", allesGelukt: true, ietsOpgeslagen: true };
  }
  if (gelukt > 0) {
    const mislukt = statussen.length - gelukt;
    const geluktTekst = gelukt === 1 ? "1 datum is opgeslagen" : `${gelukt} datums zijn opgeslagen`;
    const misluktTekst =
      mislukt === 1 ? "1 training is niet bijgewerkt" : `${mislukt} trainingen zijn niet bijgewerkt`;
    return { melding: `${geluktTekst}. ${misluktTekst}.`, allesGelukt: false, ietsOpgeslagen: true };
  }
  return { melding: "Opslaan is mislukt. Probeer het opnieuw.", allesGelukt: false, ietsOpgeslagen: false };
}
