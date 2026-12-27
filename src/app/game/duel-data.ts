import { BuildingInstance, ResourceAmounts, ResourceKey } from './game.models';
import { BuildingForm, DuelBuildingDefinition, DuelBuildingType, DuelDifficulty, DuelTechKey, DuelTechs, DuelWeapon, IsletStation, ResearchAct } from './duel.models';

export const DUEL_SAVE_KEY = 'fyrvaktarens_o_duel_v4';

export const LIGHTHOUSE_UPGRADE_TECHS: Partial<Record<number, DuelTechKey>> = {
  2: 'beacon_masonry',
  3: 'iron_smelting',
  4: 'oil_lamps',
  5: 'coffee_machine',
  6: 'grand_beacon',
};

/** The research a building needs before it can reach a level. */
export const upgradeTech = (type: DuelBuildingType, level: number): DuelTechKey | null =>
  type === 'lighthouse' ? LIGHTHOUSE_UPGRADE_TECHS[level] ?? null : type === 'mirror_shield' && level === 3 ? 'shield_dome' : null;

/**
 * Cost of upgrading the lighthouse TO the given level. Each step asks for a new
 * branch of the economy (iron, then tools and bread), so the race never turns
 * into stockpiling one resource.
 */
export const LIGHTHOUSE_UPGRADE_COSTS: Record<number, Partial<Record<ResourceKey, number>>> = {
  2: { wood: 15, stone: 10, coins: 6 },
  3: { wood: 26, stone: 22, iron: 10, coins: 14 },
  4: { stone: 41, iron: 22, tools: 8, bread: 11, coins: 27 },
  5: { stone: 64, iron: 37, tools: 14, bread: 21, coins: 42 },
  6: { stone: 115, iron: 70, tools: 30, bread: 41, coins: 83, science: 38 },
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
/** What can be built on a held islet, one at a time. Each act of the research has its own. */
export const ISLET_STATIONS: Record<IsletStation, { name: string; icon: string; description: string; tech: DuelTechKey; cost: ResourceAmounts }> = {
  salvage: { name: 'Bärgningsstation', icon: '⚙', description: 'Fiskar upp vrakgods varje runda. Fynden följer din forskningsakt.', tech: 'archiving', cost: { wood: 10, planks: 8 } },
  mines: { name: 'Minstation', icon: '✺', description: 'Sänker ett bombskepp på väg mot dig varje dygn.', tech: 'bomb_net', cost: { planks: 12, steel: 6 } },
  relay: { name: 'Spegelbåk', icon: '◈', description: 'Vinklar din laser förbi en spegelsköld, en gång per dygn.', tech: 'beacon_laser', cost: { glass: 14, chemicals: 4 } },
};
/** What a salvage station finds each round, by its holder's act. */
export const SALVAGE: Record<ResearchAct, ResourceAmounts> = {
  1: { planks: 2 }, 2: { glass: 2, steel: 1 }, 3: { steel: 1, chemicals: 2 },
};
/** Sides of the battle die, an ordinary cube. */
export const BATTLE_DIE_SIDES = 6;
/** Rolls that win an attack on a held islet: the three sides with a crown. The other three show a cross. */
export const ISLET_WIN_FACES = [4, 5, 6];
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
  easy: { label: 'Lätt', description: 'CPU gör fler misstag och saktar in så fort den leder.', production: 1.1, crowdProduction: { 3: 0.92, 4: 0.67 }, mistakeChance: 0.15, catchUpAction: false, brakeLead: 1 },
  normal: { label: 'Normal', description: 'En jämn kamp. CPU tar igen försprång och saktar in vid stor ledning.', production: 1.04, crowdProduction: { 3: 1.04, 4: 1 }, mistakeChance: 0.1, catchUpAction: true, brakeLead: 2 },
  hard: { label: 'Svår', description: 'CPU spelar sitt bästa drag, producerar mer och ger aldrig efter.', production: 1.15, crowdProduction: { 3: 1.12, 4: 1.08 }, mistakeChance: 0, catchUpAction: true, brakeLead: 0 },
};

export const DUEL_GOALS: { title: string; description: string }[] = [
  { title: 'Fyrens grund (1/5)', description: 'Forska Fyrmurning och uppgradera ditt fyrtorn till nivå 2.' },
  { title: 'Järnbeslagen fyr (2/5)', description: 'Forska Järnsmide och uppgradera ditt fyrtorn till nivå 3.' },
  { title: 'Ljus över vågorna (3/5)', description: 'Forska Spegellins & Oljelampa och uppgradera ditt fyrtorn till nivå 4.' },
  { title: 'Spegellinsens sken (4/5)', description: 'Forska Kaffemaskin 3000 och uppgradera ditt fyrtorn till nivå 5.' },
  { title: 'Domedagsfyren (5/5)', description: 'Forska Domedagsfyr och uppgradera ditt fyrtorn till nivå 6. Då tar lasern två hjärtan i mörkret och kan skjuta även på dagen, men då tar den ett.' },
];

export const DUEL_CYCLE_LABELS = ['Dag 1', 'Dag 2', 'Dag 3', 'Skymning 4', 'Natt 1', 'Natt 2'] as const;

export const DUEL_BUILDINGS: Record<DuelBuildingType, DuelBuildingDefinition> = {
  lighthouse: { name: 'Fyrtorn', description: 'Skyddar närliggande byggnader om natten. Varje nivå ger den ett hjärta till. Faller den är du ute.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 6, cost: {}, produces: { science: 3 } },
  cottage: { name: 'Fyrvaktarstuga', description: 'Röd svensk stuga med vita knutar vid fyren. Lyser upp med rök ur skorstenen om natten.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], maxLevel: 3, cost: {}, produces: { wood: 2, bread: 1 }, forms: [
    { name: 'Fyrvaktargård', description: 'Gården har växt med grönsaksland och brödugn.', produces: { wood: 3, bread: 2 } },
    { name: 'Uppfinnarvilla', description: 'Verkstad i källaren och kikare på vinden.', produces: { wood: 4, bread: 2, science: 2 } },
  ] },
  woodcutter: { name: 'Skogshuggare', description: 'Hämtar timmer från skog och äng.', terrains: ['forest', 'meadow'], cost: { wood: 12 }, produces: { wood: 9 }, forms: [
    { name: 'Sågverk', description: 'Sågar timret till plankor.', produces: { wood: 9, planks: 4 } },
    { name: 'Ångsåg', description: 'Ångdrivna klingor som sågar dygnet runt.', produces: { wood: 11, planks: 7 } },
  ] },
  quarry: { name: 'Stenbrott', description: 'Bryter sten och järnmalm från berg och järnåder.', terrains: ['mountain', 'iron_vein'], cost: { wood: 14 }, produces: { stone: 7, iron: 2 }, forms: [
    { name: 'Glasbruk', description: 'Smälter sand och sten till glas.', produces: { stone: 8, iron: 2, glass: 4 } },
    { name: 'Kristallhytta', description: 'Blåser stora linser och kolvar av kristallglas.', produces: { stone: 10, iron: 3, glass: 7 } },
  ] },
  iron_mine: { name: 'Järngruva', description: 'Utvinning av järnmalm.', terrains: ['iron_vein', 'mountain'], requiresTech: 'iron_smelting', cost: { wood: 20, stone: 12 }, produces: { iron: 7 }, forms: [
    { name: 'Djupgruva', description: 'Går djupare och får upp både malm och sten.', produces: { iron: 9, stone: 3 } },
    { name: 'Malmverk', description: 'Krossar och sorterar malmen på plats.', produces: { iron: 12, stone: 5 } },
  ] },
  wheat_farm: { name: 'Veteåker', description: 'Odlar vete på bördig jord och äng.', terrains: ['fertile', 'meadow'], cost: { wood: 12 }, produces: { grain: 8 }, forms: [
    { name: 'Storgård', description: 'Större åkrar och en egen vedbod.', produces: { grain: 11, wood: 2 } },
    { name: 'Lantbruk', description: 'Tröskverk och magasin.', produces: { grain: 14, wood: 3, bread: 1 } },
  ] },
  windmill: { name: 'Väderkvarn', description: 'Förstärker intilliggande åkrar och bagerier.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 18, stone: 8 }, produces: { grain: 4, coins: 2 }, forms: [
    { name: 'Kvarngård', description: 'Mal åt hela skärgården och säljer mjölet.', produces: { grain: 5, coins: 4 } },
    { name: 'Vindkraftverk', description: 'Vingarna driver en dynamo som fascinerar forskarna.', produces: { grain: 6, coins: 5, science: 3 } },
  ] },
  bakery: { name: 'Bageri', description: 'Bakar vete till bröd.', terrains: ['meadow', 'fertile', 'coast'], cost: { wood: 16, stone: 8 }, consumes: { grain: 4 }, produces: { bread: 6 }, forms: [
    { name: 'Ångbageri', description: 'Ångugnar och brödbod.', produces: { bread: 8, coins: 2 }, consumes: { grain: 5 } },
    { name: 'Brödfabrik', description: 'Löpande band med limpor.', produces: { bread: 11, coins: 4 }, consumes: { grain: 6 } },
  ] },
  smithy: { name: 'Smedja', description: 'Smider verktyg och järnbeslag som krävs för att bygga Kanalbro.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'iron_smelting', cost: { wood: 20, stone: 14 }, consumes: { iron: 3, wood: 2 }, produces: { tools: 5 }, forms: [
    { name: 'Gjuteri', description: 'Gjuter stål av järnmalmen.', produces: { tools: 5, steel: 4 }, consumes: { iron: 4, wood: 2 } },
    { name: 'Stålverk', description: 'Masugnar som aldrig slocknar.', produces: { tools: 7, steel: 7 }, consumes: { iron: 5, wood: 3 } },
  ] },
  harbor: { name: 'Handelshamn', description: 'Öppnar handeln med skepp och ger mynt.', terrains: ['coast'], cost: { wood: 24, stone: 12 }, produces: { coins: 6, wood: 2 }, forms: [
    { name: 'Frihamn', description: 'Fler kajer och mer last.', produces: { coins: 9, wood: 3 } },
    { name: 'Storhamn', description: 'Ångkranar och skepp från hela världen.', produces: { coins: 12, wood: 4, tools: 1 } },
  ] },
  library: { name: 'Arkivbibliotek', description: 'Genererar forskning.', terrains: ['meadow', 'forest', 'fertile'], requiresTech: 'archiving', cost: { wood: 24, stone: 16, coins: 10 }, produces: { science: 8 }, forms: [
    { name: 'Akademi', description: 'Föreläsningar mot betalning.', produces: { science: 11, coins: 2 } },
    { name: 'Universitet', description: 'Professorer i alla ämnen, även de tveksamma.', produces: { science: 14, coins: 4 } },
  ] },
  alchemy_tower: { name: 'Alkemistorn', description: 'Ger forskning och mynt.', terrains: ['mountain', 'iron_vein', 'meadow'], requiresTech: 'crystal_optics', cost: { stone: 30, iron: 12, tools: 6 }, produces: { science: 10, coins: 6 }, forms: [
    { name: 'Laboratorium', description: 'Kokar kemikalier i bubblande kolvar.', produces: { science: 11, coins: 6, chemicals: 4 } },
    { name: 'Galna labbet', description: 'Något lever i den gröna tanken.', produces: { science: 14, coins: 8, chemicals: 7 } },
  ] },
  mirror_shield: { name: 'Spegelsköld', description: 'Stoppar en laserstråle per dygn för byggnader upp till två rutor bort. Laddas om i gryningen.', terrains: ['coast', 'meadow', 'forest', 'mountain', 'iron_vein', 'fertile'], requiresTech: 'mirror_shield', cost: { stone: 12, glass: 10, steel: 4 }, produces: {}, forms: [
    { name: 'Spegeltorn', description: 'Högre speglar som skyddar upp till tre rutor bort.', produces: {} },
    { name: 'Prismasköld', description: 'Skyddar upp till tre rutor bort och studsar strålen tillbaka mot skytten.', produces: {} },
  ] },
  bridge: { name: 'Kanalbro', description: 'Spänner över kanalen (kräver Smedja) så du kan expandera till andra sidan.', terrains: ['canal'], maxLevel: 1, requiresTech: 'border_expedition', cost: { wood: 16, stone: 10 }, produces: { coins: 2 } },
};

/** What a building is at a level: its name, what it makes and what it uses in one round. */
export function buildingForm(type: DuelBuildingType, level: number): BuildingForm {
  const { name, description, produces = {}, consumes, forms } = DUEL_BUILDINGS[type];
  if (level > 1 && forms) return forms[Math.min(level, forms.length + 1) - 2];
  const growth = 1 + (level - 1) * 0.35;
  return { name, description, produces: scaleAmounts(produces, growth), consumes: consumes && scaleAmounts(consumes, growth) };
}

/** What multiplies a building's output. The rules and the info on the cards both read these. */
export const OUTPUT_BONUS = { nightFocus: 1.25, deepVeins: 1.35, ironVein: 1.3, windmill: 1.25 };
/** Buildings that work harder at night, in the light. */
export const NIGHT_FOCUS: DuelBuildingType[] = ['library', 'smithy', 'bakery', 'cottage'];
/** Buildings that dig: an iron vein and the research on deep veins both help them. */
export const DIGGERS: DuelBuildingType[] = ['quarry', 'iron_mine'];
/** Buildings a windmill right beside them helps. */
export const MILL_FED: DuelBuildingType[] = ['wheat_farm', 'bakery'];

/** Buildings that never need upkeep, never get storm damage and cannot be demolished. */
export const FIXTURES: DuelBuildingType[] = ['lighthouse', 'cottage', 'bridge'];
/** What an island eats: the first buildings manage on their own, after that each one eats this much bread every round. Without enough, output drops. */
export const BREAD_UPKEEP = { freeBuildings: 5, perBuilding: 1, hungryOutput: 0.5 };
export const breadUpkeep = (buildings: number): number => Math.max(0, buildings - BREAD_UPKEEP.freeBuildings) * BREAD_UPKEEP.perBuilding;
/** Buildings that work at full speed even when the bread runs out, so an island can always feed itself again. */
export const FOOD_CHAIN: DuelBuildingType[] = ['wheat_farm', 'windmill', 'bakery'];

/** The prism shield sends beams back, so it asks for glass, steel and chemicals of its own. */
export const PRISM_COST: ResourceAmounts = { stone: 20, glass: 18, steel: 12, chemicals: 10 };
/** Cost of rebuilding anything but the lighthouse from this level to the next. */
export const renovationCost = (type: DuelBuildingType, level: number): ResourceAmounts =>
  type === 'mirror_shield' && level >= 2 ? { ...PRISM_COST } : (level >= 2 ? { wood: 16, stone: 16, planks: 6, tools: 2 } : { wood: 12, stone: 8 });

export function scaleAmounts(amounts: ResourceAmounts, multiplier: number): ResourceAmounts {
  return Object.fromEntries((Object.entries(amounts) as [ResourceKey, number][]).map(([key, amount]) => [key, amount * multiplier])) as ResourceAmounts;
}

/** The materials only evolved buildings make, and the building each one starts from. */
export const REFINED_SOURCES: Partial<Record<ResourceKey, DuelBuildingType>> = {
  planks: 'woodcutter', glass: 'quarry', steel: 'smithy', chemicals: 'alchemy_tower',
};

export interface DuelTech { name: string; description: string; cost: Partial<Record<ResourceKey, number>>; act: ResearchAct }

/**
 * The research chain, in order: every step needs the one before it (see TECH_CHAIN). Besides
 * science, each act asks for materials that only evolved buildings make: planks for the lighthouse
 * keeper, glass and steel for the inventor, chemicals for the mad scientist.
 */
export const DUEL_TECHS: Record<DuelTechKey, DuelTech> = {
  beacon_masonry: { act: 1, name: 'Fyrmurning', description: 'Förstärker torngrunden och låser upp Fyrtorn nivå 2.', cost: { science: 6, stone: 4 } },
  coastal_navigation: { act: 1, name: 'Kustnavigation', description: 'Ger +20% högre belöning från alla handelsskepp.', cost: { science: 6, wood: 6 } },
  archiving: { act: 1, name: 'Skärgårdsarkiv', description: 'Låser upp Arkivbibliotek, som ger mer forskning.', cost: { science: 7, planks: 3 } },
  iron_smelting: { act: 1, name: 'Järnsmide', description: 'Låser upp Järngruva, Smedja och Fyrtorn nivå 3.', cost: { science: 10, planks: 4 } },
  border_expedition: { act: 1, name: 'Brobygge', description: 'Låser upp Kanalbro över kanalen (kräver byggd Smedja).', cost: { science: 13, planks: 7 } },
  deep_veins: { act: 1, name: 'Djupa Malmådror', description: 'Ökar produktionen (+35%) från stenbrott och järngruvor.', cost: { science: 17, planks: 10 } },
  oil_lamps: { act: 2, name: 'Spegellins & Oljelampa', description: 'Ökar fyrens ljusradie (+1) och låser upp Fyrtorn nivå 4.', cost: { science: 22, glass: 8 } },
  crystal_optics: { act: 2, name: 'Kristalloptik', description: 'Låser upp Alkemistorn med eget nattljus.', cost: { science: 28, glass: 11 } },
  storm_catcher: { act: 2, name: 'Stormfångare', description: 'Fångar blixten i en flaska. Stormen skadar inte längre dina byggnader. Låser också upp Dimma på flaska, som släcker en motståndares laser i två rundor.', cost: { science: 34, glass: 8, steel: 4 } },
  mirror_shield: { act: 2, name: 'Spegelsköld', description: 'Låser upp Spegelsköld, som stoppar laserstrålar. Från och med nu kan andra också sikta på dig, och från dygn 5 kan de det ändå.', cost: { science: 36, glass: 8, steel: 4 } },
  bomb_net: { act: 2, name: 'Bomnät', description: 'Låter dig montera nät på dina hamnar. Ett nät stoppar en bomb.', cost: { science: 39, planks: 11, steel: 6 } },
  coffee_machine: { act: 2, name: 'Kaffemaskin 3000', description: 'Ger en extra handling varje runda, med start direkt, och låser upp Fyrtorn nivå 5.', cost: { science: 41, steel: 11 } },
  beacon_laser: { act: 3, name: 'Fyrlaser', description: 'I skymning och natt kan fyren skjuta på motståndares byggnader, från fyrnivå 6 även på dagen. Första träffen skadar, andra förstör.', cost: { science: 42, glass: 10, chemicals: 3 } },
  bomb_ship: { act: 3, name: 'Bombskepp', description: 'Skicka skepp med bomber mot broar och alla byggnader intill vatten. Kräver egen hamn.', cost: { science: 45, planks: 14, chemicals: 8 } },
  shield_dome: { act: 3, name: 'Skyddskupol', description: 'Dina spegelsköldar och bomnät stoppar en träff till. Låser också upp Prismasköld, som studsar strålen tillbaka.', cost: { science: 48, glass: 21, steel: 17 } },
  laser_overload: { act: 3, name: 'Överladdad laser', description: 'Fyrlasern förstör direkt i stället för att skada, och tömmer hela den sköld som stoppar den.', cost: { science: 50, steel: 17, chemicals: 18 } },
  chain_bomb: { act: 3, name: 'Kedjebomb', description: 'Bomben skadar även byggnaderna intill målet.', cost: { science: 53, steel: 14, chemicals: 24 } },
  grand_beacon: { act: 3, name: 'Domedagsfyr', description: 'Låser upp Fyrtorn nivå 6, där lasern tar två hjärtan från en fyr i mörkret och ett på dagen.', cost: { science: 63, steel: 20, chemicals: 29 } },
};

/** What the black market sells for coins: the size of one lot and its price before any purchase. Science is not for sale. */
export const BLACK_MARKET: Partial<Record<ResourceKey, { amount: number; price: number }>> = {
  wood: { amount: 10, price: 8 },
  stone: { amount: 10, price: 8 },
  grain: { amount: 10, price: 8 },
  iron: { amount: 6, price: 10 },
  bread: { amount: 6, price: 10 },
  tools: { amount: 4, price: 12 },
  planks: { amount: 5, price: 12 },
  glass: { amount: 5, price: 14 },
  steel: { amount: 4, price: 16 },
  chemicals: { amount: 4, price: 20 },
};
/** Every purchase raises all of the buyer's prices by this share of the starting price, for the rest of the match. */
export const MARKET_GROWTH = 0.25;
/** The price of one lot after a number of earlier purchases. */
export const marketPrice = (key: ResourceKey, bought: number): number =>
  Math.round((BLACK_MARKET[key]?.price ?? 0) * (1 + bought * MARKET_GROWTH));

/** What one shot or one bomb ship costs, on top of an action. */
export const WEAPON_COSTS: Record<DuelWeapon, ResourceAmounts> = {
  laser: { science: 25, tools: 4 },
  bomb: { science: 20, tools: 4 },
  fog: { glass: 10, chemicals: 6 },
};
/** How many of its own turns a fogged seat goes without its laser. A night has three dark rounds, so one shot always gets out. */
export const FOG_ROUNDS = 2;
/** Dygn from one fog over a lighthouse to the next: every other night is clear, so no laser is shut out for good. */
export const FOG_EVERY = 2;
/** Numbers every round of a match, so "this round" can be remembered. */
export const roundStamp = ({ turnNumber, cycleStep }: { turnNumber: number; cycleStep: number }): number => turnNumber * 6 + cycleStep;
/** Rounds the fog over a lighthouse still lies there, this one included. 0 when the air is clear. */
export const fogLeft = (foggedUntil: number | undefined, now: { turnNumber: number; cycleStep: number }): number =>
  Math.max(0, (foggedUntil ?? 0) - roundStamp(now));
/** A net over one harbour. Mounting it costs no action. */
export const NET_COST: ResourceAmounts = { planks: 8, steel: 4 };
/** The most attacks one seat can take in a round, from all rivals together. */
export const HITS_PER_ROUND = 2;

/** The hearts of a whole lighthouse: every level makes it sturdier. */
export const lighthouseHearts = (level: number): number => HEARTS_BASE + level;
export const HEARTS_BASE = 1;
/**
 * The price of mending one heart. It takes no action and has no limit, so only a working economy keeps up with a laser.
 * A price that grows with each heart was tried: then shooting at nothing but the lighthouse wins most.
 */
export const MEND_COST: ResourceAmounts = { stone: 32, planks: 12, steel: 6 };
/** Seats without the shield research are left alone until this dygn, so nobody can hide behind not knowing. */
export const TRUCE_ENDS_DAY = 5;
/** A match stops after this many rounds, on the phone and online. The seat with the most hearts wins then. */
export const MAX_ROUNDS = 110;
/** From this dygn lightning can strike a lighthouse every dawn and take a heart that cannot be mended. Only the island's own risk decides. */
export const DOOM_DAY = 6;
/** The countdown to the lightning shows from this many dygn before the first dawn it can strike. */
const DOOM_NOTICE = 2;
/** Rounds left until the next dawn when lightning can strike, or null while it is far off. */
export const doomRounds = (turnNumber: number, cycleStep: number): number | null =>
  turnNumber < DOOM_DAY - DOOM_NOTICE ? null : (Math.max(DOOM_DAY, turnNumber + 1) - turnNumber) * 6 - cycleStep + 1;
/** The risk each point of height adds. */
const TOWER_RISK = 0.1;
/** How much a building sticks up: a lighthouse from level 3, one point a level, and every tower beside it. */
export const towerPoints = (type: DuelBuildingType, level: number): number =>
  type === 'lighthouse' ? Math.max(0, level - 2) : type === 'alchemy_tower' || (type === 'mirror_shield' && level > 1) ? 1 : 0;
/** The risk that lightning strikes an island this high at a dawn. */
export const towerRisk = (height: number): number => Math.min(1, height * TOWER_RISK);

/** True on the nights before a dawn when lightning can strike. */
export const isDoomNight = (turnNumber: number, cycleStep: number): boolean => cycleStep >= 5 && turnNumber >= DOOM_DAY - 1;

/** Hits a shield or a net takes: one, or two under the dome. */
export const defenceStrength = (techs: DuelTechs): number => (techs.shield_dome ? 2 : 1);
/** Beams a mirror shield can still stop this dygn. */
export const chargesLeft = (shield: BuildingInstance, techs: DuelTechs): number =>
  shield.damaged ? 0 : Math.max(0, defenceStrength(techs) - (shield.spent ?? 0));

/** The order of the chain. */
export const TECH_CHAIN = Object.keys(DUEL_TECHS) as DuelTechKey[];

export const RESEARCH_ACTS: { act: ResearchAct; name: string }[] = [
  { act: 1, name: 'Fyrvaktaren' },
  { act: 2, name: 'Uppfinnaren' },
  { act: 3, name: 'Galna vetenskapsmannen' },
];

/** The act a seat has reached: each one ends when its six steps are done. */
export const researchAct = (techs: DuelTechs): ResearchAct =>
  Math.min(3, 1 + Math.floor(TECH_CHAIN.filter((key) => techs[key]).length / 6)) as ResearchAct;

export const DUEL_SHIP_ORDERS = [
  { name: 'Skärgårdsskutan Freja', request: { wood: 18, bread: 4 }, reward: { coins: 24, science: 8 } },
  { name: 'Malmbriggen Nordstjärnan', request: { stone: 16, iron: 5 }, reward: { coins: 28, science: 10 } },
  { name: 'Handelsjakten Måsen', request: { bread: 8, tools: 2 }, reward: { coins: 32, science: 12 } },
];