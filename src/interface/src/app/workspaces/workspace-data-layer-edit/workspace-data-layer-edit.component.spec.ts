import { Component, Input } from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import {
  ControlComponent,
  LayerComponent,
  MapComponent,
} from '@maplibre/ngx-maplibre-gl';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { MockComponents } from 'ng-mocks';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { BreadcrumbService } from '@app/services/breadcrumb.service';
import { AuthService, DataLayersService } from '@services';
import { WorkspaceDataLayersService } from '@services/workspace-data-layers.service';
import { FeatureService } from '@features/feature.service';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { MapConfigService } from '@maplibre-map/map-config.service';
import { MapDataLayerComponent } from '@maplibre-map/map-data-layer/map-data-layer.component';
import { MapLayerColorLegendComponent } from '@maplibre-map/map-layer-color-legend/map-layer-color-legend.component';
import { DataLayer, StyleJson, WorkspaceDataLayerDetail } from '@types';
import { WorkspaceState } from '../workspace.state';
import { WorkspaceDataLayerEditComponent } from './workspace-data-layer-edit.component';

@Component({ selector: 'app-nav-bar', standalone: true, template: '' })
class NavBarStubComponent {
  @Input() area = '';
}

const AUTOMATIC: StyleJson = {
  map_type: 'RAMP',
  no_data: { values: ['nan'], opacity: 0, label: '' },
  entries: [
    { value: 0, color: '#7a0403', opacity: 1, label: '0.0' },
    { value: 50, color: '#30123b', opacity: 1, label: '50.0' },
  ],
};

const CUSTOM: StyleJson = {
  ...AUTOMATIC,
  entries: [
    { value: 0, color: '#ffffff', opacity: 1, label: 'Low' },
    { value: 50, color: '#000000', opacity: 1, label: 'High' },
  ],
};

function detail(
  overrides: Partial<WorkspaceDataLayerDetail> = {}
): WorkspaceDataLayerDetail {
  return {
    id: 5,
    uuid: 'uuid-5',
    name: 'Canopy',
    type: 'RASTER',
    status: 'READY',
    failure_reason: null,
    original_name: 'canopy.tif',
    file_size: 1024,
    created_at: '2026-11-15T12:00:00Z',
    updated_at: '2026-11-15T12:00:00Z',
    created_by: 1,
    creator_name: 'Pablo Lopez',
    description: 'Old description',
    units: '',
    vintage: '2023',
    geographic_coverage: '',
    source_url: '',
    metric_column: 'avg',
    bbox: [-121, 38, -120, 39],
    custom_style: false,
    style: AUTOMATIC,
    default_style: AUTOMATIC,
    ...overrides,
  };
}

describe('WorkspaceDataLayerEditComponent', () => {
  let fixture: ComponentFixture<WorkspaceDataLayerEditComponent>;
  let component: WorkspaceDataLayerEditComponent;
  let service: jasmine.SpyObj<WorkspaceDataLayersService>;
  let dataLayersState: jasmine.SpyObj<DataLayersStateService>;
  let dataLayersService: jasmine.SpyObj<DataLayersService>;
  let updated$: Subject<WorkspaceDataLayerDetail>;
  let workspace$: BehaviorSubject<any>;
  const layer = {
    id: 5,
    name: 'Canopy',
    info: { stats: [{ min: 0, max: 50 }] },
  } as unknown as DataLayer;

  beforeEach(async () => {
    updated$ = new Subject();
    service = jasmine.createSpyObj('WorkspaceDataLayersService', [
      'getDataLayer',
      'updateDataLayer',
    ]);
    service.getDataLayer.and.returnValue(of(detail()));
    service.updateDataLayer.and.returnValue(updated$);
    dataLayersService = jasmine.createSpyObj('DataLayersService', [
      'getDataLayerById',
    ]);
    dataLayersService.getDataLayerById.and.returnValue(of(layer));
    dataLayersState = jasmine.createSpyObj('DataLayersStateService', [
      'selectDataLayer',
      'previewStyle',
    ]);
    workspace$ = new BehaviorSubject({
      id: 7,
      name: 'North Fork',
      permissions: ['add_datalayer'],
    });

    await TestBed.configureTestingModule({
      imports: [WorkspaceDataLayerEditComponent, NoopAnimationsModule],
      providers: [
        { provide: WorkspaceDataLayersService, useValue: service },
        { provide: DataLayersService, useValue: dataLayersService },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: { workspaceId: 7 },
              paramMap: convertToParamMap({ dataLayerId: '5' }),
            },
          },
        },
        {
          provide: WorkspaceState,
          useValue: {
            currentWorkspace$: workspace$,
            isWorkspaceLoading$: of(false),
            workspaceNotFound$: of(false),
          },
        },
        { provide: FeatureService, useValue: { isFeatureEnabled: () => true } },
        { provide: AuthService, useValue: { getAuthCookie: () => '' } },
        {
          provide: BreadcrumbService,
          useValue: jasmine.createSpyObj('BreadcrumbService', [
            'updateBreadCrumb',
          ]),
        },
        {
          provide: Router,
          useValue: jasmine.createSpyObj('Router', ['navigate']),
        },
      ],
    })
      .overrideComponent(WorkspaceDataLayerEditComponent, {
        remove: {
          imports: [
            NavBarComponent,
            MapComponent,
            LayerComponent,
            ControlComponent,
            MapDataLayerComponent,
            MapLayerColorLegendComponent,
          ],
          providers: [DataLayersStateService, MapConfigService],
        },
        add: {
          imports: [
            NavBarStubComponent,
            ...MockComponents(
              MapComponent,
              LayerComponent,
              ControlComponent,
              MapLayerColorLegendComponent
            ),
          ],
          providers: [
            { provide: DataLayersStateService, useValue: dataLayersState },
            { provide: MapConfigService, useValue: { initialize: () => {} } },
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(WorkspaceDataLayerEditComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const text = () => fixture.nativeElement.textContent as string;

  it('loads the layer into the form', () => {
    expect(service.getDataLayer).toHaveBeenCalledWith(7, 5);
    expect(component.form.getRawValue()).toEqual({
      name: 'Canopy',
      description: 'Old description',
      units: '',
      vintage: '2023',
      geographic_coverage: '',
      source_url: '',
      metric_column: 'avg',
    });
    expect(component.form.pristine).toBeTrue();
  });

  it('previews the layer on the map', () => {
    expect(dataLayersService.getDataLayerById).toHaveBeenCalledWith(5);
    expect(dataLayersState.selectDataLayer).toHaveBeenCalledWith(layer);
    expect(fixture.nativeElement.querySelector('mgl-map')).toBeTruthy();
  });

  it('points the breadcrumb back to the list', () => {
    expect(
      TestBed.inject(BreadcrumbService).updateBreadCrumb
    ).toHaveBeenCalledWith({
      label: 'Manage Data Layers',
      backUrl: '/workspace/7/datalayers',
    });
  });

  describe('leaving the page', () => {
    let dialog: jasmine.Spy;
    let closed$: Subject<boolean>;

    beforeEach(() => {
      closed$ = new Subject();
      dialog = spyOn(
        fixture.debugElement.injector.get(MatDialog),
        'open'
      ).and.returnValue({ afterClosed: () => closed$ } as any);
    });

    const leave = () => {
      const result = component.canDeactivate();
      let allowed: boolean | undefined;
      if (typeof result === 'boolean') {
        allowed = result;
      } else {
        result.subscribe((value) => (allowed = value));
      }
      return () => allowed;
    };

    it('leaves without asking when nothing changed', () => {
      expect(leave()()).toBeTrue();
      expect(dialog).not.toHaveBeenCalled();
    });

    it('asks before discarding unsaved changes', () => {
      component.form.patchValue({ units: 'Percent' });
      const allowed = leave();

      expect(dialog).toHaveBeenCalled();
      closed$.next(false);
      expect(allowed()).toBeTrue();
    });

    it('stays when the user chooses to', () => {
      component.form.patchValue({ units: 'Percent' });
      const allowed = leave();

      closed$.next(true);
      expect(allowed()).toBeFalse();
    });
  });

  it('saves only the fields that changed, trimmed', () => {
    component.form.patchValue({ units: ' Percent ', vintage: '2023' });
    component.form.markAsDirty();
    component.save();

    expect(service.updateDataLayer).toHaveBeenCalledWith(7, 5, {
      units: 'Percent',
    });
  });

  it('refreshes the form and preview after saving', () => {
    const snackBar = spyOn(
      fixture.debugElement.injector.get(MatSnackBar),
      'open'
    );
    component.form.patchValue({ units: 'Percent' });
    component.form.markAsDirty();
    component.save();
    dataLayersState.selectDataLayer.calls.reset();

    updated$.next(detail({ units: 'Percent' }));

    expect(component.saving).toBeFalse();
    expect(component.form.pristine).toBeTrue();
    expect(component.form.controls.units.value).toBe('Percent');
    expect(dataLayersState.selectDataLayer).toHaveBeenCalled();
    expect(snackBar).toHaveBeenCalled();
  });

  it('saves the stand metric calculation when it changes', () => {
    component.form.patchValue({ metric_column: 'majority' });
    component.save();

    expect(service.updateDataLayer).toHaveBeenCalledWith(7, 5, {
      metric_column: 'majority',
    });
  });

  it('saves even when nothing changed', () => {
    component.save();

    expect(service.updateDataLayer).toHaveBeenCalledWith(7, 5, {});
  });

  it('shows the field error from the API', () => {
    component.form.patchValue({ name: 'Taken' });
    component.form.markAsDirty();
    component.save();
    updated$.error(
      new HttpErrorResponse({
        status: 400,
        error: { errors: { name: ['A data layer with this name exists.'] } },
      })
    );
    fixture.detectChanges();

    expect(component.saving).toBeFalse();
    expect(text()).toContain('A data layer with this name exists.');
  });

  it('rejects source links that are not http(s)', () => {
    component.form.patchValue({ source_url: 'javascript:alert(1)' });
    expect(component.form.invalid).toBeTrue();

    component.form.patchValue({ source_url: 'https://example.org' });
    expect(component.form.valid).toBeTrue();
  });

  it('offers only Save on the details tab', () => {
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.form-actions button'
      ) as NodeListOf<HTMLButtonElement>
    ).map((b) => b.textContent?.trim());

    expect(labels).toEqual(['Save']);
  });

  it('does not offer the form for layers that are not ready', () => {
    service.getDataLayer.and.returnValue(of(detail({ status: 'PROCESSING' })));
    component.load();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(text()).toContain("This layer isn't ready yet");
  });

  it('shows not found for a missing layer', () => {
    service.getDataLayer.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 404 }))
    );
    component.load();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('main')).toBeNull();
    expect(text()).toContain('not found');
  });

  it('offers a retry when loading fails', () => {
    service.getDataLayer.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 500 }))
    );
    component.load();
    fixture.detectChanges();

    expect(text()).toContain("We couldn't load this data layer");
  });

  it('is hidden without permission', () => {
    workspace$.next({ id: 7, name: 'North Fork', permissions: [] });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('main')).toBeNull();
  });

  describe('style', () => {
    // the preview debounce must start on the fake clock
    function createOnFakeClock() {
      fixture.destroy();
      fixture = TestBed.createComponent(WorkspaceDataLayerEditComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();
      tick(250);
      dataLayersState.previewStyle.calls.reset();
    }

    const resetButton = (): HTMLButtonElement | undefined =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          '.form-actions button'
        ) as NodeListOf<HTMLButtonElement>
      ).find((b) => b.textContent?.trim() === 'Reset To Default');

    it('fills the style editor from the layer', () => {
      expect(component.styleForm.controls.entries.enabled).toBeTrue();
      expect(component.styleForm.getRawValue().entries.length).toBe(2);
      expect(component.range).toEqual({ min: 0, max: 50 });
    });

    it('does not send the style when it was not touched', () => {
      component.form.patchValue({ units: 'Percent' });
      component.form.markAsDirty();
      component.save();

      expect(service.updateDataLayer).toHaveBeenCalledWith(7, 5, {
        units: 'Percent',
      });
    });

    it('sends the custom style once edited', () => {
      component.styleForm.controls.entries
        .at(0)
        .controls.color.setValue('#123456');
      component.styleForm.markAsDirty();
      component.save();

      expect(service.updateDataLayer).toHaveBeenCalledWith(7, 5, {
        style: {
          map_type: 'RAMP',
          entries: [
            { value: 0, color: '#123456', label: '0.0' },
            { value: 50, color: '#30123b', label: '50.0' },
          ],
        },
      });
    });

    it('sends null to drop a custom style', () => {
      service.getDataLayer.and.returnValue(
        of(detail({ custom_style: true, style: CUSTOM }))
      );
      component.load();
      component.resetStyle();
      component.save();

      expect(service.updateDataLayer).toHaveBeenCalledWith(7, 5, {
        style: null,
      });
    });

    it('cannot save an invalid custom style', () => {
      component.styleForm.controls.entries.at(1).controls.value.setValue(-1);
      component.styleForm.markAsDirty();
      component.save();

      expect(service.updateDataLayer).not.toHaveBeenCalled();
    });

    it('previews the draft on the map while editing', fakeAsync(() => {
      createOnFakeClock();
      component.styleForm.controls.entries
        .at(0)
        .controls.color.setValue('#123456');
      component.styleForm.markAsDirty();
      component.styleForm.updateValueAndValidity();
      tick(250);

      const draft = dataLayersState.previewStyle.calls.mostRecent()
        .args[0] as StyleJson;
      expect(draft.entries[0].color).toBe('#123456');
      expect(draft.no_data).toEqual(AUTOMATIC.no_data);
    }));

    it('previews the automatic style after a reset to defaults', fakeAsync(() => {
      service.getDataLayer.and.returnValue(
        of(detail({ custom_style: true, style: CUSTOM }))
      );
      createOnFakeClock();
      component.resetStyle();
      tick(250);

      expect(dataLayersState.previewStyle).toHaveBeenCalledWith(AUTOMATIC);
    }));

    it('resets a custom style to the defaults from the style tab', () => {
      service.getDataLayer.and.returnValue(
        of(detail({ custom_style: true, style: CUSTOM }))
      );
      component.load();
      component.selectTab('style');
      fixture.detectChanges();

      resetButton()!.click();
      fixture.detectChanges();

      expect(component.styleForm.getRawValue().entries[0].color).toBe(
        '#7a0403'
      );
      expect(component.styleForm.dirty).toBeTrue();
    });

    it('switches between the details and style tabs', () => {
      component.selectTab('style');
      fixture.detectChanges();

      expect(
        fixture.nativeElement.querySelector('app-upload-style-editor')
      ).toBeTruthy();
      expect(fixture.nativeElement.querySelector('#layerName')).toBeNull();
    });
  });
});
