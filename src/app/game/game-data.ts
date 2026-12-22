import { BuildingDefinition, GameGoal, ResourceKey, TechKey, TerrainKey, WeatherDefinition } from './game.models';

export const GRID_SIZE = 10;
export const CENTER_INDEX = 4.5;
export const DAY_DURATION_SECONDS = 3600;
export const SAVE_KEY = 'fyrvaktarens_o_save_v3';

export const RESOURCES: Record<ResourceKey, { name: string; color: string }> = {
  wood: { name: 'Trä', color: '#397b4a' },
  stone: { name: 'Sten', color: '#697582' },
  iron: { name: 'Järnmalm', color: '#b66b3c' },
  grain: { name: 'Vete', color: '#c69935' },
  bread: { name: 'Bröd', color: '#a65b39' },
  tools: { name: 'Verktyg', color: '#367a91' },
  coins: { name: 'Mynt', color: '#c58a27' },
  science: { name: 'Forskning', color: '#328b82' },
  planks: { name: 'Plankor', color: '#b9783f' },
  glass: { name: 'Glas', color: '#4fa9c9' },
  steel: { name: 'Stål', color: '#5b6f92' },
  chemicals: { name: 'Kemikalier', color: '#8a55b5' },
};

export const TERRAINS: Record<TerrainKey, { name: string; color: number; height: number }> = {
  coast: { name: 'Kust', color: 0xe0cf98, height: 0.14 },
  meadow: { name: 'Äng', color: 0x5bb974, height: 0.22 },
  forest: { name: 'Skog', color: 0x237a4b, height: 0.24 },
  mountain: { name: 'Berg', color: 0x788696, height: 0.36 },
  iron_vein: { name: 'Järnåder', color: 0x9a7954, height: 0.38 },
  fertile: { name: 'Bördig jord', color: 0xd4a753, height: 0.21 },
  canal: { name: 'Kanal', color: 0x2a7f91, height: 0.06 },
};

export const BUILDINGS: Record<string, BuildingDefinition> = {
  lighthouse: { name: 'Fyrvaktartornet', description: 'Skyddar skärgården och stärker handeln under storm.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 5, cost: {}, produces: { science: 0.45 } },
  woodcutter: { name: 'Skogshuggare', description: 'Hämtar timmer från skog och äng.', terrains: ['forest', 'meadow'], cost: { wood: 14 }, produces: { wood: 2.3 } },
  quarry: { name: 'Stenbrott', description: 'Bryter sten och järnmalm från järnådror.', terrains: ['mountain', 'iron_vein'], cost: { wood: 18, stone: 4 }, produces: { stone: 2.1 }, veinBonus: { iron: 1.2 } },
  iron_mine: { name: 'Järngruva', description: 'Utvinning av järnmalm.', terrains: ['iron_vein', 'mountain'], requiresTech: 'iron_smelting', cost: { wood: 28, stone: 18 }, produces: { iron: 2 }, veinMultiplier: 1.75 },
  wheat_farm: { name: 'Veteåker', description: 'Odlar vete på bördig jord och äng.', terrains: ['fertile', 'meadow'], cost: { wood: 14 }, produces: { grain: 2.4 } },
  windmill: { name: 'Väderkvarn', description: 'Förstärker intilliggande åkrar och bagerier.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 24, stone: 14 }, produces: { grain: 1.1, coins: 0.5 } },
  bakery: { name: 'Bageri', description: 'Bakar vete till bröd.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 22, stone: 14 }, consumes: { grain: 1.6 }, produces: { bread: 1.9 } },
  smithy: { name: 'Smedja', description: 'Smider järnmalm och trä till verktyg.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'iron_smelting', cost: { wood: 28, stone: 22 }, consumes: { iron: 1.3, wood: 0.7 }, produces: { tools: 1.45 } },
  harbor: { name: 'Handelshamn', description: 'Ger mynt och förbättrar skeppshandeln.', terrains: ['coast'], cost: { wood: 32, stone: 18 }, produces: { coins: 1.4, wood: 0.6 } },
  library: { name: 'Arkivbibliotek', description: 'Genererar forskning.', terrains: ['meadow', 'forest', 'fertile'], requiresTech: 'archiving', cost: { wood: 35, stone: 25, coins: 15 }, produces: { science: 1.6 } },
  alchemy_tower: { name: 'Alkemistorn', description: 'Ger forskning och mynt.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'crystal_optics', cost: { stone: 45, iron: 20, tools: 12 }, produces: { science: 2.4, coins: 1.6 } },
};

export const TECHS: Record<TechKey, { name: string; description: string; cost: Partial<Record<ResourceKey, number>> }> = {
  beacon_masonry: { name: 'Fyrmurning', description: 'Låser upp Fyrtorn nivå 2.', cost: { science: 14, wood: 12 } },
  iron_smelting: { name: 'Järnsmide', description: 'Låser upp Järngruva, Smedja och Fyrtorn nivå 3.', cost: { science: 25, wood: 25 } },
  border_expedition: { name: 'Brobygge', description: 'Låser upp Kanalbro (kräver Smedja).', cost: { science: 24, wood: 18, coins: 8 } },
  coastal_navigation: { name: 'Kustnavigation', description: 'Ger +20% belöning från handelsskepp.', cost: { science: 26, wood: 14, coins: 10 } },
  archiving: { name: 'Skärgårdsarkiv', description: 'Låser upp Arkivbibliotek och Fyrtorn nivå 4.', cost: { science: 45, wood: 30, stone: 20 } },
  deep_veins: { name: 'Djupa Malmådror', description: 'Ökar produktionen i stenbrott och järngruvor.', cost: { science: 65, stone: 35, iron: 15 } },
  oil_lamps: { name: 'Spegellins & Oljelampa', description: 'Ökar fyrens ljusradie och låser upp Fyrtorn nivå 5.', cost: { science: 55, iron: 14, tools: 6 } },
  crystal_optics: { name: 'Kristalloptik', description: 'Låser upp Alkemistornet.', cost: { science: 95, iron: 25, tools: 12 } },
  grand_beacon: { name: 'Mästerfyr', description: 'Låser upp den sista uppgraderingen till Fyrtorn nivå 6.', cost: { science: 80, iron: 18, tools: 10 } },
};

export const WEATHERS: WeatherDefinition[] = [
  { id: 'sun', label: 'Solsken', productionMultiplier: 1.05, lighthouseRequired: 1 },
  { id: 'wind', label: 'Köpmansvind', productionMultiplier: 1.15, lighthouseRequired: 1 },
  { id: 'storm', label: 'Skärgårdsstorm', productionMultiplier: 0.85, lighthouseRequired: 2 },
];

export const GOALS: GameGoal[] = [
  { title: 'Etapp 1: Nybyggare vid kusten', description: 'Samla 55 Trä och baka 12 Bröd.', achieved: (s) => s.resources.wood >= 55 && s.resources.bread >= 12 },
  { title: 'Etapp 2: Järn och hantverk', description: 'Utvinn 20 Järnmalm och smid 8 Verktyg.', achieved: (s) => s.resources.iron >= 20 && s.resources.tools >= 8 },
  { title: 'Etapp 3: Fyrens sken', description: 'Uppgradera fyren till nivå 3.', achieved: (s) => (s.grid[CENTER_INDEX][CENTER_INDEX].building?.level ?? 0) >= 3 },
  { title: 'Etapp 4: Skärgårdshandel', description: 'Bygg en hamn och slutför två leveranser.', achieved: (s) => s.grid.some((row) => row.some((tile) => tile.building?.type === 'harbor')) && s.shipsFulfilled >= 2 },
  { title: 'Etapp 5: Alkemistens fyrtorn', description: 'Bygg ett alkemistorn och nå fyr nivå 4.', achieved: (s) => s.grid.some((row) => row.some((tile) => tile.building?.type === 'alchemy_tower')) && (s.grid[CENTER_INDEX][CENTER_INDEX].building?.level ?? 0) >= 4 },
];
