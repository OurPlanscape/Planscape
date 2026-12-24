import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  MatDialog,
  MAT_DIALOG_DATA,
  MatDialogRef,
} from '@angular/material/dialog';
import { ScenarioSetupModalComponent } from './scenario-setup-modal.component';
import { FeatureService } from '@features/feature.service';
import { MockProvider } from 'ng-mocks';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import { ScenarioService } from '@services';
import { Scenario } from '@types';
import { throwError } from 'rxjs';

describe('ScenarioSetupModalComponent', () => {
  let component: ScenarioSetupModalComponent;
  let fixture: ComponentFixture<ScenarioSetupModalComponent>;
  const fakeDialogRef = jasmine.createSpyObj(
    'MatDialogRef',
    {
      close: undefined,
    },
    {}
  );
  const fakeDialog = jasmine.createSpyObj(
    'MatDialog',
    {
      open: undefined,
    },
    {}
  );
  beforeEach(async () => {
    fakeDialogRef.close.calls.reset();
    await TestBed.configureTestingModule({
      imports: [ScenarioSetupModalComponent],
      providers: [
        {
          provide: MatDialogRef<ScenarioSetupModalComponent>,
          useValue: fakeDialogRef,
        },
        {
          provide: MAT_DIALOG_DATA,
          useValue: {},
        },
        {
          provide: MatDialog,
          useValue: fakeDialog,
        },
        MockProvider(FeatureService),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioSetupModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('submit errors', () => {
    const nameError = {
      error: {
        errors: { name: ['A scenario with this name already exists.'] },
      },
    };
    const uniqueSetError = {
      error: {
        errors: {
          global: ['The fields planning_area, name must make a unique set.'],
        },
      },
    };
    let scenarioService: ScenarioService;

    beforeEach(() => {
      scenarioService = TestBed.inject(ScenarioService);
      component.data.planId = 1;
      component.scenarioNameForm.setValue({ scenarioName: 'Repeated' });
    });

    function submit() {
      component.handleSubmit();
      fixture.changeDetectorRef.markForCheck();
      fixture.detectChanges();
    }

    it('should stay open and show the error when creating with a repeated name', () => {
      spyOn(scenarioService, 'createScenario').and.returnValue(
        throwError(() => nameError)
      );
      submit();

      expect(fakeDialogRef.close).not.toHaveBeenCalled();
      expect(component.submitting).toBeFalse();
      expect(fixture.nativeElement.textContent).toContain(
        'A scenario with this name already exists.'
      );
    });

    it('should recognize the unique set error', () => {
      spyOn(scenarioService, 'createScenario').and.returnValue(
        throwError(() => uniqueSetError)
      );
      submit();

      expect(fakeDialogRef.close).not.toHaveBeenCalled();
      expect(fixture.nativeElement.textContent).toContain(
        'This name is already used by another scenario in this planning area.'
      );
    });

    it('should stay open and show the error when renaming to a repeated name', () => {
      component.data.scenario = { id: 1, name: 'Original' } as Scenario;
      spyOn(scenarioService, 'editScenarioName').and.returnValue(
        throwError(() => nameError)
      );
      submit();

      expect(fakeDialogRef.close).not.toHaveBeenCalled();
      expect(component.errorMessage).toBe(
        'A scenario with this name already exists.'
      );
    });

    it('should stay open and show a generic error when creating fails for another reason', () => {
      spyOn(scenarioService, 'createScenario').and.returnValue(
        throwError(() => ({ status: 500, error: '<h1>Server Error</h1>' }))
      );
      submit();

      expect(fakeDialogRef.close).not.toHaveBeenCalled();
      expect(component.submitting).toBeFalse();
      expect(fixture.nativeElement.textContent).toContain(
        'Unable to create scenario.'
      );
    });

    it('should stay open and show the error when renaming fails', () => {
      component.data.scenario = { id: 1, name: 'Original' } as Scenario;
      spyOn(scenarioService, 'editScenarioName').and.returnValue(
        throwError(() => ({ status: 500 }))
      );
      submit();

      expect(fakeDialogRef.close).not.toHaveBeenCalled();
      expect(component.errorMessage).toBe('Unable to rename scenario.');
    });

    it('should stay open and show the error when copying fails', () => {
      component.data.fromClone = true;
      component.data.scenario = { id: 1, name: 'Original' } as Scenario;
      spyOn(scenarioService, 'cloneScenario').and.returnValue(
        throwError(() => ({ status: 500 }))
      );
      submit();

      expect(fakeDialogRef.close).not.toHaveBeenCalled();
      expect(component.submitting).toBeFalse();
      expect(component.errorMessage).toBe('Unable to copy scenario.');
    });
  });
});
