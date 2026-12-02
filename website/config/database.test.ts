import { createRequire } from "node:module";
import { describe, it, expect } from "vitest";
import { normaliseerSslmode } from "./database";

const require = createRequire(import.meta.url);

type PgConfig = {
  sslmode?: string;
  ssl?: false | { rejectUnauthorized?: boolean };
  [sleutel: string]: unknown;
};

// De productiecode herschrijft de string en roept parse() niet aan: parse()
// van een alias-modus zélf is wat de waarschuwing logt, en bij sslrootcert
// leest de parser een bestand. Deze test vergelijkt wel de geïnstalleerde
// parser, zodat een pg-upgrade die de aliassen niet meer gelijk behandelt
// hier rood wordt.
const parse = require("pg-connection-string") as (connectionString: string) => PgConfig;

const BASIS = "postgresql://gebruiker:wachtwoord@host.example.com/db";

function parseStil(connectionString: string): PgConfig {
  const oorspronkelijk = process.emitWarning;
  process.emitWarning = (() => undefined) as typeof process.emitWarning;
  try {
    return parse(connectionString);
  } finally {
    process.emitWarning = oorspronkelijk;
  }
}

function zonderSslmode(config: PgConfig): Record<string, unknown> {
  const kopie: Record<string, unknown> = { ...config };
  delete kopie.sslmode;
  return kopie;
}

describe("normaliseerSslmode", () => {
  it.each(["require", "prefer", "verify-ca"])(
    "zet sslmode=%s om naar verify-full met dezelfde pg-config, behalve de modusnaam",
    (modus) => {
      const origineel = `${BASIS}?application_name=app&sslmode=${modus}`;
      const expliciet = `${BASIS}?application_name=app&sslmode=verify-full`;

      expect(normaliseerSslmode(origineel)).toBe(expliciet);
      expect(zonderSslmode(parseStil(origineel))).toEqual(zonderSslmode(parseStil(expliciet)));
      expect(parseStil(expliciet).sslmode).toBe("verify-full");
      expect(parseStil(expliciet).ssl).toEqual({});
    }
  );

  it("laat andere parameters en hun volgorde intact", () => {
    expect(normaliseerSslmode(`${BASIS}?channel_binding=require&sslmode=require`)).toBe(
      `${BASIS}?channel_binding=require&sslmode=verify-full`
    );
    expect(normaliseerSslmode(`${BASIS}?sslmode=require&channel_binding=require`)).toBe(
      `${BASIS}?sslmode=verify-full&channel_binding=require`
    );
  });

  it("herschrijft elke alias, ook als sslmode twee keer in de query staat", () => {
    const laatsteAlias = `${BASIS}?sslmode=disable&sslmode=require`;
    const laatsteAliasNa = `${BASIS}?sslmode=disable&sslmode=verify-full`;
    expect(normaliseerSslmode(laatsteAlias)).toBe(laatsteAliasNa);
    expect(zonderSslmode(parseStil(laatsteAlias))).toEqual(zonderSslmode(parseStil(laatsteAliasNa)));

    const laatsteGeenAlias = `${BASIS}?sslmode=require&sslmode=no-verify`;
    const laatsteGeenAliasNa = `${BASIS}?sslmode=verify-full&sslmode=no-verify`;
    expect(normaliseerSslmode(laatsteGeenAlias)).toBe(laatsteGeenAliasNa);
    expect(parseStil(laatsteGeenAliasNa).ssl).toEqual({ rejectUnauthorized: false });
    expect(zonderSslmode(parseStil(laatsteGeenAlias))).toEqual(zonderSslmode(parseStil(laatsteGeenAliasNa)));
  });

  it.each(["verify-full", "disable", "no-verify"])("laat sslmode=%s ongemoeid", (modus) => {
    const uri = `${BASIS}?sslmode=${modus}`;
    expect(normaliseerSslmode(uri)).toBe(uri);
  });

  it("laat een string zonder sslmode ongemoeid", () => {
    expect(normaliseerSslmode(BASIS)).toBe(BASIS);
    expect(normaliseerSslmode(`${BASIS}?connect_timeout=10`)).toBe(`${BASIS}?connect_timeout=10`);
  });

  it("raakt uselibpqcompat=true niet aan, omdat require daar geen verify-full is", () => {
    const uri = `${BASIS}?uselibpqcompat=true&sslmode=require`;
    expect(normaliseerSslmode(uri)).toBe(uri);
    expect(parseStil(uri).ssl).toEqual({ rejectUnauthorized: false });
  });

  it("herschrijft sslmode wel als uselibpqcompat niet exact true is", () => {
    const origineel = `${BASIS}?uselibpqcompat=TRUE&sslmode=require`;
    const verwacht = `${BASIS}?uselibpqcompat=TRUE&sslmode=verify-full`;
    expect(normaliseerSslmode(origineel)).toBe(verwacht);
    expect(zonderSslmode(parseStil(origineel))).toEqual(zonderSslmode(parseStil(verwacht)));
  });

  it("raakt geen sslmode=require aan in het wachtwoord of pad, buiten de query", () => {
    const uri = "postgresql://u:sslmode=require@host/db";
    expect(normaliseerSslmode(uri)).toBe(uri);
  });
});
