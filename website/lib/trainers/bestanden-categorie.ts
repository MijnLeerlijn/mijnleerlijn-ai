// Client-veilige categorieën voor trainerbestanden. Bewust los van
// bestanden.ts: die module importeert de Monday-leescache (server-only,
// next/cache), en de portaal-clientcomponenten hebben alleen deze labels nodig.

export const CATEGORIE_OPTIES = [
  "curriculum",
  "presentatie",
  "trainingsmateriaal",
  "werkdocument",
  "export",
  "schooldocument",
  "overig",
] as const;
export type BestandCategorie = (typeof CATEGORIE_OPTIES)[number];

export const CATEGORIE_LABEL: Record<BestandCategorie, string> = {
  curriculum: "Curriculum",
  presentatie: "Presentatie",
  trainingsmateriaal: "Trainingsmateriaal",
  werkdocument: "Werkdocument",
  export: "Export",
  schooldocument: "Schooldocument",
  overig: "Overig",
};
