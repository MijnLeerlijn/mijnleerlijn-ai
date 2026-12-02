# CLAUDE.md

Context voor (AI-)ontwikkelaars die in deze repository werken. Bijgewerkt op 2 december 2026 naar de toestand van de code op `main`. Waar dit document en de code verschillen, wint de code (en `website/.env.example`).

## Wat dit project is

MijnLeerlijn-platform: één Next.js-app met **Payload CMS** (embedded) en **één Postgres-database** die meerdere omgevingen bedient:

- **Publieke helpdesk/kennisbank** met AI-assistent, contactformulier en meerdere white-label varianten (MijnLeerlijn, MijnMonti, …) vanuit één codebase en één deployment.
- **Beheeromgeving**: Payload `/admin` plus de eigen beheerpagina's onder `(frontend)/(admin)/beheer` (o.a. variantbeheer, media, artikelen, AI-feedback).
- **Traineromgeving** (`trainers.` + het root-domein; in de code als productievoorbeld `trainers.mijnleerlijn.chat`): trainers beheren trainingen, verslagen en logboek.
- **Sales-omgeving** (dashboard, pipeline, doelstellingen, partners) in het beheer, gevoed vanuit Monday.
- **Mijn Werk** (persoonlijke Google Agenda/Gmail-koppeling per gebruiker) en overige beheerfuncties.

Ontwerpdocumenten (vroege visie en datamodel) staan in `docs/`. Die zijn deels historisch: zie [docs/TODO.md](docs/TODO.md) voor wat er nu waar is.

## Technische basis (versies uit `website/package.json`)

- Next.js 16.2.10 (App Router, React 19, Tailwind 4, TypeScript 6, Zod 4). **Dit is niet de Next.js die je kent**: `website/AGENTS.md` verplicht om eerst de relevante gids in `website/node_modules/next/dist/docs/` te lezen. `middleware.ts` heet hier `website/proxy.ts`.
- Payload 3.86 met `@payloadcms/db-postgres` (`payload.config.ts`), `push: false`: schemawijzigingen gaan **alleen via migraties** in `website/payload/migrations/`.
- AI: Vercel AI SDK 7 met `@ai-sdk/openai` (`website/services/ai-client.ts`); standaardmodel en embeddingmodel zijn via env te overschrijven (`AI_MODEL_ID`, `EMBEDDING_MODEL_ID`, `TRANSCRIPTIE_MODEL_ID`). Embeddings staan als JSON in Postgres en worden in JS vergeleken (geen pgvector, zie `lib/embeddings/similarity-search.ts`).
- Opslag: Vercel Blob, **privé** store (`services/storage.ts`, `lib/media/private-blob-adapter.ts`). Media is bereikbaar via `/api/media/{id}`.
- E-mail: Resend (`services/email.ts`); Gmail-helpdeskkoppeling en per-gebruiker Google-koppeling via OAuth.
- Telefonie voor trainers: Telnyx (inbellen om een verslag in te spreken; transcriptie met Whisper).
- Hosting: Vercel. De Vercel-build draait `npm run build:production` (zie Check-commando's). CI gebruikt Node 24.

## Mappenstructuur

Alles van de app staat in `website/`; de repo-root bevat verder `docs/`, `Brand/` (brandbook en logo's), `CHANGELOG.md` en `.github/workflows/`.

- `website/app/` — route groups: `(frontend)` (publieke helpdesk, `/assistant`, oude `/beheer`), `(payload)` (Payload `/admin`, `/api/[...slug]`, GraphQL), `(trainers)` (traineromgeving met eigen root-layout) en `app/api/*` (eigen API-routes).
- `website/lib/` — domeinlogica per gebied: `trainers/`, `sales/`, `assistant/`, `embeddings/`, `knowledge/`, `creator/`, `werk/`, `gmail/`, `google-calendar/`, `google-gmail/`, `curriculum-beheer/`, `variant/`, `admin-nav/`, `auth/`, `security/`, `trainers-diagnose/` (tijdelijk, zie hieronder).
- `website/payload/` — `collections/`, `globals/`, `access/` (rollen en menupermissies), `migrations/`, `blocks/`, import- en seed-scripts.
- `website/services/` — gedeelde infrastructuur (`payload.ts` is de enige plek die Payload's local API voor de publieke content aanroept, `ai-client.ts`, `email.ts`, `storage.ts`, `auth.ts`).
- `website/config/` — `env.ts` (toegang tot omgevingsvariabelen), `database.ts`, `variants.ts`.
- `website/proxy.ts` — hostherkenning en variant-herkenning (zie hieronder).

## Belangrijkste architectuur

- **Variant-herkenning** (`proxy.ts`, `lib/variant/`): eerst custom domain, dan subdomein, dan pad-slug, dan de standaardvariant. Variantcontent staat in `variant-overrides`, nooit in de centrale artikelboom. Eén codebase, één database.
- **Samenvoegen van variantcontent**: paginaweergave en retrieval gebruiken dezelfde functie (`lib/content/merge.ts`, via `mergeArticleForVariant` in `lib/content/get-merged-article.ts`).
- **Traineromgeving**: `proxy.ts` herschrijft een verzoek met exact host `trainers.<NEXT_PUBLIC_ROOT_DOMAIN>` naar `/trainers{pad}` (route group `app/(trainers)/trainers/`). `/api/*` en `/_next/*` blijven ongewijzigd, dus API-routes zijn host-onafhankelijk. Inloggen gaat via de aparte auth-collectie `trainer-accounts`; `lib/trainers/auth.ts` accepteert alleen sessies van die collectie, dus een admin-sessie werkt niet in de portal en andersom. De trainer-API-routes controleren de sessie zelf; trainer, school en training worden server-side bepaald.
- **Monday als bron van waarheid** voor sales- en trainersdata (GraphQL, API-versie vastgepind in `lib/sales/monday-client.ts`). Scholen en trainingen van trainers worden bij het afhandelen van een verzoek uit Monday gelezen. Lokaal in Payload staan alleen verslagen (`training-verslagen`: concept, bevestigd, voltooid), logboek, aanvullende trainingen, startacties, bestanden, telefonieoproepen en AI-logevents. Sales-gegevens worden vanuit Monday gesynct naar de `sales-*`-collecties.
- **Verslagflow**: aantekeningen worden eerst bewaard, daarna volgt de AI-structurering, en pas na bevestiging door de trainer wordt er naar Monday geschreven. Een AI-fout mag aantekeningen nooit kosten; dat patroon moet blijven.
- **Rechten**: Payload-rollen `admin`/`editor` (een editor met `variantScope` is variant-redacteur) plus menupermissies (`payload/access/menu-permissions.ts`, ID's als `groep.item`). Menupermissies kunnen rechten alleen versmallen. Hernoemen of verwijderen van een menu-item maakt opgeslagen permissies onbekend: houd `nav-groups.test.ts` en `menu-permissions.test.ts` groen.
- **AI-assistent**: RAG met verplichte bronvermelding; "geen antwoord" is beter dan een verzonnen antwoord.

## Schakelaars (productiegates)

Schrijven naar Monday en telefonie staan achter omgevingsvariabelen die **letterlijk `"true"`** moeten zijn. Zolang dat niet zo is geeft de code "niet geactiveerd" terug en gaat lokaal opslaan gewoon door.

- `MONDAY_WRITEBACK_ENABLED` — Sales-writeback.
- `TRAINER_MONDAY_WRITEBACK_ENABLED` — trainingdatum/-status bewerken en de afronding na een verslag.
- `TRAINER_MONDAY_VERSLAG_ENABLED` — het schrijven van verslag-updates (lees `lib/trainers/verslag.ts` en `logboek.ts` na voordat je hierop bouwt: het logboek is de tekst die nu naar Monday gaat).
- `TRAINER_MONDAY_LOGBOEK_ENABLED` — logboek-update.
- `TRAINER_MONDAY_KOPPELING_ENABLED` — admin "Koppel een trainer".
- `TRAINER_TELEFONIE_ENABLED` — telefonie-webhook (daarnaast per traineraccount `telefonieActief`).

De waarden staan niet in de repo; deze repository is publiek. Monday-updates zijn niet terug te draaien. Board- en kolom-ID's staan hardcoded in `lib/trainers/monday-links.ts` en `monday-columns.ts` ("nooit wijzigen zonder herbevestiging").

## Crons (`website/vercel.json`)

Vercel-cron (tijden in UTC). De cron-aanroep stuurt `Authorization: Bearer` plus de waarde van `CRON_SECRET`:

- `/api/sales/sync` — dagelijks 05:00. Zonder geldige cron-header kan een beheerder dezelfde sync nog handmatig starten.
- `/api/trainers/telefonie/onderhoud` — elke 15 minuten.

## Omgevingsvariabelen

De lijst met namen en toelichting staat in `website/.env.example`. Commit nooit een `.env` of echte waarden. Verplicht: `DATABASE_URI`, `PAYLOAD_SECRET`. Overig o.a. OpenAI, Monday, Telnyx, Resend, Gmail/Google OAuth, Blob, Curriculum-admin-API en `CRON_SECRET`. `payload.config.ts` leest `DATABASE_URI` via `normaliseerSslmode` (`config/database.ts`): `sslmode=prefer`, `require` en `verify-ca` in de query worden `verify-full`, omdat de geïnstalleerde parser ze al zo behandelt. `uselibpqcompat=true` blijft staan. De opgeslagen waarde wijzigt niet.

## Check-commando's (in `website/`)

- `npm run typecheck` (`tsc --noEmit`)
- `npm run lint` (`eslint`)
- `npm test` (`vitest run`, jsdom; de `real-postgres`-tests worden overgeslagen zonder bereikbare lokale Postgres)
- `npm run format:check`
- `npm run build:production` = `migrate:preflight && payload migrate && payload generate:types && next build`. Dat is wat Vercel draait en **het voert migraties uit op de database uit `DATABASE_URI`**. Draai dit dus nooit lokaal tegen een database die je niet wilt migreren.

CI (`.github/workflows/sales-dashboard-ci.yml`, ondanks de naam voor de hele repo) draait bij een push naar `main` of `feature/sales-dashboard` en bij een pull request naar `main`: Node 24, `npm ci`, typecheck, lint en tests. De workflow bouwt de app niet; een falende `next build` of migratie verschijnt pas in de Vercel-build.

## Werkwijze en valkuilen

- Werk op een branch en open een PR; merge naar `main` leidt tot een productiedeploy. Vercel maakt ook per branch een preview.
- **Migraties**: houd ze additief en backwards-compatible. Elke Vercel-build draait `payload migrate`, dus een preview-build met een nieuwe migratie kan een database raken die ook door andere omgevingen wordt gebruikt. Controleer welke database Preview-builds gebruiken voordat je een migratie in een PR zet.
- **Tijdsafhankelijke tests**: gebruik relatieve datums (`vandaagIso()` en `voegDagenToe()` uit `lib/sales/format-datum.ts`), geen vaste kalenderdatums in de toekomst.
- **Tijdzones**: Vercel draait UTC; trainerslogica gebruikt expliciet `Europe/Amsterdam` (`vandaagIsoAmsterdam`). Cron-schema's zijn UTC.
- Dynamische routesegmenten met `:` komen als `%3A` binnen (zie `genormaliseerTrainingId`).
- OpenAI wordt breed gebruikt (verslagstructurering, helpdesk-assistent, zoeken, trainerkennis, Sales-chat, Mijn Werk, Creator, transcriptie): een leeg tegoed raakt veel functies tegelijk.
- Tijdelijke diagnosecode (`lib/trainers-diagnose/`, `/api/trainers-diagnose/*`, `logFlagDiagnose` in `config/env.ts`) staat nog in de code en is voor verwijdering gepland.

## Conventies

- **Taal**: UI-teksten, content, documentatie en commit-/PR-beschrijvingen zijn Nederlands. Codecommentaar is bij voorkeur kort en legt het _waarom_ uit.
- **Geen aannames over ontbrekende merkbestanden**: waar branding voor een variant ontbreekt, expliciet als placeholder markeren, nooit stilzwijgend verzinnen.
- **Geen juridische tekst verzinnen**: privacyverklaring en voorwaarden volgen apart via sCoolsuite B.V.
- **Documentwijzigingen**: verandert een architectuurbeslissing, werk dan het canonieke document bij (`docs/DATA-MODEL.md` voor het datamodel) en niet alleen de plek waar het opviel. Werk bij een grote wijziging ook `CHANGELOG.md` en `docs/TODO.md` bij.

## Leesvolgorde voor nieuwe sessies

1. Dit bestand en `website/AGENTS.md`.
2. [docs/TODO.md](docs/TODO.md) — status en openstaande punten.
3. `website/.env.example` — configuratie.
4. Voor het datamodel en de variantstrategie: [docs/DATA-MODEL.md](docs/DATA-MODEL.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/MULTI-VARIANT-STRATEGY.md](docs/MULTI-VARIANT-STRATEGY.md). Verdieping: [docs/PROJECT.md](docs/PROJECT.md), [docs/CONTENT-MODEL.md](docs/CONTENT-MODEL.md), [docs/CMS-AND-EDITORIAL-WORKFLOW.md](docs/CMS-AND-EDITORIAL-WORKFLOW.md), [docs/AI-KNOWLEDGE-STRATEGY.md](docs/AI-KNOWLEDGE-STRATEGY.md), [docs/SECURITY-AND-PRIVACY.md](docs/SECURITY-AND-PRIVACY.md), [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md). Deze ontwerpdocumenten zijn geschreven vóór een groot deel van de bouw en kunnen achterlopen op de code.
