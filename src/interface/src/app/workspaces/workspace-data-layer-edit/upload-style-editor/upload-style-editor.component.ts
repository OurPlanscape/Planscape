import { Component, Input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ButtonComponent } from '@styleguide';
import { RasterColorType } from '@types';
import {
  createStyleEntry,
  MAX_STYLE_ENTRIES,
  minStyleEntries,
  UploadStyleForm,
} from './upload-style-form';
import {
  evenBreaks,
  paletteColors,
  STYLE_PALETTES,
  StylePalette,
} from './upload-style-palettes';

const MAP_TYPES: { value: RasterColorType; name: string; detail: string }[] = [
  { value: 'RAMP', name: 'Ramp', detail: 'smooth gradient' },
  { value: 'INTERVALS', name: 'Intervals', detail: 'color up to each value' },
  { value: 'VALUES', name: 'Values', detail: 'color per exact value' },
];

@Component({
  selector: 'app-upload-style-editor',
  imports: [
    DecimalPipe,
    ReactiveFormsModule,
    MatCheckboxModule,
    MatIconModule,
    MatSelectModule,
    MatTooltipModule,
    ButtonComponent,
  ],
  templateUrl: './upload-style-editor.component.html',
  styleUrl: './upload-style-editor.component.scss',
})
export class UploadStyleEditorComponent {
  @Input({ required: true }) form!: UploadStyleForm;
  /** The raster's value range, for even breaks. */
  @Input() range: { min: number; max: number } | null = null;

  readonly mapTypes = MAP_TYPES;
  readonly palettes = STYLE_PALETTES;
  readonly maxEntries = MAX_STYLE_ENTRIES;

  inverted = false;

  get mapType() {
    const type = this.form.controls.map_type.value;
    return MAP_TYPES.find((t) => t.value === type);
  }

  get entries() {
    return this.form.controls.entries;
  }

  get minEntries() {
    return minStyleEntries(this.form.controls.map_type.value);
  }

  get orderError(): string | null {
    if (this.form.hasError('tooFewEntries')) {
      return 'Ramps and intervals need at least 2 breaks.';
    }
    if (this.form.hasError('unorderedValues')) {
      return 'Values must go from lowest to highest.';
    }
    if (this.form.hasError('duplicateValues')) {
      return 'Each value can only appear once.';
    }
    return null;
  }

  paletteGradient(palette: StylePalette) {
    return `linear-gradient(to right, ${this.orient(palette.colors).join(', ')})`;
  }

  /** Whether the breaks are colored exactly as `palette` would color them. */
  isActivePalette(palette: StylePalette) {
    const colors = this.entries.controls.map((entry) =>
      entry.controls.color.value.toLowerCase()
    );
    return this.paletteColorsFor(palette, colors.length).every(
      (color, i) => color.toLowerCase() === colors[i]
    );
  }

  applyPalette(palette: StylePalette) {
    const colors = this.paletteColorsFor(palette, this.entries.length);
    this.entries.controls.forEach((entry, i) =>
      entry.controls.color.setValue(colors[i])
    );
    this.entries.markAsDirty();
  }

  toggleInverted() {
    this.inverted = !this.inverted;
    const colors = this.entries.controls.map((e) => e.controls.color.value);
    colors.reverse();
    this.entries.controls.forEach((entry, i) =>
      entry.controls.color.setValue(colors[i])
    );
    this.entries.markAsDirty();
  }

  applyEvenBreaks() {
    if (!this.range) {
      return;
    }
    const values = evenBreaks(
      this.range.min,
      this.range.max,
      this.entries.length
    );
    this.entries.controls.forEach((entry, i) =>
      entry.controls.value.setValue(values[i])
    );
    this.entries.markAsDirty();
  }

  addEntry() {
    if (this.entries.length >= this.maxEntries) {
      return;
    }
    const values = this.entries.controls.map((e) => e.controls.value.value);
    const last = values[values.length - 1] ?? 0;
    const previous = values[values.length - 2] ?? last - 1;
    const step = last - previous || 1;
    const lastColor =
      this.entries.at(this.entries.length - 1)?.controls.color.value ??
      '#000000';
    this.entries.push(createStyleEntry(last + step, lastColor));
    this.entries.markAsDirty();
  }

  removeEntry(index: number) {
    if (this.entries.length <= this.minEntries) {
      return;
    }
    this.entries.removeAt(index);
    this.entries.markAsDirty();
  }

  private orient(colors: string[]) {
    return this.inverted ? [...colors].reverse() : colors;
  }

  private paletteColorsFor(palette: StylePalette, count: number) {
    return this.orient(paletteColors(palette, count));
  }
}
