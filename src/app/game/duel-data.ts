import { BuildingDefinition, ResourceKey } from './game.models';
import { DuelBuildingType, DuelDifficulty, DuelTechKey, ResearchAct } from './duel.models';

export const DUEL_SAVE_KEY = 'fyrvaktarens_o_duel_v4';

export const LIGHTHOUSE_UPGRADE_TECHS: Partial<Record<number, DuelTechKey>> = {
  2: 'beacon_masonry',
  3: 'iron_smelting',
  4: 'oil_lamps',
  5: 'coffee_machine',
  6: 'grand_beacon',
};

/**
 * Cost of upgrading the lighthouse TO the given level. Each step asks for a new
 * branch of the economy (iron, then tools and bread), so the race never turns
 * into stockpiling one resource.
 */
export const LIGHTHOUSE_UPGRADE_COSTS: Record<number, Partial<Record<ResourceKey, number>>> = {
  2: { wood: 19, stone: 13, coins: 8 },
  3: { wood: 32, stone: 27, iron: 13, coins: 18 },
  4: { stone: 51, iron: 27, tools: 10, bread: 14, coins: 34 },
  5: { stone: 80, iron: 46, tools: 18, bread: 26, coins: 53 },
  6: { stone: 144, iron: 88, tools: 38, bread: 51, coins: 104, science: 48 },
};

/** Reward for each completed stage. */
export const GOAL_REWARD: Partial<Record<ResourceKey, number>> = { coins: 14, science: 8 };

/** Storms start damaging unlit buildings at Natt 2 from this dygn. */
export const STORM_START_DAY = 3;

/** Royal contracts are posted every dawn from this dygn. */
export const CONTRACT_START_DAY = 3;
/** The canal islets can be claimed from this dygn. */
export const ISLET_START_DAY = 2;
/** Canal rows with a contested islet. No bridge can be built on these rows. */
export const ISLET_ROWS = [2, 7];
export const ISLET_NAMES = ['Norra holmen', 'Södra holmen'];
/** What a held islet gives its owner every round, day and night. */
export const ISLET_INCOME: Partial<Record<ResourceKey, number>> = { coins: 3, science: 2 };
/** Faces of the four-sided battle die that win an attack on a held islet. */
export const ISLET_WIN_FACES = [3, 4];
/** Cost of claiming an islet. Grows by half for every earlier claim. */
export const ISLET_CLAIM_COST: Partial<Record<ResourceKey, number>> = { wood: 10, stone: 8, coins: 8 };

export const ROYAL_CONTRACTS: { name: string; request: Partial<Record<ResourceKey, number>>; reward: Partial<Record<ResourceKey, number>> }[] = [
  { name: 'Kungens nya fyrlins', request: { stone: 26, wood: 20 }, reward: { iron: 14, coins: 30, science: 14 } },
  { name: 'Flottans proviant', request: { bread: 12, wood: 18 }, reward: { tools: 7, coins: 30, science: 12 } },
  { name: 'Slottsbygget i Stockholm', request: { stone: 22, iron: 8 }, reward: { coins: 46, science: 18 } },
  { name: 'Kronans verktygsförråd', request: { tools: 5, iron: 10 }, reward: { bread: 16, stone: 20, coins: 30, science: 16 } },
];

export interface DifficultyProfile {
  label: string;
  description: string;
  /** Multiplier on everything CPU buildings produce. */
  production: number;
  /** CPU production when more rivals share the board, by seat count (3 or 4). Falls back to production. */
  crowdProduction?: Partial<Record<3 | 4, number>>;
  /** Chance that the CPU takes its second-best move instead of its best. */
  mistakeChance: number;
  /** Extra CPU action when it trails the player by a stage or more. */
  catchUpAction: boolean;
  /** One CPU action fewer when it leads the player by this many stages (0 = never). */
  brakeLead: number;
}

export const DIFFICULTIES: Record<DuelDifficulty, DifficultyProfile> = {
  easy: { label: 'Lätt', description: 'CPU producerar mindre, gör misstag och saktar in när den leder.', production: 0.78, crowdProduction: { 3: 0.84, 4: 0.78 }, mistakeChance: 0.4, catchUpAction: false, brakeLead: 1 },
  normal: { label: 'Normal', description: 'Jämn kapplöpning. CPU tar igen försprång och saktar in vid stor ledning.', production: 1, crowdProduction: { 3: 1, 4: 1.02 }, mistakeChance: 0.1, catchUpAction: true, brakeLead: 2 },
  hard: { label: 'Svår', description: 'CPU spelar sitt bästa drag, producerar mer och ger aldrig efter.', production: 1.2, crowdProduction: { 3: 1.2, 4: 1.15 }, mistakeChance: 0, catchUpAction: true, brakeLead: 0 },
};

export const DUEL_GOALS: { title: string; description: string }[] = [
  { title: 'Fyrens grund (1/5)', description: 'Forska Fyrmurning och uppgradera ditt fyrtorn till nivå 2.' },
  { title: 'Järnbeslagen fyr (2/5)', description: 'Forska Järnsmide och uppgradera ditt fyrtorn till nivå 3.' },
  { title: 'Ljus över vågorna (3/5)', description: 'Forska Spegellins & Oljelampa och uppgradera ditt fyrtorn till nivå 4.' },
  { title: 'Spegellinsens sken (4/5)', description: 'Forska Kaffemaskin 3000 och uppgradera ditt fyrtorn till nivå 5.' },
  { title: 'Mästerfyrens triumf (5/5)', description: 'Forska Mästerfyr och uppgradera ditt fyrtorn till nivå 6.' },
];

export const DUEL_CYCLE_LABELS = ['Dag 1', 'Dag 2', 'Dag 3', 'Skymning 4', 'Natt 1', 'Natt 2'] as const;

export const DUEL_BUILDINGS: Record<DuelBuildingType, BuildingDefinition> = {
  lighthouse: { name: 'Fyrtorn', description: 'Skyddar närliggande byggnader om natten. Uppgradera 5 gånger till nivå 6 för seger.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 6, cost: {}, produces: { science: 3 } },
  cottage: { name: 'Fyrvaktarstuga', description: 'Röd svensk stuga med vita knutar vid fyren. Lyser upp med rök ur skorstenen om natten.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 3, cost: {}, produces: { wood: 2, bread: 1 } },
  woodcutter: { name: 'Skogshuggare', description: 'Hämtar timmer från skog och äng.', terrains: ['forest', 'meadow'], cost: { wood: 12 }, produces: { wood: 9 } },
  quarry: { name: 'Stenbrott', description: 'Bryter sten och järnmalm från berg och järnåder.', terrains: ['mountain', 'iron_vein'], cost: { wood: 14 }, produces: { stone: 7, iron: 2 } },
  iron_mine: { name: 'Järngruva', description: 'Utvinning av järnmalm.', terrains: ['iron_vein', 'mountain'], requiresTech: 'iron_smelting', cost: { wood: 20, stone: 12 }, produces: { iron: 7 } },
  wheat_farm: { name: 'Veteåker', description: 'Odlar vete på bördig jord och äng.', terrains: ['fertile', 'meadow'], cost: { wood: 12 }, produces: { grain: 8 } },
  windmill: { name: 'Väderkvarn', description: 'Förstärker intilliggande åkrar och bagerier.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 18, stone: 8 }, produces: { grain: 4, coins: 2 } },
  bakery: { name: 'Bageri', description: 'Bakar vete till bröd.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 16, stone: 8 }, consumes: { grain: 4 }, produces: { bread: 6 } },
  smithy: { name: 'Smedja', description: 'Smider verktyg och järnbeslag som krävs för att bygga Kanalbro.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'iron_smelting', cost: { wood: 20, stone: 14 }, consumes: { iron: 3, wood: 2 }, produces: { tools: 5 } },
  harbor: { name: 'Handelshamn', description: 'Öppnar handeln med skepp och ger mynt.', terrains: ['coast'], cost: { wood: 24, stone: 12 }, produces: { coins: 6, wood: 2 } },
  library: { name: 'Arkivbibliotek', description: 'Genererar forskning.', terrains: ['meadow', 'forest', 'fertile'], requiresTech: 'archiving', cost: { wood: 24, stone: 16, coins: 10 }, produces: { science: 8 } },
  alchemy_tower: { name: 'Alkemistorn', description: 'Ger forskning och mynt.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'crystal_optics', cost: { stone: 30, iron: 12, tools: 6 }, produces: { science: 10, coins: 6 } },
  bridge: { name: 'Kanalbro', description: 'Spänner över kanalen (kräver Smedja) så du kan expandera till andra sidan.', terrains: ['canal'], maxLevel: 1, requiresTech: 'border_expedition', cost: { wood: 16, stone: 10 }, produces: { coins: 2 } },
};

export interface DuelTech { name: string; description: string; cost: Partial<Record<ResourceKey, number>>; act: ResearchAct }

/**
 * The research chain, in order: every step needs the one before it (see TECH_CHAIN). It costs only
 * science, because materials are what the buildings compete for.
 */
export const DUEL_TECHS: Record<DuelTechKey, DuelTech> = {
  beacon_masonry: { act: 1, name: 'Fyrmurning', description: 'Förstärker torngrunden och låser upp Fyrtorn nivå 2.', cost: { science: 8 } },
  coastal_navigation: { act: 1, name: 'Kustnavigation', description: 'Ger +20% högre belöning från alla handelsskepp.', cost: { science: 8 } },
  archiving: { act: 1, name: 'Skärgårdsarkiv', description: 'Låser upp Arkivbibliotek, som ger mer forskning.', cost: { science: 10 } },
  iron_smelting: { act: 1, name: 'Järnsmide', description: 'Låser upp Järngruva, Smedja och Fyrtorn nivå 3.', cost: { science: 14 } },
  border_expedition: { act: 1, name: 'Brobygge', description: 'Låser upp Kanalbro över kanalen (kräver byggd Smedja).', cost: { science: 18 } },
  deep_veins: { act: 1, name: 'Djupa Malmådror', description: 'Ökar produktionen (+35%) från stenbrott och järngruvor.', cost: { science: 24 } },
  oil_lamps: { act: 2, name: 'Spegellins & Oljelampa', description: 'Ökar fyrens ljusradie (+1) och låser upp Fyrtorn nivå 4.', cost: { science: 32 } },
  crystal_optics: { act: 2, name: 'Kristalloptik', description: 'Låser upp Alkemistorn med eget nattljus.', cost: { science: 40 } },
  storm_catcher: { act: 2, name: 'Stormfångare', description: 'Fångar blixten i en flaska. Stormen skadar inte längre dina byggnader.', cost: { science: 48 } },
  coffee_machine: { act: 2, name: 'Kaffemaskin 3000', description: 'Ger en extra handling varje gryning och låser upp Fyrtorn nivå 5.', cost: { science: 58 } },
  grand_beacon: { act: 3, name: 'Mästerfyr', description: 'Kröner ön och låser upp den femte uppgraderingen till Fyrtorn nivå 6.', cost: { science: 90 } },
};

/** The order of the chain. */
export const TECH_CHAIN = Object.keys(DUEL_TECHS) as DuelTechKey[];

export const RESEARCH_ACTS: { act: ResearchAct; name: string }[] = [
  { act: 1, name: 'Fyrvaktaren' },
  { act: 2, name: 'Uppfinnaren' },
  { act: 3, name: 'Galna vetenskapsmannen' },
];

export const DUEL_SHIP_ORDERS = [
  { name: 'Skärgårdsskutan Freja', request: { wood: 18, bread: 4 }, reward: { coins: 24, science: 8 } },
  { name: 'Malmbriggen Nordstjärnan', request: { stone: 16, iron: 5 }, reward: { coins: 28, science: 10 } },
  { name: 'Handelsjakten Måsen', request: { bread: 8, tools: 2 }, reward: { coins: 32, science: 12 } },
];