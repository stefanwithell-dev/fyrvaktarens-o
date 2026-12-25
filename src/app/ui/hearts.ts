import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export interface LighthouseHealth { hearts: number; most: number; gone: number }

/** The hearts of a lighthouse: ♥ is whole, ♡ can be mended, and a crossed-out heart was taken by the doomsday weather. */
@Component({
  selector: 'app-hearts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="sr-only">{{ label() }}</span>@for (kind of kinds(); track $index) {<svg viewBox="0 0 24 22" aria-hidden="true" [attr.class]="kind"><path d="M12 20.5C5 15 2 11.5 2 7.5A5.2 5.2 0 0 1 12 5.5A5.2 5.2 0 0 1 22 7.5C22 11.5 19 15 12 20.5z" />@if (kind === 'taken') {<path class="edge" d="M3 21L21 2" /><path class="slash" d="M3 21L21 2" />}</svg>}`,
  styles: `
    :host { display: inline-flex; align-items: center; gap: 0.1em; vertical-align: -0.1em; }
    .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    svg { flex: none; width: 1em; height: 0.92em; overflow: visible; fill: currentColor; stroke: currentColor; stroke-width: 2; }
    .mendable { fill: none; }
    .taken { fill: #a3525c; stroke: #a3525c; }
    .edge { fill: none; stroke: #1c0f16; stroke-width: 6; }
    .slash { fill: none; stroke: #fff; stroke-width: 2.6; stroke-linecap: round; }
  `,
})
export class Hearts {
  readonly health = input.required<LighthouseHealth>();
  readonly kinds = computed(() => {
    const { hearts, most, gone } = this.health();
    const taken = Math.min(gone, most - hearts);
    return Array.from({ length: most }, (_, index) => (index < hearts ? 'whole' : index < most - taken ? 'mendable' : 'taken'));
  });
  readonly label = computed(() => {
    const { hearts, most } = this.health();
    const taken = this.kinds().filter((kind) => kind === 'taken').length;
    return `${hearts} av ${most} hjärtan${taken ? `, ${taken} ${taken === 1 ? 'taget' : 'tagna'} av domedagsvädret` : ''}`;
  });
}
