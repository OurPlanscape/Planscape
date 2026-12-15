import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';

import { AdvStandLevelConstraintsComponent } from './adv-stand-level-constraints.component';
import { DataLayersStateService } from '@app/data-layers/data-layers.state.service';
import { PlanState } from '@app/plan/plan.state';
import { ScenarioState } from '@app/scenario/scenario.state';
import { MapModuleService } from '@app/services/map-module.service';
import { ModuleService } from '@app/services/module.service';
import { NewScenarioState } from '@app/scenario-creation/new-scenario.state';
import { DataLayer, Constraint, ForsysData } from '@app/types';
import { NamedConstraint } from '../adv-stand-level-constraints-modal/adv-stand-level-constraints-modal.component';
import { MockComponent, MockProvider } from 'ng-mocks';
import { DataLayersComponent } from '@app/data-layers/data-layers/data-layers.component';
import { DataLayersRailComponent } from '@app/data-layers/data-layers-rail/data-layers-rail.component';
import { ForsysService } from '@app/services/forsys.service';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import { DataLayersService } from '@services';

const layerOne = { id: 1, name: 'Test Layer One' } as unknown as DataLayer;
const layerTwo = { id: 2, name: 'Test Layer Two' } as unknown as DataLayer;

const forsysData: ForsysData = {
  inclusions: [],
  exclusions: [],
  thresholds: {
    slope: { id: 1 },
    distance_from_roads: { id: 2 },
  },
  oversize_planning_area_acres: 13_000_000,
};

function makeConstraint(
  partial: Partial<NamedConstraint> = {}
): NamedConstraint {
  return {
    datalayer: 1,
    operator: 'gt',
    value: '10',
    name: 'Test Layer One: > 10',
    ...partial,
  } as unknown as NamedConstraint;
}

@Component({
  imports: [ReactiveFormsModule, AdvStandLevelConstraintsComponent],
  template: `<form [formGroup]="parentForm">
    <app-adv-stand-level-constraints></app-adv-stand-level-constraints>
  </form>`,
})
class HostComponent {
  parentForm = new FormGroup({});
}

describe('AdvStandLevelConstraintsComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let component: AdvStandLevelConstraintsComponent;
  let dataLayerState: jasmine.SpyObj<DataLayersStateService>;

  let dialogSpy: jasmine.SpyObj<MatDialog>;
  let mapModuleServiceSpy: jasmine.SpyObj<MapModuleService>;

  let dataLayersServiceSpy: jasmine.SpyObj<DataLayersService>;
  let viewedDataLayer$: BehaviorSubject<DataLayer | null>;
  let selectDataLayer: jasmine.Spy;

  let currentScenario$: Subject<unknown>;
  let planningAreaGeometry$: Subject<unknown>;
  let advConstraints$: BehaviorSubject<Constraint[] | null>;
  let layerClicked$: Subject<DataLayer>;

  /** Makes the next dialog.open() close immediately with the given result. */
  const closeDialogWith = (result: { action: string; payload: unknown }) =>
    dialogSpy.open.and.returnValue({ afterClosed: () => of(result) } as any);

  const dialogData = () =>
    (
      dialogSpy.open.calls.mostRecent().args[1] as {
        data: Record<string, unknown>;
      }
    ).data;

  const select = (...constraints: NamedConstraint[]) =>
    component.selectedConstraints$.next(constraints);

  const selected = () => component.selectedConstraints$.value;

  beforeEach(async () => {
    currentScenario$ = new Subject();
    planningAreaGeometry$ = new Subject();
    advConstraints$ = new BehaviorSubject<Constraint[] | null>(null);
    layerClicked$ = new Subject<DataLayer>();
    viewedDataLayer$ = new BehaviorSubject<DataLayer | null>(null);
    selectDataLayer = jasmine.createSpy('selectDataLayer');

    dataLayersServiceSpy = jasmine.createSpyObj('DataLayersService', [
      'getDataLayersByIds',
    ]);
    dataLayersServiceSpy.getDataLayersByIds.and.returnValue(
      of([layerOne, layerTwo])
    );

    dialogSpy = jasmine.createSpyObj('MatDialog', ['open']);

    mapModuleServiceSpy = jasmine.createSpyObj(
      'MapModuleService',
      ['loadMapModule', 'datasetsFor'],
      {
        datasets$: new BehaviorSubject({
          main_datasets: [],
          base_datasets: [],
        }),
        moduleName: 'test-module',
      }
    );
    mapModuleServiceSpy.loadMapModule.and.returnValue(of(null) as any);

    const moduleServiceSpy = jasmine.createSpyObj('ModuleService', [
      'getModule',
    ]);
    moduleServiceSpy.getModule.and.returnValue(
      of({ options: { datalayers: [layerOne, layerTwo] } })
    );

    await TestBed.configureTestingModule({
      imports: [HostComponent, NoopAnimationsModule, MatSnackBarModule],
      providers: [
        { provide: MapModuleService, useValue: mapModuleServiceSpy },
        MockProvider(ForsysService, {
          forsysData$: of(forsysData),
        }),
        { provide: DataLayersService, useValue: dataLayersServiceSpy },
        MockProvider(DataLayersStateService, {
          layerClicked$,
          viewedDataLayer$,
          selectDataLayer,
          addSelectedLayer: jasmine.createSpy('addSelectedLayer'),
          removeSelectedLayer: jasmine.createSpy('removeSelectedLayer'),
          setSelectionMode: jasmine.createSpy('setSelectionMode'),
        }),
        { provide: MatDialog, useValue: dialogSpy },
        { provide: ModuleService, useValue: moduleServiceSpy },
        { provide: ScenarioState, useValue: { currentScenario$ } },
        {
          provide: NewScenarioState,
          useValue: {
            advConstraints$,
            scenarioConfig$: new BehaviorSubject({}),
            setConstraints: jasmine.createSpy('setConstraints'),
          },
        },
        {
          provide: PlanState,
          useValue: { planningAreaGeometry$ },
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      // Stub children so they don't need a fully mocked DataLayersStateService
      .overrideComponent(AdvStandLevelConstraintsComponent, {
        remove: { imports: [DataLayersComponent, DataLayersRailComponent] },
        add: {
          imports: [
            MockComponent(DataLayersComponent),
            MockComponent(DataLayersRailComponent),
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    dataLayerState = TestBed.inject(
      DataLayersStateService
    ) as jasmine.SpyObj<DataLayersStateService>;

    const child = fixture.debugElement.query(
      By.directive(AdvStandLevelConstraintsComponent)
    );
    component = child.componentInstance;
  });

  describe('before init', () => {
    it('should create', () => {
      fixture.detectChanges();
      expect(component).toBeTruthy();
    });
  });

  describe('when the threshold layers cannot be loaded', () => {
    it('leaves both view toggles switched off and out of reach', () => {
      dataLayersServiceSpy.getDataLayersByIds.and.returnValue(
        throwError(() => new Error('no layers'))
      );
      fixture.detectChanges();

      const toggles = fixture.debugElement.queryAll(
        By.css('.view-layer-toggle input')
      );

      expect(toggles.length).toBe(2);
      expect(toggles.map((t) => t.nativeElement.disabled)).toEqual([
        true,
        true,
      ]);
    });
  });

  describe('after init', () => {
    beforeEach(() => {
      fixture.detectChanges();
      component.advStandLevelConstraintLayers$.subscribe();
    });

    describe('lifecycle', () => {
      it('keeps the form control in sync with selectedConstraints$', () => {
        const constraint = makeConstraint();
        select(constraint);
        expect(component.form.controls.constraints.value).toEqual([constraint]);
      });

      it('removes its control from the parent form on destroy', () => {
        fixture.destroy();
        expect(host.parentForm.get('advStandLevelConstraints')).toBeNull();
      });

      it('resets the data layers state on destroy', () => {
        fixture.destroy();
        expect(dataLayerState.setSelectionMode).toHaveBeenCalledWith(
          'AUTOMATIC'
        );
      });
    });

    describe('viewing the threshold layers on the map', () => {
      const viewToggles = () =>
        fixture.debugElement.queryAll(By.css('.view-layer-toggle input'));

      const checkedStates = () =>
        viewToggles().map((toggle) => toggle.nativeElement.checked);

      it('offers one toggle per threshold layer', () => {
        expect(viewToggles().length).toBe(2);
        expect(
          viewToggles().map((toggle) => toggle.nativeElement.disabled)
        ).toEqual([false, false]);
      });

      it('asks for the two layers the forsys module names', () => {
        expect(dataLayersServiceSpy.getDataLayersByIds).toHaveBeenCalledWith([
          1, 2,
        ]);
      });

      it('puts the slope layer on the map', () => {
        viewToggles()[0].nativeElement.click();

        expect(selectDataLayer).toHaveBeenCalledWith(layerOne);
      });

      it('puts the distance from roads layer on the map', () => {
        viewToggles()[1].nativeElement.click();

        expect(selectDataLayer).toHaveBeenCalledWith(layerTwo);
      });

      it('takes the layer off the map when switched back off', () => {
        viewedDataLayer$.next(layerOne);
        fixture.detectChanges();

        viewToggles()[0].nativeElement.click();

        expect(selectDataLayer).toHaveBeenCalledWith(null);
      });

      it('shows which layer the map is already on', () => {
        viewedDataLayer$.next(layerTwo);
        fixture.detectChanges();

        expect(checkedStates()).toEqual([false, true]);
      });

      it('drops the other toggle when the map moves between them', () => {
        viewedDataLayer$.next(layerOne);
        fixture.detectChanges();
        expect(checkedStates()).toEqual([true, false]);

        viewedDataLayer$.next(layerTwo);
        fixture.detectChanges();

        expect(checkedStates()).toEqual([false, true]);
      });

      it('checks neither when the map is on some other layer', () => {
        viewedDataLayer$.next({ id: 99 } as DataLayer);
        fixture.detectChanges();

        expect(checkedStates()).toEqual([false, false]);
      });
    });

    describe('map module loading', () => {
      it('loads the map module with the plan geometry once scenario and plan resolve', () => {
        expect(mapModuleServiceSpy.loadMapModule).not.toHaveBeenCalled();

        currentScenario$.next({ id: 99 });
        planningAreaGeometry$.next({ type: 'Polygon' });

        expect(mapModuleServiceSpy.loadMapModule).toHaveBeenCalledOnceWith({
          type: 'Polygon',
        });
      });
    });

    describe('layerClicked$', () => {
      it('routes clicked layers to handleSelectedLayer', () => {
        spyOn(component, 'handleSelectedLayer');
        layerClicked$.next(layerOne);
        expect(component.handleSelectedLayer).toHaveBeenCalledWith(layerOne);
      });
    });

    describe('mapConfigToUI', () => {
      it('clears selections when there is no configured constraint', () => {
        select(makeConstraint());
        advConstraints$.next(null);

        component.mapConfigToUI();

        expect(selected()).toEqual([]);
      });

      it('keeps only constraints on known layers, names them, and selects their layer', () => {
        advConstraints$.next([
          makeConstraint({ datalayer: 1 }),
          makeConstraint({ datalayer: 42 }), // unknown layer, dropped
        ]);

        component.mapConfigToUI();

        expect(selected().length).toBe(1);
        expect(selected()[0].datalayer).toBe(1);
        expect(selected()[0].name).toContain('Test Layer One');
        expect(dataLayerState.addSelectedLayer).toHaveBeenCalledWith(layerOne);
        expect(dataLayerState.addSelectedLayer).not.toHaveBeenCalledWith(
          layerTwo
        );
      });
    });

    describe('handleConstraintAdded', () => {
      it('appends a new constraint and selects its layer', () => {
        const constraint = makeConstraint();

        component.handleConstraintAdded(constraint);

        expect(selected()).toEqual([constraint]);
        expect(dataLayerState.addSelectedLayer).toHaveBeenCalledWith(layerOne);
      });

      it('replaces an existing constraint with the same name', () => {
        const updated = makeConstraint({ value: '15' });
        select(makeConstraint({ value: '10' }));

        component.handleConstraintAdded(updated);

        expect(selected()).toEqual([updated]);
      });
    });

    describe('handleUpdateConstraint', () => {
      it('merges into the constraint with the same datalayer id', () => {
        select(makeConstraint({ datalayer: 1, value: '10' }));

        component.handleUpdateConstraint(
          makeConstraint({ datalayer: 1, value: '99' })
        );

        expect(selected()[0].value).toBe('99');
      });

      it('does nothing when no constraint matches the datalayer id', () => {
        const original = makeConstraint({ datalayer: 1 });
        select(original);

        component.handleUpdateConstraint(makeConstraint({ datalayer: 2 }));

        expect(selected()).toEqual([original]);
      });
    });

    describe('removal', () => {
      it('removeSelectionById removes the constraint and deselects its layer', () => {
        select(
          makeConstraint({ datalayer: 1 }),
          makeConstraint({ datalayer: 2 })
        );

        component.removeSelectionById(1);

        expect(selected().map((c) => c.datalayer)).toEqual([2]);
        expect(dataLayerState.removeSelectedLayer).toHaveBeenCalledWith(
          layerOne
        );
      });

      it('removeSelectionById does not deselect anything for an unknown layer', () => {
        select(makeConstraint({ datalayer: 999 }));

        component.removeSelectionById(999);

        expect(selected()).toEqual([]);
        expect(dataLayerState.removeSelectedLayer).not.toHaveBeenCalled();
      });

      it('handleConstraintRemoved removes by name', () => {
        select(
          makeConstraint({ datalayer: 1, name: 'A' }),
          makeConstraint({ datalayer: 2, name: 'B' })
        );

        component.handleConstraintRemoved('A');

        expect(selected().map((c) => c.name)).toEqual(['B']);
      });
    });

    describe('handleSelectedLayer', () => {
      it('removes an already-selected layer without opening a dialog', () => {
        select(makeConstraint({ datalayer: 1 }));

        component.handleSelectedLayer(layerOne);

        expect(selected()).toEqual([]);
        expect(dialogSpy.open).not.toHaveBeenCalled();
      });

      it('opens the dialog for an unselected layer and adds the result on SAVE', () => {
        const newConstraint = makeConstraint({ name: 'Slope: > 10' });
        closeDialogWith({ action: 'SAVE', payload: newConstraint });

        component.handleSelectedLayer(layerOne);

        expect(dialogSpy.open).toHaveBeenCalled();
        expect(selected()).toEqual([newConstraint]);
      });

      it('removes by id on DELETE', () => {
        select(makeConstraint({ datalayer: 1 }));
        closeDialogWith({ action: 'DELETE', payload: 1 });

        component.handleSelectedLayer(layerTwo);

        expect(selected()).toEqual([]);
      });
    });

    describe('toggleLayersSection', () => {
      it('flips showLayersPanel on each call', () => {
        expect(component.showLayersPanel).toBeFalse();
        component.toggleLayersSection();
        expect(component.showLayersPanel).toBeTrue();
        component.toggleLayersSection();
        expect(component.showLayersPanel).toBeFalse();
      });
    });

    describe('handleConstraintChipClicked', () => {
      it('sets activeConstraint$ but opens no dialog when the layer is unknown', () => {
        const constraint = makeConstraint({ datalayer: 999 });

        component.handleConstraintChipClicked(constraint);

        expect(component.activeConstraint$.value).toEqual(constraint);
        expect(dialogSpy.open).not.toHaveBeenCalled();
      });

      it('opens the dialog in EDIT mode for a simple operator', () => {
        closeDialogWith({ action: 'CANCEL', payload: null });

        component.handleConstraintChipClicked(
          makeConstraint({ operator: 'gt', value: '10' })
        );

        expect(dialogData()).toEqual(
          jasmine.objectContaining({
            mode: 'EDIT',
            dataLayerName: 'Test Layer One',
            operator: 'gt',
            valueOne: '10',
            valueTwo: null,
          })
        );
      });

      it('splits and sorts a "btw" value regardless of input order', () => {
        closeDialogWith({ action: 'CANCEL', payload: null });

        component.handleConstraintChipClicked(
          makeConstraint({ operator: 'btw', value: '20,5' })
        );

        expect(dialogData()['valueOne']).toBe('5');
        expect(dialogData()['valueTwo']).toBe('20');
      });

      it('applies the update and clears activeConstraint$ on SAVE', () => {
        select(makeConstraint({ value: '10' }));
        closeDialogWith({
          action: 'SAVE',
          payload: makeConstraint({ value: '50' }),
        });

        component.handleConstraintChipClicked(makeConstraint({ value: '10' }));

        expect(component.activeConstraint$.value).toBeNull();
        expect(selected()[0].value).toBe('50');
      });

      it('removes by payload.id and clears activeConstraint$ on DELETE', () => {
        select(makeConstraint({ datalayer: 1 }));
        closeDialogWith({ action: 'DELETE', payload: { id: 1 } });

        component.handleConstraintChipClicked(makeConstraint({ datalayer: 1 }));

        expect(selected()).toEqual([]);
        expect(component.activeConstraint$.value).toBeNull();
      });
    });

    describe('distance from roads unit', () => {
      it('labels the input in miles', () => {
        const legends = fixture.debugElement
          .queryAll(By.css('.legend'))
          .map((el) => el.nativeElement.textContent.trim());

        expect(legends).toContain('mi');
      });

      it('names miles in the maximum error', () => {
        const control = component.form.get('min_distance_from_road')!;
        control.setValue(101);
        control.markAsTouched();
        fixture.detectChanges();

        const error = fixture.debugElement
          .query(By.css('mat-error'))
          .nativeElement.textContent.replace(/\s+/g, ' ')
          .trim();

        expect(error).toBe('Max Distance From Roads cannot exceed 100 miles');
      });
    });

    describe('validations for stand level constraints form should work as expected', () => {
      const ranges = [
        { control: 'max_slope', min: 0, max: 100, valid: 50 },
        { control: 'min_distance_from_road', min: 0, max: 100, valid: 50 },
      ];

      const ctrl = (name: string) => component.form.get(name)!;

      ranges.forEach(({ control, min, max, valid }) => {
        describe(control, () => {
          it(`is invalid below ${min}`, () => {
            ctrl(control).setValue(min - 1);
            expect(ctrl(control).valid).toBeFalse();
            expect(ctrl(control).hasError('min')).toBeTrue();
          });

          it(`is invalid above ${max}`, () => {
            ctrl(control).setValue(max + 1);
            expect(ctrl(control).valid).toBeFalse();
            expect(ctrl(control).hasError('max')).toBeTrue();
          });

          it('is valid within range', () => {
            ctrl(control).setValue(valid);
            expect(ctrl(control).valid).toBeTrue();
          });
        });
      });

      it('makes the form invalid when any field is out of range', () => {
        ctrl('max_slope').setValue(50);
        ctrl('min_distance_from_road').setValue(101);
        expect(component.form.valid).toBeFalse();
      });

      it('makes the form valid when all fields are in range', () => {
        ctrl('max_slope').setValue(10);
        ctrl('min_distance_from_road').setValue(50);
        expect(component.form.valid).toBeTrue();
      });
    });

    describe('constraints sent to the scenario state', () => {
      const lastConstraints = (): Constraint[] => {
        const spy = TestBed.inject(NewScenarioState)
          .setConstraints as jasmine.Spy;
        return spy.calls.mostRecent().args[0];
      };

      it('uses a numeric input for distance from roads', () => {
        const input = fixture.debugElement.query(
          By.css('#min_distance_from_road')
        ).nativeElement as HTMLInputElement;

        expect(input.type).toBe('number');
      });

      it('sends the distance from roads threshold', (done) => {
        component.form.get('min_distance_from_road')!.setValue(5);

        setTimeout(() => {
          expect(lastConstraints()).toEqual([
            { datalayer: 2, operator: 'lte', value: '5' },
          ]);
          done();
        }, 400);
      });

      it('sends no threshold when the value is not a number', (done) => {
        component.form
          .get('min_distance_from_road')!
          .setValue('.' as unknown as number);

        setTimeout(() => {
          expect(lastConstraints()).toEqual([]);
          done();
        }, 400);
      });
    });
  });
});
