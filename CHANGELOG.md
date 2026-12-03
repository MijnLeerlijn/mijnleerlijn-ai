# Changelog

Beschrijft gebruikers-/beheerder-zichtbare wijzigingen en de belangrijkste onderliggende fixes; geen volledige commit-geschiedenis (zie `git log` en de gemergde PR's op GitHub). Tot en met 31 juli 2026 stond hier één entry; het overzicht hieronder voor augustus t/m oktober 2026 is achteraf samengesteld uit de git-geschiedenis en is een samenvatting, geen volledige lijst.

## 2026-12-03

### Trainersportaal: AFAS-export uploaden

- **Trainersportaal**: op het dashboard staat rechts van de groet de knop "AFAS-export uploaden". Een trainer leest daar zijn eigen AFAS-nacalculatie in (itemcodes TR20506 fysiek, TR20507 online, TR20508 voorbereiding; reiskosten KS10007 worden alleen geteld). Per regel stelt de portal een school en een training voor; niets wordt weggeschreven tot hij op Opslaan drukt. Opslaan gebruikt hetzelfde datum-pad als de datumkiezer (`werkDatumsBij` → dezelfde schrijfactie als `werkTrainingBij`, inclusief status Gepland en het ongeldig maken van de Monday-leescache). Een training die al een andere datum heeft, wordt pas overschreven na een expliciete bevestiging in de popup.

## 2026-12-02

### Trainersportaal: korte Monday-leescache

- **Trainersportaal**: de Monday-reads die een portal-*pagina* renderen (scan van bord 4, trainerbord, Master Data, logboekupdates) komen nu tot maximaal 30 seconden uit een gedeelde cache (`lib/trainers/monday-cache.ts`, Next `unstable_cache`). Gemeten: één scan van bord 4 kostte ~4,7 s Monday-tijd per paginanavigatie. Route handlers, mutaties en autorisatiechecks lezen altijd live; elke geslaagde Monday-mutatie maakt de cache direct ongeldig. Uitzetten kan met `TRAINERS_MONDAY_CACHE_SECONDS=0` (maximaal 300). Gevolg: een wijziging die rechtstreeks in Monday wordt gemaakt is hooguit ~30 s later zichtbaar in de portal.

### Trainersportaal: sneller laden

- **Trainersportaal**: binnen één paginarender deelt de portal de Monday-scan en de logboekupdates, en wordt de sessie één keer opgezocht (zonder cookie start Payload niet). De schooldetail- en verslagpagina doen onafhankelijke opzoekingen parallel, en tijdens het laden verschijnt een skeleton. De laadtijd is niet gemeten; de verwachte winst volgt uit de code. De Neon-regio en het gratis plan (scale-to-zero), en een korte cache tussen requests, zijn bewust niet aangepakt.

### Opruiming: test, `/updates`-fout, databasewaarschuwing en documentatie

- **Test**: de test rond "2de Montessorischool Winterkoninkje" in `lib/sales/aandacht-nodig.test.ts` gebruikte een vaste datum (3 november 2026) en faalde zodra die voorbij was. Hij gebruikt nu een relatieve datum, waardoor `main` niet meer door de klok rood wordt. De app zelf is niet gewijzigd.
- **Fix `/updates`**: de pagina kon crashen met `TypeError: Cannot read properties of null (reading 'slug')` wanneer een update naar een ontbrekend artikel verwees (of het artikel geen categorie had). Zulke updates zonder artikel worden overgeslagen; een artikel zonder categorie houdt een lege `categorySlug` (`mapUpdates` in `services/payload.ts`, met tests). Geldige updates blijven gelijk.
- **Databasewaarschuwing**: `pg-connection-string` 2.14.0 logt een "SECURITY WARNING" wanneer `sslmode` `prefer`, `require` of `verify-ca` is, terwijl die modi nu al hetzelfde `ssl`-object opleveren als `verify-full`. `payload.config.ts` leest `DATABASE_URI` via `normaliseerSslmode` (`config/database.ts`), die alleen die drie querywaarden op `verify-full` zet. `uselibpqcompat=true` blijft staan, omdat `require` daar wél anders is. De opgeslagen waarde van `DATABASE_URI` is niet gewijzigd.
- **Documentatie**: `CLAUDE.md`, `docs/TODO.md` en dit bestand beschrijven nu de huidige code (Next.js 16, Payload 3.86, traineromgeving, Monday-koppeling, schakelaars, Telnyx, crons, conventies en check-commando's).

## 2026-10 (samenvatting)

- **29 oktober**: typecheck, lint en tests weer groen gemaakt (PR #24). Traineraantekeningen worden al bewaard bij het structureren van een verslag, ook als er nog geen conceptrij was (PR #25). Diagnostiek bij een mislukte AI-structurering van een verslag: een `diagnoseId` in de serverlog en in de foutrespons, zonder aantekeningen of prompts te loggen (PR #23). Salesdashboard beta naast het bestaande overzicht, met gecentreerde layout en een "Sync met Monday"-knop (PR #26 en #27).

## 2026-09 (samenvatting)

- **Sales**: doelstellingen en partnerdossier, historische gewonnen-licentiemetrieken, trainings-/upsell-KPI's, doorlooptijd van lead naar klant, en een gesplitste weergave van scholen/licenties en training/upsell. Pipeline-kolom "Planning" vervangen door "Via wie binnen".
- **Beheernavigatie** opnieuw ingedeeld rond taken van gebruikers, met behoud van de menupermissies. Herstel van "Gebruikers & rechten" voor beheerders en van het Beheer-menu; een beperkte (restricted) Sales-login ziet alleen het MijnLeerlijn-logo en het Sales-menu. Lesplan Generator als menu-item onder Content.
- **Traineromgeving**: de scholenlijst van een trainer is de union van de trainerrelatie op de scholenlijst en de Uitvoerder-relatie op trainingen (PR #2, #3 en #4); verslag-writeback naar Monday hersteld; backfill-script voor ontbrekende verslag-updates (standaard dry-run).

## 2026-08 (samenvatting)

- **Traineromgeving**: bestanden en trainer-deelgroepen, admin-trainerdashboard en schooldetailpagina, actuele To do's gesynchroniseerd met Monday, beheer van verslagen, logboek en traineraccounts, wachtwoord wijzigen, handleiding-onderdeel, aanvullende trainingen met logboek-writeback naar Monday, upsell-dashboard en startbegeleiding. Telefonie (Telnyx): stiltetimeout 60 s, maximale opnameduur 20 minuten, meerdere fragmenten per verslag.
- **Kennis**: trainerkennis wordt in stukken (chunks) geëmbed, met hoofdstuknavigatie en bronverwijzing naar het juiste hoofdstuk.
- **Helpdesk**: een gesprek delen via een URL.
- **Beheer**: rechten per hoofdmenu en submenu-item.

## 2026-07-31

### Fix: variantlogo-upload en -weergave

- **Probleem**: het uploaden van een logo voor een variant (of een gewone media-upload, of een screenshot in de Handleidingbouwer) gaf de generieke foutmelding "Something went wrong." en sloeg niet op.
- **Oorzaak**: de gebruikte opslag-plugin (`@payloadcms/storage-vercel-blob`) ondersteunde uitsluitend publiek toegankelijke bestandsopslag, terwijl de Blob-store van dit project bewust privé is. Elke gewone Payload-upload naar de Media-collectie botste daardoor structureel op deze store.
- **Oplossing**: een nieuwe, uniforme private-uploadarchitectuur voor de Media-collectie, gebaseerd op dezelfde al bestaande, beproefde private-opslagmethode die Downloadbeheer's PDF-upload al gebruikte. Media-bestanden zijn voortaan overal bereikbaar via één stabiele URL (`/api/media/{id}`), die achter de schermen een kortlevende, veilige link naar het bestand opvraagt — een privé-opslagadres komt nooit rechtstreeks in de publieke pagina's terecht.
- **Tweede deel**: nadat uploaden weer werkte, verscheen een nieuw geüpload variantlogo nog niet op de publieke pagina. Oorzaak was geen bug, maar een ontbrekende stap: het uploaden van een bestand slaat de variant zelf nog niet op — daarvoor is een aparte "Opslaan" op het varianteditscherm nodig. Bevestigd en opgelost door de koppeling alsnog op te slaan; de volledige weergaveketen (opslag → variantdata → paginaweergave) is end-to-end geverifieerd.
- **Geverifieerd in productie**: MijnMonti toont zijn eigen logo; MijnLeerlijn en varianten zonder eigen logo vallen correct terug op het standaardlogo; bestaande PDF-downloads (Downloadbeheer) bleven ongewijzigd werken; geen enkele privé-opslag-URL is zichtbaar in de publieke HTML.
