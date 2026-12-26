import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, computed, input, output, viewChild } from '@angular/core';
import { BREAD_UPKEEP, DIGGERS, DUEL_BUILDINGS, DUEL_TECHS, FIXTURES, FOOD_CHAIN, MILL_FED, NIGHT_FOCUS, OUTPUT_BONUS, DOOM_DAY, towerPoints, towerRisk, buildingForm, renovationCost, upgradeTech } from '../game/duel-data';
import { DuelBuildingType, DuelTechs } from '../game/duel.models';
import { RESOURCES, TERRAINS } from '../game/game-data';
import { ResourceAmounts, ResourceKey } from '../game/game.models';
import { Cost, ResourceIcon } from './resource-icon';

const percent = (bonus: number) => `${Math.round((bonus - 1) * 100)} %`;

/** What a player should know before placing a building: what helps it, and what it helps. */
export function cardTips(type: DuelBuildingType, techs: DuelTechs): string[] {
  const tips: string[] = [];
  if (type === 'windmill') {
    const fed = MILL_FED.map((key) => DUEL_BUILDINGS[key].name.toLowerCase()).join(' och ');
    tips.push(`Varje ${fed} rakt intill (inte snett) ger ${percent(OUTPUT_BONUS.windmill)} mer. En kvarn kan hjälpa flera grannar, men två kvarnar vid samma granne ger inget extra.`);
  }
  if (MILL_FED.includes(type)) tips.push(`Ger ${percent(OUTPUT_BONUS.windmill)} mer med en väderkvarn rakt intill (inte snett).`);
  if (type === 'wheat_farm') tips.push('Bageriet gör brödet av vete.');
  if (DIGGERS.includes(type)) {
    tips.push(`Ger ${percent(OUTPUT_BONUS.ironVein)} mer på en järnåder.`);
    tips.push(techs.deep_veins ? `Djupa Malmådror är utforskat och ger ${percent(OUTPUT_BONUS.deepVeins)} mer.` : `Forskningen Djupa Malmådror ger ${percent(OUTPUT_BONUS.deepVeins)} mer.`);
  }
  if (type === 'smithy') tips.push('Du behöver en smedja för att få bygga Kanalbro.');
  if (type === 'harbor') tips.push('Du behöver en hamn för att handla med skepp och för att skicka bombskepp.');
  if (type === 'alchemy_tower') tips.push('Lyser upp rutorna närmast runt om, även snett, så att de arbetar på natten.');
  const tall = [1, 2, 3].find((level) => towerPoints(type, level));
  if (tall) {
    const risk = Math.round(towerRisk(1) * 100);
    tips.push(`${tall > 1 ? `Från nivå ${tall} är den så hög att den` : 'Är så hög att den'} lockar blixten: ${risk} % större risk att din fyr förlorar ett hjärta, varje gryning från dygn ${DOOM_DAY}.`);
  }
  if (type === 'bridge') tips.push('Behöver en smedja och en egen byggnad vid kanalens strand. Holmarna går inte att bygga över.', 'Sprängs eller rivs bron tillfaller byggnaderna i kedja från den öns ägare, om de inte hänger ihop med din egen ö på annat sätt.');
  if (NIGHT_FOCUS.includes(type)) tips.push(`Ger ${percent(OUTPUT_BONUS.nightFocus)} mer på natten om den står i ljuset.`);
  if (!FIXTURES.includes(type)) tips.push(`Äter ${BREAD_UPKEEP.perBuilding} bröd per runda. Bara öns ${BREAD_UPKEEP.freeBuildings} första byggnader äter inget.`);
  if (FOOD_CHAIN.includes(type)) tips.push('Arbetar för fullt även när brödet är slut.');
  return tips;
}

/** Everything about one building card, opened with the ? on the card. */
@Component({
  selector: 'app-card-info',
  imports: [Cost, ResourceIcon],
  templateUrl: './card-info.html',
  styleUrl: './card-info.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardInfo implements AfterViewInit, OnDestroy {
  readonly type = input.required<DuelBuildingType>();
  readonly symbol = input.required<string>();
  readonly resources = input.required<ResourceAmounts>();
  readonly techs = input.required<DuelTechs>();
  /** How many tiles the card fits on right now. */
  readonly sites = input.required<number>();
  readonly closed = output<void>();
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');
  private opener: HTMLElement | null = null;

  readonly definition = computed(() => DUEL_BUILDINGS[this.type()]);
  readonly lockedBy = computed(() => {
    const tech = this.definition().requiresTech;
    return tech && !this.techs()[tech] ? DUEL_TECHS[tech].name : '';
  });
  readonly terrains = computed(() => this.definition().terrains.map((key) => TERRAINS[key].name.toLowerCase()).join(', '));
  readonly tips = computed(() => cardTips(this.type(), this.techs()));
  /** The building as the card builds it, then each kind it can be rebuilt into. */
  readonly levels = computed(() => Array.from({ length: this.definition().maxLevel ?? 3 }, (_, index) => {
    const { name, description, produces, consumes } = buildingForm(this.type(), index + 1);
    const tech = upgradeTech(this.type(), index + 1);
    return {
      level: index + 1, name, description, makes: this.items(produces), consumes, cost: index ? renovationCost(this.type(), index) : null,
      lockedBy: tech && !this.techs()[tech] ? DUEL_TECHS[tech].name : '',
    };
  }));

  ngAfterViewInit(): void {
    this.opener = document.activeElement as HTMLElement | null;
    this.closeButton().nativeElement.focus();
  }

  ngOnDestroy(): void { this.opener?.focus?.({ preventScroll: true }); }

  private items(amounts: ResourceAmounts) {
    return (Object.entries(amounts) as [ResourceKey, number][]).map(([key, amount]) => ({ key, amount, name: RESOURCES[key].name.toLowerCase() }));
  }
}
