import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AdvStandLevelConstraintsModalComponent } from './adv-stand-level-constraints-modal.component';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';

describe('AdvStandLevelConstraintsModalComponent', () => {
  let component: AdvStandLevelConstraintsModalComponent;
  let fixture: ComponentFixture<AdvStandLevelConstraintsModalComponent>;
  let dialogRefSpy: jasmine.SpyObj<
    MatDialogRef<AdvStandLevelConstraintsModalComponent>
  >;

  beforeEach(async () => {
    dialogRefSpy = jasmine.createSpyObj('MatDialogRef', ['close']);

    await TestBed.configureTestingModule({
      imports: [
        AdvStandLevelConstraintsModalComponent,
        BrowserAnimationsModule,
      ],
      providers: [
        {
          provide: MatDialog,
          useValue: AdvStandLevelConstraintsModalComponent,
        },
        { provide: MatDialogRef, useValue: dialogRefSpy },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {
            dataLayerName: 'Test Layer Alpha',
            dataLayer: {
              id: 'layer-1',
              name: 'Test Layer Alpha',
              info: {
                stats: [{ min: 0, max: 10000 }],
              },
            },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdvStandLevelConstraintsModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and initialize dataLayerName from dialog data', () => {
    expect(component).toBeTruthy();
    expect(component.dataLayerName).toBe('Test Layer Alpha');
  });

  it('should invalidate the form if valueOne is empty', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: null,
    });
    expect(component.form.valid).toBeFalse();
    expect(component.isButtonDisabled).toBeTrue();
  });

  it('should validate the form if valueOne is present for standard operators', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: '42',
    });
    expect(component.form.valid).toBeTrue();
    expect(component.isButtonDisabled).toBeFalse();
  });

  it('should validate the form if operator is "in" and valueOne is within the valid range', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: '10,11,120',
    });
    expect(component.form.valid).toBeTrue();
    expect(component.isButtonDisabled).toBeFalse();
  });

  it('should invalidate the form if operator is "in" and valueOne is outside the valid range', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: '0,10,123,-1000',
    });
    expect(component.form.valid).toBeFalse();
    expect(component.isButtonDisabled).toBeTrue();
  });

  it('should validate the form if operator is "in" and valueOne is outside the valid range', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: '12,1231, 12, 321,-100',
    });
    expect(component.form.valid).toBeFalse();
    expect(component.isButtonDisabled).toBeTrue();
  });

  it('should validate the form if operator is "lt" and valueOne has commas or spaces', () => {
    component.form.patchValue({
      constraintOperator: 'lt',
      constraintValueOne: '12,1231, 12, 321,',
    });
    expect(component.form.valid).toBeFalse();
    expect(component.isButtonDisabled).toBeTrue();
  });

  it('should allow decimals without integer before the decimal', () => {
    component.form.patchValue({
      constraintOperator: 'gt',
      constraintValueOne: '.1',
    });
    expect(component.form.valid).toBeTrue();
    expect(component.isButtonDisabled).toBeFalse();
  });

  it('should allow decimals without integer before the decimal for list operator', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: '.1,.2,.3',
    });
    expect(component.form.valid).toBeTrue();
    expect(component.isButtonDisabled).toBeFalse();
  });

  it('should show list-relevant error for operators that accept lists', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: 'not an number',
    });
    expect(component.form.valid).toBeFalse();
    expect(component.form.hasError('invalidNumberList')).toBeTrue();
    expect(component.form.hasError('invalidNumber')).toBeFalse();
  });

  it('should not show list-relevant error for non-list operators', () => {
    component.form.patchValue({
      constraintOperator: 'gt',
      constraintValueOne: 'not an number',
    });
    expect(component.form.valid).toBeFalse();
    expect(component.form.hasError('invalidNumber')).toBeTrue();
    expect(component.form.hasError('invalidNumberList')).toBeFalse();
  });

  it('should validate the form if operator is "in" and valueOne is within the valid range', () => {
    component.form.patchValue({
      constraintOperator: 'in',
      constraintValueOne: '10,11,120',
    });
    expect(component.form.valid).toBeTrue();
    expect(component.isButtonDisabled).toBeFalse();
  });

  it('should toggle showSecondValue and enable/disable constraintValueTwo when operator changes', () => {
    const valTwoControl = component.form.get('constraintValueTwo');

    // Switch to 'btw'
    component.form.patchValue({ constraintOperator: 'btw' });
    expect(component.showSecondValue).toBeTrue();
    expect(valTwoControl?.enabled).toBeTrue();

    // Switch back to 'eq'
    component.form.patchValue({ constraintOperator: 'in' });
    expect(component.showSecondValue).toBeFalse();
    expect(valTwoControl?.disabled).toBeTrue();
    expect(valTwoControl?.value).toBeNull();
  });

  it('should require both valueOne and value2 when operator is "btw"', () => {
    component.form.patchValue({
      constraintOperator: 'btw',
      constraintValueOne: '10',
      constraintValueTwo: null,
    });
    expect(component.form.valid).toBeFalse();

    component.form.patchValue({ constraintValueTwo: 20 });
    expect(component.form.valid).toBeTrue();
  });

  it('should close dialog with correct payload including value2 on handleApply for "btw"', () => {
    component.form.patchValue({
      constraintOperator: 'btw',
      constraintValueOne: '10',
      constraintValueTwo: 50,
    });

    component.handleApply();

    expect(dialogRefSpy.close).toHaveBeenCalledWith({
      action: 'SAVE',
      payload: Object({
        name: 'Test Layer Alpha: 10-50',
        datalayer: 'layer-1',
        operator: 'btw',
        value: '10,50',
      }),
    });
  });

  it('should close dialog without value2 on handleApply for standard operators', () => {
    component.form.patchValue({
      constraintOperator: 'gte',
      constraintValueOne: '25',
    });

    component.handleApply();

    expect(dialogRefSpy.close).toHaveBeenCalledWith({
      action: 'SAVE',
      payload: Object({
        name: 'Test Layer Alpha: ≥ 25',
        datalayer: 'layer-1',
        operator: 'gte',
        value: '25',
      }),
    });
  });
});
