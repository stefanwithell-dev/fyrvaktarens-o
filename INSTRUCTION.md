# Fyrvaktarens Ö — Spelregler, Spelsystem & Speldynamik

**Fyrvaktarens Ö** är ett turbaserat strategispel (1v1 mot CPU) på en gemensam, spegelsymmetrisk 3D-skärgårdsö med 100 rutor (`10 × 10`). Målet är att bygga upp din ekonomi, expandera in i den omtvistade mittzonen, överleva återkommande nätter genom att skydda dina byggnader med ljus och bränsle, och slutföra **alla 5 etappmål före CPU-motståndaren**.

---

## 1. Spelets mål & Segervillkor

Matchen är ett kapplöpningsspel över fem etapper. Varje avklarad etapp ger omedelbart **+25 Mynt**. Den spelare (du eller CPU) som först klarar Etapp 5 vinner matchen direkt.

| Etapp | Titel | Krav |
| :--- | :--- | :--- |
| **1** | Kustens nybyggare | Samla minst **75 Trä** och **18 Bröd** i lager. |
| **2** | Gränsgenombrott | Uppgradera din fyr till **nivå 2** och bygg en **Pionjärpost** vid mittgränsen. |
| **3** | Malm och hantverk | Samla minst **25 Järnmalm** och **12 Verktyg** i lager. |
| **4** | Mittzon & handel | Ha minst **1 byggnad i mittzonen** och slutför **2 skeppsleveranser**. |
| **5** | Fyrmästarens triumf | Nå **Fyr nivå 4** och bygg ett **Arkivbibliotek** eller **Alkemistorn**. |

*(Notera: Etapper kontrolleras i ordning `1 → 5`, så flera etapper kan klaras av samma runda om kraven uppfylls.)*

---

## 2. Spelplanen: Den delade 10×10-ön

Till skillnad från spel med separata öar delar båda spelarna på **samma 10×10-ö** (rader `1–10`, kolumner `1–10`) för att skapa direkt konkurrens om rika fält i centrum:

- **Västra halvan (`kolumn 1–4`, `player_half`)**: Spelarens byggnadsområde. Spelarens **Fyrvaktartorn** startar på ruta `(5, 2)`.
- **Mittzonen (`kolumn 5–6`, `center_contested`)**: En extra rik zon med fler **Järnådror** och **Bördig jord**. Zonen är **låst från start** för båda spelarna och erövras gradvis under matchen.
- **Östra halvan (`kolumn 7–10`, `cpu_half`)**: CPU-motståndarens byggnadsområde. CPU:s **Fyrvaktartorn** startar spegelvänt på ruta `(6, 9)`.

### Symmetri & Rättvisa
Kartan slumpas vid varje ny match med punktsymmetri runt öns mittpunkt så att båda sidor får identiska terrängförutsättningar:
- Ytterkanter och rundade hörn utgörs av **Kust**.
- Startområdet kring varje fyr har garanterat **Äng**, **Skog**, **Bördig jord**, **Berg** och minst **2 Järnådror** per halva.
- Mittzonen (`kolumn 5–6`) garanterar minst **3 Järnådror** och rika åkerfält att slåss om.

---

## 3. Upplåsning av mittzonen (`Gränsexpedition` & `Pionjärpost`)

Ett centralt designbeslut är att mittzonen inte bara kan tas över gratis från runda 1 — spelarna måste aktivt **forska och etablera gränsposter**:

1. **Forska fram `Gränsexpedition`** (`18 Forskning · 16 Trä`). Vid slutförd forskning läggs automatiskt ett kort för **Pionjärpost** direkt i spelarens hand (utan att ersätta ett befintligt kort).
2. **Bygg `Pionjärpost` vid kanten mot mitten**:
   - Spelaren kan endast bygga Pionjärpost på **kolumn 4** (`PLAYER_BORDER_COL`).
   - CPU kan endast bygga Pionjärpost på **kolumn 7** (`CPU_BORDER_COL`).
3. **Gradvis räckvidd**:
   - **Pionjärpost Nivå 1**: Låser upp upp till **3 rutor** i närmaste mittkolumn (samma rad samt raden över och under — för spelaren i kolumn 5, för CPU i kolumn 6).
   - **Pionjärpost Nivå 2** (uppgradering kostar `20 Trä · 16 Sten · 3 Verktyg`): Låser även upp motsvarande **3 rutor i den bortre mittkolumnen** (kolumn 6 för spelaren, kolumn 5 för CPU).
4. Den som först placerar en byggnad på en upplåst mittruta behåller rutan permanent — motståndaren kan inte bygga över befintliga hus.

---

## 4. Turordning, Handlingspoäng (HP) & Kort

### Runda & Turordning
Varje runda består av:
1. **Spelarens tur (`PLAYER_TURN`)**: Spelaren börjar med **3 Handlingspoäng (HP)** (`MAX_ACTIONS_PER_TURN = 3`).
2. **Avsluta runda**: När spelaren klickar *Avsluta runda* räknas spelarens produktion, förbrukning, nattbränsle och ljusskador ut. Därefter tar CPU:n vid.
3. **CPU:ns tur (`CPU_TURN`)**: CPU:n har också **3 HP** och utför sina drag stegvis (med kamerafokus och kort paus så spelaren ser motståndarens drag), följt av CPU:ns produktions-/nattberäkning.
4. **Dygnsskifte**: Rundräknaren ökar med 1 och spelet går till nästa steg i 6-rundorscykeln. Nytt kort dras automatiskt till handen upp till **5 kort**.

### Vad kostar 1 HP respektive 0 HP?
- **Kostar 1 HP**:
  - Placera ett byggkort från handen på en giltig ruta
  - Uppgradera en befintlig byggnad
  - Forska fram en ny teknologi
  - Skicka en skeppsleverans (endast dagtid)
- **Kostar 0 HP**:
  - **Byt hand**: kostar **5 Mynt** (kan användas max **1 gång per runda**; behåller eventuellt Pionjärpost-kort om handen hade fler än 5 kort)
  - **Reparera skadad byggnad**: kostar **8 Trä**
  - **Riv byggnad** (ej fyren): återvinner **50%** av byggnadens grundkostnad (avrundat nedåt)

### Startlager
Båda spelare startar med: `50 Trä`, `28 Sten`, `6 Järnmalm`, `12 Vete`, `8 Bröd`, `2 Verktyg`, `22 Mynt`, `12 Forskning`, en **Fyr nivå 1** samt 5 slumpade grundkort och 2 aktiva skeppskontrakt.

---

## 5. Dygnscykeln: 4 rundor Dag + 2 rundor Natt

Spelet växlar cykliskt mellan **Dag** och **Natt** i 6-rundorscykler (`CYCLE_LENGTH = 6`) så spelaren alltid måste planera resurser och ljusskydd i förväg:

| Steg | Namn | Period | Spelmekanik |
| :---: | :--- | :--- | :--- |
| **1–3** | Dag 1–3 | `day` | Full utomhusproduktion, vädermultiplikator aktiv, handelsskepp angör. |
| **4** | Skymning | `dusk` | Sista dagrundan inför nattinbrottet! Full produktion, varnar för nattbränsle & ljuszon. |
| **5–6** | Natt 1–2 | `night` | Fyren bränner bränsle; utomhusbyggnader vilar; skyddade nattbyggnader får **+25%** fokusbonus. |

### Nattregler i detalj
1. **Fyrbränsle**: Varje natt runda konsumerar spelarens fyr:
   - `Trä`: `2 + fyrnivå`
   - `Bröd`: `1 + Math.floor(fyrnivå / 2)`
   - *Exempel*: Fyr nivå 2 drar `4 Trä · 2 Bröd` per nattrunda.
   - **Bränslebrist**: Om spelaren saknar bränsle flaggas `nightFuelShortage = true` under resten av natten/cykeln och fyrens ljusradie minskas med **1** (dock minst radie 1).
2. **Ljuszon (`isTileLitFor`)**:
   - En ruta är upplyst om den ligger inom **Chebyshev-avstånd** (kvadratiskt avstånd inkl. diagonaler) `<= ljusradie` från spelarens fyr. Fyr nivå 1–4 ger radie `1–4`; **Fyr nivå 5 täcker hela 10×10-ön**.
   - Dessutom kastar **Pionjärpost** och **Alkemistorn** eget lokalt skyddsljus i en **3×3-ruta** (radie 1) runt sig — oberoende av fyren.
3. **Produktion på natten**:
   - Byggnader med `nightCapable: false` (t.ex. Skogshuggare, Veteåker, Stenbrott, Järngruva, Väderkvarn, Handelshamn) **vilar nattetid** och producerar 0.
   - Byggnader med `nightCapable: true` som står **i ljuszonen** fortsätter arbeta. Förädlings- och forskningsbyggnader (`Bageri`, `Smedja`, `Arkivbibliotek`, `Alkemistorn`) får dessutom **+25% nattfokusbonus**.
   - Byggnader som står **utanför ljuszonen på natten** producerar ingenting (även om de är `nightCapable`).
4. **Mörkerskada**:
   - Varje natt en byggnad står oupplyst ökas `unlitNights`.
   - Efter **2 oupplysta nätter** blir byggnaden **skadad** (`damaged = true`), vilket ger **-50% produktion** tills den repareras för `8 Trä` (eller uppgraderas). Fyren skadas aldrig.
5. **Handel pausad på natten**: Handelsskepp anlöper inte under Natt 1–2 (timers pausas tills gryningen Dag 1).

---

## 6. Produktion, Väder & Synergier

En byggnads produktion per runda beräknas multiplikativt enligt:

`Basproduktion × Nivå × Väder × Stormstraff × Special/Synergi × Nattbonus × Skadestraff`

- **Nivå**: `1 + (nivå - 1) × 0.35` (Nivå 2 = `×1.35`, Nivå 3 = `×1.70`, Nivå 4 = `×2.05`, Nivå 5 = `×2.40`).
- **Väder** (roterar varje ny cykel, klarnar upp vid nattinbrott):
  - **Solsken**: `×1.05`
  - **Köpmansvind**: `×1.15`
  - **Skärgårdsstorm**: `×0.85` (och ytterligare `×0.72` om spelarens fyr är under nivå 2).
- **Förbrukning (Input → Output)**: `Bageri` och `Smedja` måste ha råd med sin skalade förbrukning (`bas × nivåmultiplikator`) för att producera den rundan.
- **Terräng- & grannsynergier**:
  - **Väderkvarn**: Ger **+25%** produktion till ägarens ortogonalt intilliggande (`N/S/Ö/V`) `Veteåker` och `Bageri`.
  - **Järngruva på Järnåder**: **×1.75** produktion.
  - **Stenbrott på Järnåder**: Producerar även extra **+4 Järnmalm** (skalas med multiplikatorer).
  - **Handelshamn**: Ger **+30%** på alla belöningar från skeppsleveranser.

---

## 7. Byggnader & Forskning

### Byggnader (12 st)

| Byggnad | Terräng | Kostnad | Basproduktion / runda | Natt / Ljus |
| :--- | :--- | :--- | :--- | :--- |
| **Fyrvaktartornet** | Startbyggnad | — | `+2 Forskning` | Alltid aktiv, radie = nivå (nv 5 = hela ön) |
| **Pionjärpost** | Gränskolumn (kräver *Gränsexpedition*) | `18 Trä · 12 Sten` | `+1.5 Forskning · +1 Mynt` | Aktiv natt, eget ljus (3×3), låser upp 3/6 mittrutor |
| **Skogshuggare** | Skog, Äng | `14 Trä` | `+8 Trä` | Vilar nattetid |
| **Stenbrott** | Berg, Järnåder | `18 Trä · 4 Sten` | `+7 Sten` (+`4 Järn` på järnåder) | Vilar nattetid |
| **Järngruva** | Järnåder, Berg (kräver *Järnsmide*) | `24 Trä · 16 Sten` | `+7 Järnmalm` (`×1.75` på åder) | Vilar nattetid |
| **Veteåker** | Bördig jord, Äng | `14 Trä` | `+8 Vete` | Vilar nattetid |
| **Väderkvarn** | Äng, Bördig jord, Kust | `22 Trä · 12 Sten` | `+4 Vete · +2 Mynt` | Vilar nattetid; `+25%` till grann-åker/bageri |
| **Bageri** | Äng, Bördig jord, Kust | `20 Trä · 12 Sten` | `-4 Vete → +6 Bröd` | Aktiv natt (`+25%` i ljus) |
| **Smedja** | Berg, Järnåder, Äng (kräver *Järnsmide*) | `26 Trä · 18 Sten` | `-3 Järn · -2 Trä → +4.5 Verktyg` | Aktiv natt (`+25%` i ljus) |
| **Handelshamn** | Kust | `28 Trä · 16 Sten` | `+5 Mynt · +2 Trä` | Vilar nattetid; `+30%` skeppsbelöning |
| **Arkivbibliotek** | Äng, Skog, Bördig jord (kräver *Skärgårdsarkiv*) | `30 Trä · 22 Sten · 12 Mynt` | `+5.5 Forskning` | Aktiv natt (`+25%` i ljus) |
| **Alkemistorn** | Berg, Järnåder, Äng (kräver *Kristalloptik*) | `38 Sten · 16 Järn · 8 Verktyg` | `+8 Forskning · +5 Mynt` | Aktiv natt (`+25%` i ljus), eget ljus (3×3) |

### Forskning (5 teknologier)

| Teknologi | Kostnad | Effekt |
| :--- | :--- | :--- |
| **Gränsexpedition** | `18 Forskning · 16 Trä` | Låser upp **Pionjärpost** och lägger 1 kort direkt i handen. |
| **Järnsmide** | `22 Forskning · 20 Trä` | Låser upp **Järngruva** och **Smedja**. |
| **Skärgårdsarkiv** | `36 Forskning · 24 Trä · 18 Sten` | Låser upp **Arkivbibliotek** och ger `+20%` extra forskning därifrån. |
| **Djupa Malmådror** | `52 Forskning · 30 Sten · 12 Järn` | `+35%` produktion i alla **Stenbrott** och **Järngruvor**. |
| **Kristalloptik** | `75 Forskning · 20 Järn · 10 Verktyg` | Låser upp **Alkemistorn** med eget lokalt skyddsljus. |

---

## 8. CPU-motståndaren & Svårighetsgrader

CPU:n utvärderar varje drag utifrån sitt aktuella etappmål, terrängsynergier, mittzonsvärde och nattberedskap (ljusskydd + fyrnivå inför Skymning/Natt).

- **Skärgårdskapten (`normal`)**: Balanserad utbyggnad och har 20% sannolikhet att ibland välja sitt näst bästa drag för ett mänskligare tempo.
- **Mästerfyrvaktare (`hard`)**: Väljer alltid sitt högst poängsatta drag, värderar mittzonen högre och undviker att bygga oskyddat strax före natten.

---

## 9. Speldesignbeslut & Varför spelet är byggt så här

1. **Delad 10×10-ö istället för två separata öar**: Skapar spänning kring positionering och ett verkligt "race" mot de rika malm- och åkerfälten i mitten.
2. **Gränslåst mittzon via Pionjärpost**: Förhindrar att den som råkar dra bra kort runda 1 omedelbart tar över mitten; spelaren måste aktivt investera i forskning och gränsförsvar först.
3. **4 Dag + 2 Natt-cykel**: Tillräckligt lång dag för att bygga ekonomi och handla med skepp, tillräckligt lång natt för att ljusplanering, bränslebuffert (Trä & Bröd) och nattaktiva byggnader (`Bageri`, `Smedja`, `Arkivbibliotek`) ska avgöra taktiken.
4. **Solfjädershand i spelvyn + flyttad kamera**: Spelkorten ligger tillgängliga som en hand längst ned i 3D-scenen för direkt spelkänsla, samtidigt som kamerans standardvinkel höjer ön i bild så att inga rutor döljs.
