import { describe, it, expect } from 'vitest';
import type { CategoryUnit } from '../../../types';
import {
  draftEdits,
  emptyDraft,
  makeDraft,
  newUnitDraft,
  proposalPayload,
  validateDraft,
  wasLabel,
} from '../typeDraft';

const unit = (id: string, name: string, to_base: number | null, is_main = false): CategoryUnit => ({
  id,
  name,
  to_base,
  is_main,
  sort_order: 0,
});

const swimming = () =>
  makeDraft({
    name: 'Swimming',
    icon: 'wave',
    goal_type: 'accumulation',
    units: [unit('u1', 'laps', 1, true), unit('u2', 'meters', 0.04)],
  });

describe('makeDraft', () => {
  it('reads a small unit as "1 lap = 25 meters"', () => {
    const d = swimming();
    expect(d.units[1]).toMatchObject({ name: 'meters', rate: '25', flipped: false });
    expect(wasLabel(d.units[1])).toBe('25');
  });

  it('reads a big unit the other way: "1 juz = 20 pages"', () => {
    const d = makeDraft({
      name: 'Quran',
      icon: 'book',
      goal_type: 'accumulation',
      units: [unit('a', 'pages', 1, true), unit('b', 'juz', 20)],
    });
    expect(d.units[1]).toMatchObject({ rate: '20', flipped: true });
  });

  it('leaves the rate empty for a legacy unit with none', () => {
    const d = makeDraft({
      name: 'Quran',
      icon: 'book',
      goal_type: 'accumulation',
      units: [unit('a', 'pages', 1, true), unit('b', 'juz', null)],
    });
    expect(d.units[1].rate).toBe('');
    expect(wasLabel(d.units[1])).toBeNull();
  });
});

describe('draftEdits', () => {
  it('has nothing to send when nothing changed', () => {
    expect(draftEdits(swimming(), swimming())).toEqual({ edits: {}, changed: false });
  });

  it('turns a changed "1 lap = 50 meters" into a to_base of 0.02', () => {
    const draft = swimming();
    draft.units[1].rate = '50';
    expect(draftEdits(swimming(), draft)).toEqual({
      edits: { units: [{ id: 'u2', to_base: 0.02 }] },
      changed: true,
    });
  });

  it('sends name, icon and kind changes', () => {
    const draft = swimming();
    draft.name = ' Pool swimming ';
    draft.icon = 'pulse';
    draft.goal_type = 'measurement';
    expect(draftEdits(swimming(), draft).edits).toEqual({
      name: 'Pool swimming',
      icon: 'pulse',
      goal_type: 'measurement',
    });
  });

  it('adds new units with their rate', () => {
    const draft = swimming();
    draft.units.push({ ...newUnitDraft(), name: 'km', rate: '0.04', flipped: true });
    expect(draftEdits(swimming(), draft).edits).toEqual({
      add_units: [{ name: 'km', to_base: 0.04 }],
    });
  });

  it('sets a rate on a legacy unit that had none', () => {
    const orig = makeDraft({
      name: 'Quran',
      icon: 'book',
      goal_type: 'accumulation',
      units: [unit('a', 'pages', 1, true), unit('b', 'juz', null)],
    });
    const draft = makeDraft({
      name: 'Quran',
      icon: 'book',
      goal_type: 'accumulation',
      units: [unit('a', 'pages', 1, true), unit('b', 'juz', null)],
    });
    draft.units[1].rate = '20';
    draft.units[1].flipped = true;
    expect(draftEdits(orig, draft).edits).toEqual({ units: [{ id: 'b', to_base: 20 }] });
  });
});

describe('validateDraft', () => {
  it('accepts a complete type', () => {
    expect(validateDraft(swimming())).toBeNull();
  });

  it('needs a type name and a main unit name', () => {
    const d = emptyDraft();
    expect(validateDraft(d)).toBe('Give the type a name.');
    d.name = 'Swimming';
    expect(validateDraft(d)).toBe('Name the main unit.');
  });

  it('needs a rate for every new unit', () => {
    const d = emptyDraft();
    d.name = 'Swimming';
    d.units[0].name = 'laps';
    d.units.push({ ...newUnitDraft(), name: 'meters' });
    expect(validateDraft(d)).toBe('Say how meters compares to laps.');
    d.units[1].rate = '0';
    expect(validateDraft(d)).toBe('Enter a rate above zero for meters.');
    d.units[1].rate = '25';
    expect(validateDraft(d)).toBeNull();
  });

  it('rejects the same unit twice, ignoring case', () => {
    const d = emptyDraft();
    d.name = 'Swimming';
    d.units[0].name = 'laps';
    d.units.push({ ...newUnitDraft(), name: 'Laps', rate: '2' });
    expect(validateDraft(d)).toBe('Laps is listed twice.');
  });

  it('lets an existing legacy unit stay without a rate, unless every rate is required', () => {
    const d = makeDraft({
      name: 'Quran',
      icon: 'book',
      goal_type: 'accumulation',
      units: [unit('a', 'pages', 1, true), unit('b', 'juz', null)],
    });
    expect(validateDraft(d)).toBeNull();
    expect(validateDraft(d, { requireRates: true })).toBe('Say how juz compares to pages.');
  });
});

describe('proposalPayload', () => {
  it('sends the main unit first with no rate, then each unit with its stored rate', () => {
    const d = emptyDraft();
    d.name = '  Swimming ';
    d.icon = 'wave';
    d.units[0].name = ' laps ';
    d.units.push({ ...newUnitDraft(), name: 'meters', rate: '25' });
    expect(proposalPayload(d)).toEqual({
      name: 'Swimming',
      icon: 'wave',
      goal_type: 'accumulation',
      units: [{ name: 'laps' }, { name: 'meters', to_base: 0.04 }],
    });
  });
});
