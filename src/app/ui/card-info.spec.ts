import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { DuelBuildingType } from '../game/duel.models';
import { CardInfo } from './card-info';

function open(type: DuelBuildingType) {
  const fixture = TestBed.createComponent(CardInfo);
  const inputs = { type, symbol: '♧', resources: { wood: 50 }, techs: {}, sites: 2 };
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  fixture.detectChanges();
  const element = fixture.nativeElement as HTMLElement;
  return { fixture, element, text: element.textContent ?? '' };
}

describe('the info on a building card', () => {
  it('says what a field makes, what helps it and what it can become', () => {
    const { text } = open('wheat_farm');
    expect(text).toContain('+8 vete');
    expect(text).toContain('25 % mer med en väderkvarn rakt intill');
    expect(text).toContain('Äter 1 bröd per runda');
    expect(text).toContain('även när brödet är slut');
    expect(text).toContain('Storgård');
    expect(text).toContain('Lantbruk');
    expect(text).toContain('2 lediga platser nu');
  });

  it('names the research a locked building needs', () => {
    expect(open('library').text).toContain('Kräver forskningen Skärgårdsarkiv');
  });

  it('names the research and the price of a prism shield', () => {
    const { element } = open('mirror_shield');
    const [, tower, prism] = Array.from(element.querySelectorAll('.levels li'), (level) => level.textContent ?? '');
    expect(tower).not.toContain('Kräver');
    expect(prism).toContain('Kräver forskningen Skyddskupol');
  });

  it('shows a bridge as it is, with nothing to rebuild it into', () => {
    expect(open('bridge').text).not.toContain('Ombyggnad');
    expect(open('bridge').text).not.toContain('bröd per runda');
  });

  it('closes with the button and beside the sheet', () => {
    const { fixture, element } = open('windmill');
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);
    element.querySelector<HTMLElement>('.close')!.click();
    element.querySelector<HTMLElement>('.backdrop')!.click();
    expect(closed).toHaveBeenCalledTimes(2);
  });
});
