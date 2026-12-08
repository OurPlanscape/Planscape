import { StyleJson } from '@types';
import {
  createStyleEntry,
  createStyleForm,
  draftStyle,
  fillStyleForm,
  matchesStyle,
  stylePayload,
} from './upload-style-form';
import {
  evenBreaks,
  paletteColors,
  STYLE_PALETTES,
} from './upload-style-palettes';

const STYLE: StyleJson = {
  map_type: 'RAMP',
  no_data: { values: ['nan'], color: undefined, opacity: 0, label: '' },
  entries: [
    { value: 0, color: '#000000', opacity: 1, label: '0.0' },
    { value: 5, color: '#777777', opacity: 1, label: 'Middle' },
    { value: 10, color: '#ffffff', opacity: 1, label: '10' },
  ],
};

describe('upload style form', () => {
  it('fills from a saved style', () => {
    const form = createStyleForm();
    fillStyleForm(form, STYLE);

    expect(form.getRawValue()).toEqual({
      map_type: 'RAMP',
      entries: [
        { value: 0, color: '#000000', label: '0.0' },
        { value: 5, color: '#777777', label: 'Middle' },
        { value: 10, color: '#ffffff', label: '10' },
      ],
    });
    expect(form.pristine).toBeTrue();
  });

  it('requires values from lowest to highest for ramps', () => {
    const form = createStyleForm();
    fillStyleForm(form, STYLE);
    form.controls.entries.at(2).controls.value.setValue(1);

    expect(form.hasError('unorderedValues')).toBeTrue();
  });

  it('requires unique values for VALUES, in any order', () => {
    const form = createStyleForm();
    fillStyleForm(form, STYLE);
    form.controls.map_type.setValue('VALUES');
    form.controls.entries.at(2).controls.value.setValue(1);
    expect(form.valid).toBeTrue();

    form.controls.entries.at(2).controls.value.setValue(5);
    expect(form.hasError('duplicateValues')).toBeTrue();
  });

  it('needs 2 breaks for ramps but takes a single value', () => {
    const form = createStyleForm();
    fillStyleForm(form, STYLE);
    form.controls.entries.clear();
    form.controls.entries.push(createStyleEntry(1, '#000000'));

    expect(form.hasError('tooFewEntries')).toBeTrue();
    form.controls.map_type.setValue('VALUES');
    expect(form.valid).toBeTrue();
  });

  it('builds the API payload and the draft the map draws', () => {
    const form = createStyleForm();
    fillStyleForm(form, STYLE);

    expect(stylePayload(form).entries[1]).toEqual({
      value: 5,
      color: '#777777',
      label: 'Middle',
    });
    const draft = draftStyle(form, STYLE.no_data);
    expect(draft.no_data).toEqual(STYLE.no_data);
    expect(draft.entries[0]).toEqual({
      value: 0,
      color: '#000000',
      opacity: 1,
      label: '0.0',
    });
  });

  it('tells whether it holds a given style', () => {
    const form = createStyleForm();
    fillStyleForm(form, { ...STYLE, entries: [...STYLE.entries] });
    expect(matchesStyle(form, STYLE)).toBeTrue();

    form.controls.entries.at(1).controls.color.setValue('#777778');
    expect(matchesStyle(form, STYLE)).toBeFalse();

    form.controls.entries.at(1).controls.color.setValue('#777777');
    form.controls.map_type.setValue('INTERVALS');
    expect(matchesStyle(form, STYLE)).toBeFalse();
  });

  it('keeps empty labels empty', () => {
    const form = createStyleForm();
    fillStyleForm(form, STYLE);
    form.controls.entries.at(1).controls.label.setValue('');

    expect(stylePayload(form).entries[1].label).toBe('');
    expect(draftStyle(form, STYLE.no_data).entries[1].label).toBe('');
  });
});

describe('upload style palettes', () => {
  it('spreads a palette over any number of breaks', () => {
    const viridis = STYLE_PALETTES.find((p) => p.name === 'Viridis')!;
    const colors = paletteColors(viridis, 3);

    expect(colors.length).toBe(3);
    expect(colors[0]).toBe('#440154');
    expect(colors[2]).toBe('#fde725');
    colors.forEach((c) => expect(c).toMatch(/^#[0-9a-f]{6}$/));
  });

  it('spaces breaks evenly over the range', () => {
    expect(evenBreaks(0, 100, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(evenBreaks(0, 1, 3)).toEqual([0, 0.5, 1]);
    expect(evenBreaks(2, 2, 2)).toEqual([2, 2]);
  });
});
