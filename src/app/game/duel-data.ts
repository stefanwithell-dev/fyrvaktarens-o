import { BuildingDefinition, ResourceKey, TechKey } from './game.models';
import { DuelBuildingType } from './duel.models';

export const DUEL_SAVE_KEY = 'fyrvaktarens_o_duel_v1';
export const DUEL_GOALS: { title: string; description: string }[] = [
  { title: 'Etablera hemmet', description: 'Bygg två produktionsbyggnader på din halva.' },
  { title: 'Gränsexpedition', description: 'Utforska tekniken och bygg en Pionjärpost.' },
  { title: 'In i mittzonen', description: 'Äg minst tre rutor i den omstridda mittzonen.' },
  { title: 'Säkra utposten', description: 'Uppgradera en Pionjärpost till nivå 2.' },
  { title: 'Öns hjärta', description: 'Äg minst åtta rutor i mittzonen.' },
];

export const DUEL_CYCLE_LABELS = ['Dag 1', 'Dag 2', 'Dag 3', 'Skymning 4', 'Natt 1', 'Natt 2'] as const;

export const DUEL_BUILDINGS: Record<DuelBuildingType, BuildingDefinition> = {
  lighthouse: { name: 'Fyrtorn', description: 'Skyddar närliggande byggnader under natten.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 4, cost: {}, produces: { science: 3 } },
  woodcutter: { name: 'Skogshuggare', description: 'Hämtar timmer från skog och äng.', terrains: ['forest', 'meadow'], cost: { wood: 12 }, produces: { wood: 9 } },
  quarry: { name: 'Stenbrott', description: 'Bryter sten och järnmalm från berg och järnåder.', terrains: ['mountain', 'iron_vein'], cost: { wood: 12, stone: 4 }, produces: { stone: 7, iron: 2 } },
  iron_mine: { name: 'Järngruva', description: 'Utvinning av järnmalm.', terrains: ['iron_vein', 'mountain'], requiresTech: 'iron_smelting', cost: { wood: 20, stone: 12 }, produces: { iron: 7 } },
  wheat_farm: { name: 'Veteåker', description: 'Odlar vete på bördig jord och äng.', terrains: ['fertile', 'meadow'], cost: { wood: 12 }, produces: { grain: 8 } },
  windmill: { name: 'Väderkvarn', description: 'Förstärker intilliggande åkrar och bagerier.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 18, stone: 8 }, produces: { grain: 4, coins: 2 } },
  bakery: { name: 'Bageri', description: 'Bakar vete till bröd.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 16, stone: 8 }, consumes: { grain: 4 }, produces: { bread: 6 } },
  smithy: { name: 'Smedja', description: 'Smider järnmalm och trä till verktyg.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'iron_smelting', cost: { wood: 20, stone: 14 }, consumes: { iron: 3, wood: 2 }, produces: { tools: 5 } },
  harbor: { name: 'Handelshamn', description: 'Ger mynt och förbättrar skeppshandeln.', terrains: ['coast'], cost: { wood: 24, stone: 12 }, produces: { coins: 6, wood: 2 } },
  library: { name: 'Arkivbibliotek', description: 'Genererar forskning.', terrains: ['meadow', 'forest', 'fertile'], requiresTech: 'archiving', cost: { wood: 24, stone: 16, coins: 10 }, produces: { science: 8 } },
  alchemy_tower: { name: 'Alkemistorn', description: 'Ger forskning och mynt.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'crystal_optics', cost: { stone: 30, iron: 12, tools: 6 }, produces: { science: 10, coins: 6 } },
  pioneer_post: { name: 'Pionjärpost', description: 'Öppnar tre mittrutor och lyser upp utposten.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 2, requiresTech: 'border_expedition', cost: { wood: 16, stone: 8 }, produces: { science: 2 } },
};

export const DUEL_TECHS: Record<TechKey, { name: string; description: string; cost: Partial<Record<ResourceKey, number>> }> = {
  iron_smelting: { name: 'Järnsmide', description: 'Låser upp Järngruva och Smedja.', cost: { science: 20, wood: 18 } },
  archiving: { name: 'Skärgårdsarkiv', description: 'Låser upp Arkivbibliotek.', cost: { science: 28, wood: 18, stone: 12 } },
  deep_veins: { name: 'Djupa Malmådror', description: 'Ökar produktionen från stenbrott och järngruvor.', cost: { science: 34, stone: 18, iron: 8 } },
  crystal_optics: { name: 'Kristalloptik', description: 'Låser upp Alkemistorn och nattljus.', cost: { science: 42, iron: 12, tools: 5 } },
  border_expedition: { name: 'Gränsexpedition', description: 'Låser upp Pionjärpost och vägen in i mittzonen.', cost: { science: 24, wood: 18, coins: 8 } },
};

export const DUEL_SHIP_ORDERS = [
  { name: 'Skärgårdsskutan Freja', request: { wood: 18, bread: 4 }, reward: { coins: 24, science: 8 } },
  { name: 'Malmbriggen Nordstjärnan', request: { stone: 16, iron: 5 }, reward: { coins: 28, science: 10 } },
  { name: 'Handelsjakten Måsen', request: { bread: 8, tools: 2 }, reward: { coins: 32, science: 12 } },
];