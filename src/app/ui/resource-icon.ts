import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RESOURCES } from '../game/game-data';
import { ResourceAmounts, ResourceKey } from '../game/game.models';

/** One flat shape. Every shape gets the same dark outline, so the icons read as one set. */
type Shape = [path: string, fill: string];

/** Drawn on a 32 × 32 grid, back to front. Each material has its own silhouette, not only its own colour. */
const SHAPES: Record<ResourceKey, Shape[]> = {
  // Two round logs, end grain first.
  wood: [
    ['M12 6h13a5 5 0 0 1 0 10H12z', '#7d4f2b'],
    ['M12 6a5 5 0 1 0 0 10a5 5 0 1 0 0-10z', '#e3b67a'],
    ['M9 16h15a5.5 5.5 0 0 1 0 11H9z', '#925e34'],
    ['M9 16a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z', '#efc88f'],
    ['M9 19.5a2 2 0 1 0 0 4a2 2 0 1 0 0-4z', '#c18a4e'],
  ],
  // Sawn boards, stacked crosswise.
  planks: [
    ['M3 22l19-5l7 3l-19 6z', '#f0c98d'], ['M3 22l7 4v3l-7-4z', '#b97f45'], ['M10 26l19-6v3l-19 6z', '#d49b5c'],
    ['M3 15l19-5l7 3l-19 6z', '#f0c98d'], ['M3 15l7 4v3l-7-4z', '#b97f45'], ['M10 19l19-6v3l-19 6z', '#d49b5c'],
    ['M3 8l19-5l7 3l-19 6z', '#ffe0ad'], ['M3 8l7 4v3l-7-4z', '#c98e50'], ['M10 12l19-6v3l-19 6z', '#e0a968'],
  ],
  // Rough grey boulders.
  stone: [
    ['M11 14l5-9l9 2l4 10l-5 6z', '#8d9aa6'],
    ['M16 5l9 2l-4 6z', '#c3ccd3'],
    ['M3 20l5-7l9 1l5 8l-3 6H6z', '#a9b4bd'],
    ['M8 13l9 1l-5 6l-9 0z', '#d9dfe4'],
  ],
  // A window pane with a glint.
  glass: [
    ['M5 5h22v22H5z', '#8a5a34'],
    ['M8 8h7v7H8z', '#9fe3f5'], ['M17 8h7v7h-7z', '#c9f3fc'], ['M8 17h7v7H8z', '#c9f3fc'], ['M17 17h7v7h-7z', '#7fd0ea'],
  ],
  // Rust-red ore with shining veins.
  iron: [
    ['M4 21l4-11l9-5l8 5l4 10l-7 8H10z', '#a4512c'],
    ['M8 10l9-5l1 8l-7 4z', '#d17a47'],
    ['M18 13l7-3l1 7l-6 3z', '#ffcf8a'], ['M10 19l5 1l-1 5l-4-1z', '#ffcf8a'],
  ],
  // Two shining girders.
  steel: [
    ['M13 4h15v4h-5v7h5v4H13v-4h5V8h-5z', '#7189ad'],
    ['M4 12h16v5h-5v6h5v5H4v-5h5v-6H4z', '#b7cbe6'],
    ['M4 12h16v2H4z', '#eef5ff'],
  ],
  // An ear of wheat.
  grain: [
    ['M15 15h2v15h-2z', '#a77c1f'],
    ['M16 2q4 4 0 9q-4-5 0-9z', '#ffe07a'],
    ['M15 13q-7 0-7-7q7 1 7 7z', '#f3c545'], ['M17 13q7 0 7-7q-7 1-7 7z', '#ffd75e'],
    ['M15 20q-8 0-8-7q8 0 8 7z', '#f3c545'], ['M17 20q8 0 8-7q-8 0-8 7z', '#ffd75e'],
    ['M15 27q-8 0-8-7q8 0 8 7z', '#e5b233'], ['M17 27q8 0 8-7q-8 0-8 7z', '#f3c545'],
  ],
  // A scored loaf.
  bread: [
    ['M3 18q0-10 13-10t13 10q0 6-4 6H7q-4 0-4-6z', '#d48a3f'],
    ['M9 11l3 6l2-1l-2-7z', '#ffe0a8'], ['M15 9l3 7l2-1l-2-6z', '#ffe0a8'], ['M21 10l3 6l2-1l-3-5z', '#ffe0a8'],
  ],
  // Hammer across a spanner.
  tools: [
    ['M24 3l-4 4l1 4l4 1l4-4q1 6-4 8l-3 0L11 27a3 3 0 0 1-5-5L17 11q-1-8 7-8z', '#a9bccb'],
    ['M13 14l4-4l12 14l-4 4z', '#b9783f'],
    ['M3 11l9-8l3 1l-1 3l5 5l-5 5l-5-5l-3 2z', '#4f6374'],
  ],
  // A stack of gold coins.
  coins: [
    ['M8 22v4q9 5 18 0v-4z', '#c98d1d'], ['M8 17v5q9 5 18 0v-5z', '#e2a92e'],
    ['M4 11v6q9 6 19 0v-6z', '#d79a22'],
    ['M4 11q0-5 9.5-5t9.5 5t-9.5 5t-9.5-5z', '#ffe07a'],
    ['M9 11q0-2 4.5-2t4.5 2t-4.5 2t-4.5-2z', '#e2a92e'],
  ],
  // A bright idea.
  science: [
    ['M16 2a10 10 0 0 0-6 18l1 4h10l1-4A10 10 0 0 0 16 2z', '#ffe873'],
    ['M16 5a7 7 0 0 0-7 7h3a4 4 0 0 1 4-4z', '#fffbe0'],
    ['M11 24h10v3H11z', '#9fb0bd'], ['M13 27h6l-1 3h-4z', '#6f8391'],
  ],
  // A bubbling flask.
  chemicals: [
    ['M12 3h8v3h-1v7l8 13q1 4-3 4H8q-4 0-3-4l8-13V6h-1z', '#efe6ff'],
    ['M10.5 18h11l5 8q1 3-2 3H8q-4 0-2.5-3z', '#7ee04a'],
    ['M12 22a2 2 0 1 0 0 4a2 2 0 1 0 0-4z', '#dcffc2'], ['M19 20a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z', '#dcffc2'],
  ],
};

/** The picture of one material. Its size follows the font size unless --icon says otherwise. */
@Component({
  selector: 'app-resource-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 32 32" aria-hidden="true">@for (shape of shapes(); track $index) {<path [attr.d]="shape[0]" [attr.fill]="shape[1]" />}</svg>`,
  styles: `
    :host { display: inline-block; flex: none; width: var(--icon, 1.5em); height: var(--icon, 1.5em); }
    svg { display: block; width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.45)); }
    path { stroke: #231a14; stroke-width: 1.5; stroke-linejoin: round; paint-order: stroke; }
  `,
})
export class ResourceIcon {
  readonly key = input.required<ResourceKey>();
  readonly shapes = computed(() => SHAPES[this.key()]);
}

/** A price or a reward: a row of icons with amounts. Given what you have, it marks what is missing. */
@Component({
  selector: 'app-cost',
  imports: [ResourceIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (item of items(); track item.key) {<span [class.short]="item.short" [title]="item.name"><app-resource-icon [key]="item.key" />{{ item.amount }}<i>{{ item.name }}</i></span>}`,
  styles: `
    :host { display: inline-flex; flex-wrap: wrap; gap: 2px 8px; vertical-align: middle; font-variant-numeric: tabular-nums; }
    span { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
    .short { color: var(--warn, #ff8c64); }
    i { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  `,
})
export class Cost {
  readonly cost = input.required<ResourceAmounts>();
  readonly have = input<ResourceAmounts | null>(null);
  readonly items = computed(() => (Object.entries(this.cost()) as [ResourceKey, number][]).map(([key, amount]) => {
    const have = this.have();
    return { key, name: RESOURCES[key].name, amount: Math.ceil(amount), short: !!have && (have[key] ?? 0) < amount };
  }));
}
