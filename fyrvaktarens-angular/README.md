# Fyrvaktarens Ö

Spelet är uppdelat i en fristående Angular-applikation med TypeScript och Three.js. Den ursprungliga `fyrvaktarens.html` ligger kvar i arbetsytans rot.

## Starta

```powershell
cd fyrvaktarens-angular
npm install
npm start
```

Öppna `http://localhost:4200/`.

## Struktur

- `src/app/game/game.models.ts`: typer för spelvärlden.
- `src/app/game/game-data.ts`: resurser, terräng, byggnader, forskning, väder och mål.
- `src/app/game/game.service.ts`: speltillstånd, produktion, sparning och spelregler.
- `src/app/scene/island-scene.service.ts`: Three.js-scenen och interaktion med spelplanen.
- `src/app/app.component.ts`: Angular-händelser och vylogik.
- `src/app/views/island-app.html` och `src/app/styles/island-app.css`: separat vy och komponentstil.

Speltillstånd sparas lokalt i webbläsaren. Bygg produktionsversionen med `npm run build`.
