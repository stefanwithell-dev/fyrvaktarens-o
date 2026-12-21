import { Injectable, signal } from '@angular/core';
import { DuelRules } from './duel-rules';

/** The rules for a match on this phone, published through Angular signals and saved in localStorage. */
@Injectable({ providedIn: 'root' })
export class DuelGameService extends DuelRules {
  constructor() {
    super({ cell: signal });
  }
}
