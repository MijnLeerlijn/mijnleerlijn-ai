// Zet sslmode=prefer|require|verify-ca in de query van een Postgres-URI
// expliciet op verify-full.
//
// WAAROM: pg-connection-string 2.14.0 (gelockt, via pg) behandelt die drie
// modi buiten uselibpqcompat als alias van verify-full: het `ssl`-object dat
// pg daadwerkelijk gebruikt is in alle vier de gevallen hetzelfde. Voor die
// aliassen logt de parser een SECURITY WARNING (één keer per proces), omdat
// pg 9 ze de zwakkere libpq-semantiek geeft. Expliciet verify-full houdt het
// huidige gedrag en laat de waarschuwing weg.
//
// uselibpqcompat=true is de uitzondering: daar zet sslmode=require
// rejectUnauthorized op false. Die string blijft daarom byte-voor-byte gelijk,
// net als een URI zonder deze aliassen (geen sslmode, disable, no-verify,
// verify-full). Alleen de queryparameter wordt herschreven, niet het
// wachtwoord of het pad. De opgeslagen DATABASE_URI zelf wijzigt niet.

export function normaliseerSslmode(connectionString: string): string {
  // Vers per aanroep: een gedeelde /g-regex onthoudt lastIndex.
  if (/[?&]uselibpqcompat=true(?=&|$)/.test(connectionString)) return connectionString;
  return connectionString.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=&|$)/gi, "$1verify-full");
}
