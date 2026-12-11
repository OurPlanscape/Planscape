import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { BehaviorSubject } from 'rxjs';

import {
  DebounceEditState,
  DebounceInputComponent,
} from './debounce-input.component';

describe('DebounceInputComponent', () => {
  let component: DebounceInputComponent;
  let fixture: ComponentFixture<DebounceInputComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DebounceInputComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(DebounceInputComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('sets edit mode when starting with an empty value', () => {
    fixture.componentRef.setInput('textValue', '');
    fixture.componentRef.setInput(
      'currentMode$',
      new BehaviorSubject<DebounceEditState>('INITIAL')
    );

    fixture.detectChanges();

    expect(component.currentMode$.value).toBe('EDIT');
  });

  it('keeps initial mode when starting with a value', () => {
    fixture.componentRef.setInput('textValue', 'Original');
    fixture.componentRef.setInput(
      'currentMode$',
      new BehaviorSubject<DebounceEditState>('INITIAL')
    );

    fixture.detectChanges();

    expect(component.currentMode$.value).toBe('INITIAL');
    expect(component.originalText).toBe('Original');
  });

  it('emits debounced updates from saveText', fakeAsync(() => {
    fixture.componentRef.setInput('debounceInterval', 0);
    fixture.componentRef.setInput('textValue', 'Original');
    fixture.detectChanges();

    const emitSpy = spyOn(component.textValueUpdated, 'emit');

    fixture.componentRef.setInput('textValue', 'Updated');
    component.saveText();
    tick();

    expect(emitSpy).toHaveBeenCalledWith('Updated');
    expect(component.currentMode$.value).toBe('INITIAL');
  }));

  it('restores original text on blur when empty', () => {
    fixture.componentRef.setInput('textValue', 'Original');
    fixture.detectChanges();

    const emitSpy = spyOn(component.textValueUpdated, 'emit');

    fixture.componentRef.setInput('textValue', '');
    component.onBlur();

    expect(component.textValue).toBe('Original');
    expect(component.currentMode$.value).toBe('INITIAL');
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('emits debounced updates on blur when value changes', fakeAsync(() => {
    fixture.componentRef.setInput('debounceInterval', 0);
    fixture.componentRef.setInput('textValue', 'Original');
    fixture.detectChanges();

    const emitSpy = spyOn(component.textValueUpdated, 'emit');

    fixture.componentRef.setInput('textValue', 'New value');
    component.onBlur();
    tick();

    expect(emitSpy).toHaveBeenCalledWith('New value');
    expect(component.currentMode$.value).toBe('INITIAL');
  }));
});
