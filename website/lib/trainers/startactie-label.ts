// Client-veilige labels voor startacties. Bewust los van startbegeleiding.ts:
// die module importeert de Monday-leescache (server-only, next/cache), en het
// beheer-scherm heeft alleen dit label nodig.

export type StartactieType =
  "intake" | "laatste_gesprek" | "implementatieplan" | "curriculum" | "start_voorbereiden" | "anders";

export const STARTACTIE_LABEL: Record<StartactieType, string> = {
  intake: "Intake",
  laatste_gesprek: "Laatste inhoudelijke gesprek",
  implementatieplan: "Implementatieplan bespreken",
  curriculum: "Curriculum bespreken",
  start_voorbereiden: "Start voorbereiden",
  anders: "Anders",
};
