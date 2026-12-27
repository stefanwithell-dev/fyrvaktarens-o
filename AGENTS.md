# AGENTS.md — Kodbasarkitektur, Designsystem & ADRs för Fyrvaktarens Ö

Detta dokument ger agenter allt som krävs för att förstå, underhålla och bygga vidare på **Fyrvaktarens Ö** utan att bryta spelmekanik, 3D-rendering, prestanda eller designsystem.

---

## 1. Teknisk Stack & Runtime

- **Ramverk**: Angular `21.x` (Standalone Components, **zoneless** — ingen `zone.js`, `ChangeDetectionStrategy.OnPush`).
- **Språk**: TypeScript (`strict` mode).
- **3D-motor**: Three.js (`three` + `OrbitControls` + `RoomEnvironment`).
- **SSR / Server**: `@angular/ssr` + Express (`src/server.ts`, dev-server på port `3000`).
- **Ikoner & Typsnitt**: `@angular/material/icon` (`MatIconModule`) backad av klassiska Google **Material Icons** (`index.html`), samt `Barlow Semi Condensed` och `Source Sans 3`.
- **Test & Lint**: Vitest (`npx ng test --watch=false`) och Angular ESLint (`npx ng lint`).

---

## 2. Katalogstruktur & Filansvar

```text
src/
├── index.html                        # HTML-skal, svenska meta-taggar, Google Fonts & Material Icons CDN
├── styles.css                        # Global bakgrund, typografi & .mat-icon-regler
└── app/
    ├── app.ts                        # Huvudkomponent: UI-signaler, kamerakontroller, ljudsynt, kort-till-ruta-animation & CPU-loop
    ├── app.config.ts / .server.ts    # Zoneless Angular-konfiguration
    ├── views/
    │   └── island-app.html           # Huvudtemplate (Topbar, Resurslist, 3D-scen + Solfjädershand, Inspektör, Etapper/Forskning/Handel)
    ├── styles/
    │   └── island-app.css            # All komponentspecifik styling inkl. Day/Dusk/Night-teman (MÅSTE hållas < 22 kB)
    ├── game/
    │   ├── game.models.ts            # Alla TypeScript-typer (MatchState, IslandTile, BuildingDefinition, CyclePeriod, etc.)
    │   ├── game-data.ts              # Balansdata & konstanter (BUILDINGS, TECHS, TERRAINS, WEATHERS, CYCLE_SLOTS, GOALS)
    │   ├── game.service.ts           # All spel- & CPU-AI-logik, turhantering, nattberäkning, synergi & localStorage-sparning
    │   └── game.service.spec.ts      # Enhetstester för symmetri, mittzonsupplåsning, dygnscykel, bränsle & AI
    └── scene/
        ├── island-models.ts          # Procedurella 3D-modeller (12 byggnader + terrängrekvisita + animationsreferenser)
        └── island-scene.service.ts   # Three.js WebGL-livscykel, raycasting, ljus/skugg-zoner, effekter & dag/natt-atmosfär
```

---

## 3. Arkitekturbeslut (ADRs)

### ADR-001: Zoneless Angular + Immutabel Signal-publicering (`GameService`)
- **Kontext**: Appen körs utan `zone.js` och med `ChangeDetectionStrategy.OnPush`.
- **Beslut**: `GameService` äger hela speltillståndet i `readonly state = signal<MatchState>(...)`. Alla mutationer görs i service-metoder som avslutar med `this.publish(state)`, vilket gör en djupkopia av `grid`, `players` och `lastEvents` innan `state.set(...)` samt sparar till `localStorage` under nyckeln `SAVE_KEY` (`fyrvaktarens_o_pvp_save_v1`).
- **Konsekvens**: Ändra aldrig `this.state()` direkt utifrån komponenter utan att gå via `GameService` och `publish()`. Vid större schemaändringar i `MatchState` måste `SAVE_KEY` bumpas eller `loadState()` migrera gamla sparfiler.

### ADR-002: Strikt separation mellan spelregler och 3D-rendering
- **Beslut**: `GameService` har **noll beroende** till Three.js eller DOM. `IslandSceneService` har **noll spelregellogik** utan tar emot färdiga callback-predikat från `App` i `sync()` och `updateHighlights()`:
  - `canPlaceAt(row, column)`
  - `matchesZoneAndTerrain(row, column)`
  - `isTileLitFor(owner, row, column)`
  - `isCenterUnlockedFor(owner, row, column)`
- **Konsekvens**: Nya regler (t.ex. fler ljuskällor eller nya blockeringar) läggs enbart i `GameService` och slår automatiskt igenom i både 3D-highlights och UI-inspektör.

### ADR-003: Signature-baserad scen-diffing i `IslandSceneService`
- **Beslut**: `IslandSceneService.sync()` räknar ut `zoneSignature` och `gridSignature` (`owner:type:level:damaged`). Endast rutor/zoner vars signatur ändrats byggs om, och `buildingSignatures` avgör vilka nybyggda/uppgraderade hus som får entré-studs (`entranceAnimations`).
- **Konsekvens**: Undviker dyra WebGL-ombyggnader vid varje klick eller kortval; endast `updateHighlights()` körs vid kort-/rutmarkering.

### ADR-004: Kamera-offset för solfjädershand i spelvyn
- **Beslut**: Spelkorten ligger som `.hand-overlay` (solfjäder med `--fan-tilt`) längs botten av `.scene-shell` för direkt brädspelskänsla, medan kameraknapparna (`camera-switcher`) ligger i `.island-toolbar` ovanför kanvasen.
- **Konsekvens**: Standardkameran (`resetView()` och `initialize()`) siktar något söderut (`targetLook.z = 1.45`, zon-vyer `1.25`) från `(0, 12.1, 14.6)` så att hela 10×10-ön hamnar i övre delen av `.scene-shell` ovanför korten. Ändra inte `.hand-overlay`-höjden utan att verifiera att rad 10 förblir klickbar.

### ADR-005: Procedurella 3D-modeller & ljudfiler
- **Beslut**: Alla byggnader, träd, åkerstrån, hamnbåtar, roterande fyrstrålar och alkemikristaller byggs med Three.js-primitiver i `island-models.ts`. Ljudeffekterna är egna filer i `public/sounds/`, gjorda i ElevenLabs, och spelas av `GameSounds` (`src/app/sound/game-sounds.ts`), där också volymen för varje ljud står. Brädets ljud hämtas vid första trycket och filmscenernas (`scene-*`) först när en scen ska spelas. Startskärmens rad "Ljudeffekter: elevenlabs.io" krävs av ElevenLabs gratisplan. Det äldre läget `App` använder fortfarande `OscillatorNode` i `playTone()`.
- **Konsekvens**: Appen är snabb, självförsörjande och har inga externa bild-/ljud-URL:er som kan gå sönder. Alla nya byggnader ska ha tydligt särskiljbara silhuetter i `island-models.ts` + `nightEmissives` så fönster/facklor tänds på natten.
- **Undantag**: Filmscenernas bilder ligger som egna filer i `public/cutscenes/` (WebP) och laddas först när en scen spelas: nio målade 16:9-bilder, genomskinliga `*-figure.webp` som passar exakt ovanpå dem och sticker ut över ramarna, och tre fristående figurer. Rutornas form, bildernas läge och texterna finns i `src/app/cutscene/scenes.ts` (en sida för liggande och en för stående skärm), kameran i `camera.ts`. Hela sidan ritas på en enda canvas av `page-painter.ts`: med ett DOM-element per ruta skapade webbläsaren runt 40 lager, och då räckte inte grafikminnet på en Android-telefon (rutor och ramar föll bort). Spelet bakom göms medan scenen spelas (`scene-playing`).

### ADR-006: Klassiska Material Icons via CDN
- **Beslut**: `src/index.html` laddar `https://fonts.googleapis.com/icon?family=Material+Icons`.
- **Kritisk regel**: Använd **enbart** ikoner som finns i klassiska `Material Icons` (t.ex. `volume_up`, `volume_off`, `refresh`, `arrow_forward`, `center_focus_strong`, `casino`, `build`, `upgrade`, `replay`, `flare`, `flag`, `domain`, `nights_stay`, `local_fire_department`, `smart_toy`). Använd **inte** rena Material Symbols-namn som `wb_twilight`, `light_mode` eller `dark_mode` — om en glyf saknas renderas rå snake_case-text i UI:t.

---

## 4. Designsystem & UI-konventioner

### Atmosfär & Teman (Dag / Skymning / Natt)
`App` binder klasserna `.theme-dusk` (`cycleStep === 4`) och `.theme-night` (`cycleStep >= 5`) på `:host`. Samtidigt interpolerar `IslandSceneService` mjukt mellan tre `AtmospherePreset`:

| Läge | Bakgrund (`:host`) | Panel / Topbar | 3D-himmel | Vatten |
| :--- | :--- | :--- | :--- | :--- |
| **Dag (`1–3`)** | `#f5f5ef` | `#fbfaf6` / `#faf9f4` | `#a6d1d2` | `#398f9e` |
| **Skymning (`4`)** | `#efe6dc` | `#fbfaf6` / `#faf9f4` | `#cf966b` | `#2c6d7a` |
| **Natt (`5–6`)** | `#0f1b26` | `#142331` / `#152534` | `#142433` | `#173b4f` |

### Vintertema (december, januari och februari)
`isWinter()` i `src/app/season.ts` avgör efter datumet på spelarens enhet när sidan laddas. `?tema=vinter` och `?tema=vanligt` i adressen visar temat eller det vanliga utseendet när som helst på året.
- **3D**: `src/app/scene/winter.ts` har markfärger, himmel, hav, isflak och snöfall. `snowOn(modell)` lägger snö på alla ytor som vetter uppåt, så nya byggnader får snö av sig själva.
- **Gränssnitt**: klassen `winter` på `DuelApp` styr `src/app/styles/winter.css`. Underkomponenter använder `:host-context(.winter)`.
- Temat ändrar bara utseendet, aldrig regler eller storlekar. Filmscenernas målade bilder är desamma året om.

### Färgkodning för ägare & semantik
- **Spelare (`player`)**: Skärgårdssmaragd `#27685b` / `#1f684e` (Natt-ljus: `#79deb1` / `#6fd3a7`).
- **CPU (`cpu`)**: Terrakotta `#b24b29` / `#a64626` (Natt-ljus: `#f09572` / `#f0956f`).
- **Mittzon / Pionjär / Varning**: Bärnsten/guld `#b87b22` / `#e3a82b`.

### Typografi & Visuella Regler
- **Rubriker, siffror & korttitlar**: `'Barlow Semi Condensed', sans-serif` (600–700).
- **Brödtext & metadata**: `'Source Sans 3', sans-serif` (400–700), alltid med `font-variant-numeric: tabular-nums` på resursantal, prognoser och poäng.
- **Anti-clutter-regler**:
  1. Använd punktseparerad (`·`) typografi istället för många små runda pill-badges.
  2. Inga tjocka vänsterramar (`border-left: 3px/4px`) på paneler eller toasts — använd `1px` runtomgående hairline-kanter eller diskret `2px` topplist på paneler.
  3. Ikoner placeras främst på interaktiva kontroller och tydliga statusankare (fyr/bränsle/CPU-banner), aldrig som pynt i varje tabellrad.
  4. **CSS-budget**: `angular.json` sätter `anyComponentStyle` `maximumWarning: 22kB`, `maximumError: 28kB`. Håll `src/app/styles/island-app.css` under `22 kB`.

---

## 5. Angular 21 Kodregler (MÅSTE följas)

- **Förbjudet**: `zone.js`, `FormsModule` / `ngModel`, `@angular/animations`, `ngClass`, `ngStyle`, `@HostBinding`, `@HostListener`, `standalone: true` i dekoratorer (är default i Angular 21), regex-literaler i HTML-templates.
- **Föredraget**:
  - `ChangeDetectionStrategy.OnPush` på alla komponenter
  - `inject()` framför constructor-injection
  - `signal()`, `computed()`, `input()`, `output()`, samt `host: { ... }` i `@Component`
  - `[class.foo]="..."` och `[style.prop]="..."` istället för `ngClass`/`ngStyle`
  - Kontrollflöde med `@if`, `@for (...; track ...)`, `@switch` med strikt tagg-integritet (öppnande och stängande HTML-taggar måste ligga i samma blocknivå).
- **SSR-säkerhet**: All åtkomst till `window`, `document`, `WebGL`, `ResizeObserver`, `AudioContext` och `requestAnimationFrame` ska antingen ske bakom `isPlatformBrowser(this.platformId)` eller i browser-triggade händelser (`ngAfterViewInit` vaktas av `isPlatformBrowser`). `localStorage` ska alltid ligga i `try/catch`.

---

## 6. Checklista: Hur man bygger vidare

### Lägga till en ny byggnad
1. Lägg till nyckeln i `BuildingType` i `src/app/game/game.models.ts`.
2. Definiera stats (`terrains`, `cost`, `produces`, `consumes`, `nightCapable`, `lightRadius`, ev. `requiresTech`) i `BUILDINGS` i `src/app/game/game-data.ts`.
3. Lägg in kortet i `drawCard()` (och ev. synergier i `describePlacementEffect()`, `resolveRoundForPlayer()`, `getProjectedNetTurn()` samt `pickBestCpuMove()`) i `src/app/game/game.service.ts`.
4. Bygg en särskiljbar 3D-modell i `buildBuildingModel()` i `src/app/scene/island-models.ts` (inkludera `nightEmissives` om den lyser på natten).
5. Lägg till symbol i `App.cardSymbol()` i `src/app/app.ts` och kortets accentfärg `[data-card-type='...']` i `src/app/styles/island-app.css`.

### Verifiering före leverans
Kör alltid samtliga tre kontroller innan du avslutar en ändring:
```bash
npx ng build
npx ng lint
npx ng test --watch=false
```
