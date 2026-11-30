import { Component, OnInit } from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  flushMicrotasks,
  TestBed,
} from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BaseLayersComponent } from '@base-layers/base-layers/base-layers.component';
import { MapTabsComponent } from '@explore/map-tabs/map-tabs.component';
import { SidebarTabs } from '@explore/sidebar-tabs';
import { MockComponents } from 'ng-mocks';
import { ExploreSidebarComponent } from './explore-sidebar.component';
import { MultiMapConfigState } from '@maplibre-map/multi-map-config.state';
import { DataLayersRegistryService } from '@explore/data-layers-registry';
import {
  BrowseSelection,
  DataLayersStateService,
} from '@data-layers/data-layers.state.service';
import { BehaviorSubject, EMPTY, of, Subject } from 'rxjs';
import { WorkspaceState } from '@app/workspaces/workspace.state';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { UploadDataModalComponent } from '@data-layers/upload-data-modal/upload-data-modal.component';
import { FEATURES_JSON } from '@features/features-config';
import { FeaturesModule } from '@features/features.module';
import { provideRouter, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { UploadDataLayerComponent } from '@data-layers/upload-data-layer/upload-data-layer.component';

describe('ExploreSidebarComponent', () => {
  let component: ExploreSidebarComponent;
  let fixture: ComponentFixture<ExploreSidebarComponent>;
  let selection$: BehaviorSubject<BrowseSelection | null>;
  let dataLayersState: jasmine.SpyObj<DataLayersStateService>;
  let dataUploadEnabled = false;
  let frontendUploadEnabled = false;
  let workspacePermissions = ['view_workspace', 'add_datalayer'];
  let dialog: jasmine.SpyObj<MatDialog>;
  let afterClosed$: Subject<unknown>;

  beforeEach(async () => {
    selection$ = new BehaviorSubject<BrowseSelection | null>(null);
    afterClosed$ = new Subject<unknown>();
    dataLayersState = jasmine.createSpyObj<DataLayersStateService>(
      'DataLayersStateService',
      ['goBackToSearchResults'],
      { selection$ }
    );
    const registry = new DataLayersRegistryService();
    registry.set(1, dataLayersState);
    dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);
    dialog.open.and.returnValue({
      afterClosed: () => afterClosed$,
    } as unknown as MatDialogRef<unknown>);

    await TestBed.configureTestingModule({
      imports: [ExploreSidebarComponent],
      providers: [
        provideRouter([]),
        {
          provide: MultiMapConfigState,
          useValue: { selectedMapId$: new BehaviorSubject(1) },
        },
        { provide: DataLayersRegistryService, useValue: registry },
        {
          provide: WorkspaceState,
          useValue: {
            currentWorkspace$: of({ id: 7, permissions: workspacePermissions }),
          },
        },
        { provide: MatDialog, useValue: dialog },
      ],
    })
      .overrideProvider(FEATURES_JSON, {
        useValue: {
          DATA_UPLOAD: dataUploadEnabled,
          FRONTEND_UPLOAD: frontendUploadEnabled,
        },
      })
      .overrideComponent(ExploreSidebarComponent, {
        remove: {
          imports: [MapTabsComponent, BaseLayersComponent, FeaturesModule],
        },
        add: {
          imports: [
            ...MockComponents(MapTabsComponent, BaseLayersComponent),
            FeaturesModule,
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ExploreSidebarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('shows the data layers panel by default', () => {
    expect(fixture.debugElement.query(By.css('app-map-tabs'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('app-base-layers'))).toBeNull();
    expect(
      fixture.debugElement.query(By.css('.panel-header h4')).nativeElement
        .textContent
    ).toContain('Data Layers');
  });

  it('shows the base layers panel when that tab is selected', () => {
    fixture.componentRef.setInput('selectedTab', SidebarTabs.BASE_LAYERS);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('app-base-layers'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('app-map-tabs'))).toBeNull();
  });

  it('hides the panel and keeps the rail when collapsed', () => {
    fixture.componentRef.setInput('expanded', false);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.panel'))).toBeNull();
    expect(
      fixture.debugElement.query(By.css('app-sidebar-icon-rail'))
    ).toBeTruthy();
  });

  it('switches tab when a different rail item is picked', () => {
    spyOn(component.selectedTabChange, 'emit');
    component.selectItem(component.railItems[1]);

    expect(component.selectedTabChange.emit).toHaveBeenCalledWith(
      SidebarTabs.BASE_LAYERS
    );
  });

  it('stays open when the active rail item is picked again', () => {
    spyOn(component.expandedChange, 'emit');
    spyOn(component.selectedTabChange, 'emit');
    component.selectItem(component.railItems[0]);

    expect(component.expandedChange.emit).not.toHaveBeenCalled();
    expect(component.selectedTabChange.emit).not.toHaveBeenCalled();
  });

  it('expands when a rail item is picked while collapsed', () => {
    fixture.componentRef.setInput('expanded', false);
    spyOn(component.expandedChange, 'emit');
    component.selectItem(component.railItems[0]);

    expect(component.expandedChange.emit).toHaveBeenCalledWith(true);
  });

  it('switches to the favorites panel when that rail item is picked', () => {
    spyOn(component.selectedTabChange, 'emit');
    component.selectItem(component.railItems[2]);

    expect(component.selectedTabChange.emit).toHaveBeenCalledWith(
      SidebarTabs.FAVORITES
    );
  });

  it('shows the favorites panel when that tab is selected', () => {
    fixture.componentRef.setInput('selectedTab', SidebarTabs.FAVORITES);
    fixture.detectChanges();

    const panels = fixture.debugElement.queryAll(By.css('app-map-tabs'));

    expect(panels.length).toBe(1);
    expect(panels[0].attributes['panel']).toBe('favorites');
  });

  const railIcons = () =>
    fixture.debugElement
      .queryAll(By.css('.rail-button mat-icon'))
      .map((icon) => icon.nativeElement.textContent.trim());

  const uploadButton = () =>
    fixture.debugElement.query(By.css('.upload-button'));

  it('hides upload without DATA_UPLOAD', () => {
    expect(uploadButton()).toBeNull();
    expect(railIcons()).not.toContain('drive_folder_upload');
  });

  describe('with DATA_UPLOAD', () => {
    beforeAll(() => (dataUploadEnabled = true));
    afterAll(() => (dataUploadEnabled = false));

    it('shows the upload CTA at the top of the rail', () => {
      const rail: HTMLElement = fixture.nativeElement.querySelector(
        'app-sidebar-icon-rail'
      );
      expect(rail.firstElementChild).toBe(uploadButton().nativeElement);
    });

    it('opens the upload modal from the CTA', () => {
      uploadButton().nativeElement.click();

      expect(dialog.open).toHaveBeenCalledWith(UploadDataModalComponent, {
        restoreFocus: false,
      });
    });

    it('moves focus off the CTA while the modal is open and back on close', () => {
      const button: HTMLElement = uploadButton().nativeElement;
      button.focus();
      button.click();

      expect(document.activeElement).not.toBe(button);

      afterClosed$.next(undefined);

      expect(document.activeElement).toBe(button);
    });

    describe('with FRONTEND_UPLOAD', () => {
      beforeAll(() => (frontendUploadEnabled = true));
      afterAll(() => (frontendUploadEnabled = false));

      it('opens the in-app upload dialog and goes to the data layers page after', () => {
        const notice = spyOn(
          fixture.debugElement.injector.get(MatSnackBar),
          'open'
        );
        const navigate = spyOn(TestBed.inject(Router), 'navigate');

        uploadButton().nativeElement.click();
        afterClosed$.next({ id: 5, name: 'Canopy' });

        expect(dialog.open).toHaveBeenCalledWith(UploadDataLayerComponent, {
          data: { workspaceId: 7 },
          restoreFocus: false,
        });
        expect(navigate).toHaveBeenCalledWith(['/workspace', 7, 'datalayers']);
        expect(notice).toHaveBeenCalledWith(
          jasmine.stringContaining('"Canopy" uploaded'),
          'Dismiss',
          jasmine.anything()
        );
      });

      it('stays put and refocuses the CTA when the dialog is dismissed', () => {
        const notice = spyOn(
          fixture.debugElement.injector.get(MatSnackBar),
          'open'
        );
        const navigate = spyOn(TestBed.inject(Router), 'navigate');
        const button: HTMLElement = uploadButton().nativeElement;
        button.focus();

        button.click();
        afterClosed$.next(undefined);

        expect(notice).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(button);
      });
    });

    describe('for a workspace viewer', () => {
      beforeAll(() => (workspacePermissions = ['view_workspace']));
      afterAll(
        () => (workspacePermissions = ['view_workspace', 'add_datalayer'])
      );

      it('hides the upload CTA', () => {
        expect(uploadButton()).toBeNull();
      });
    });

    it('shows the uploaded item', () => {
      expect(railIcons()).toEqual([
        'category',
        'layers',
        'drive_folder_upload',
        'star',
      ]);
    });

    it('switches to the uploaded panel when that rail item is picked', () => {
      spyOn(component.selectedTabChange, 'emit');
      fixture.debugElement
        .queryAll(By.css('.rail-button'))[2]
        .nativeElement.click();

      expect(component.selectedTabChange.emit).toHaveBeenCalledWith(
        SidebarTabs.UPLOADED
      );
    });

    it('titles the uploaded panel', () => {
      fixture.componentRef.setInput('selectedTab', SidebarTabs.UPLOADED);
      fixture.detectChanges();

      expect(
        fixture.debugElement.query(By.css('.panel-header h4')).nativeElement
          .textContent
      ).toContain('Uploaded Data Layers');
    });

    it('shows the uploaded panel when that tab is selected', () => {
      fixture.componentRef.setInput('selectedTab', SidebarTabs.UPLOADED);
      fixture.detectChanges();

      const panels = fixture.debugElement.queryAll(By.css('app-map-tabs'));
      expect(panels.length).toBe(1);
      expect(panels[0].attributes['panel']).toBe('uploaded');
    });

    it('goes back to the datasets from the header arrow', fakeAsync(() => {
      fixture.componentRef.setInput('selectedTab', SidebarTabs.UPLOADED);
      selection$.next({ type: 'dataset', id: 10, name: 'My uploads' });
      flushMicrotasks();
      fixture.detectChanges();

      expect(
        fixture.debugElement.query(By.css('.panel-header h4')).nativeElement
          .textContent
      ).toContain('My uploads');
      fixture.debugElement
        .query(By.css('.panel-header .back-button'))
        .nativeElement.click();

      expect(dataLayersState.goBackToSearchResults).toHaveBeenCalled();
    }));
  });

  describe('when a category is open in the data layers panel', () => {
    beforeEach(fakeAsync(() => {
      selection$.next({ type: 'category', id: 20, name: 'Air Quality' });
      flushMicrotasks();
      fixture.detectChanges();
    }));

    it('shows the category name in the header', () => {
      expect(
        fixture.debugElement.query(By.css('.panel-header h4')).nativeElement
          .textContent
      ).toContain('Air Quality');
    });

    it('goes back to the list from the header arrow', () => {
      fixture.debugElement
        .query(By.css('.panel-header .back-button'))
        .nativeElement.click();

      expect(dataLayersState.goBackToSearchResults).toHaveBeenCalled();
    });

    it('keeps the panel title on the base layers tab', () => {
      fixture.componentRef.setInput('selectedTab', SidebarTabs.BASE_LAYERS);
      fixture.detectChanges();

      expect(
        fixture.debugElement.query(By.css('.panel-header h4')).nativeElement
          .textContent
      ).toContain('Base Layers');
      expect(
        fixture.debugElement.query(By.css('.panel-header .back-button'))
      ).toBeNull();
    });
  });
});

// Stands in for a synced map: registers its data layers state and restores
// the stored selection on init, after the sidebar header has been checked.
@Component({
  selector: 'app-restoring-map',
  standalone: true,
  template: '',
})
class RestoringMapComponent implements OnInit {
  constructor(private registry: DataLayersRegistryService) {}

  ngOnInit() {
    const selection$ = new BehaviorSubject<BrowseSelection | null>(null);
    this.registry.set(1, { selection$ } as unknown as DataLayersStateService);
    selection$.next({ type: 'category', id: 5, name: 'Fire-Adapted' });
  }
}

@Component({
  selector: 'app-restoring-maps',
  imports: [RestoringMapComponent],
  template: '<app-restoring-map></app-restoring-map>',
})
class RestoringMapsComponent {}

@Component({
  imports: [ExploreSidebarComponent, RestoringMapsComponent],
  template: `
    <app-explore-sidebar></app-explore-sidebar>
    <app-restoring-maps></app-restoring-maps>
  `,
})
class ExploreHostComponent {}

describe('ExploreSidebarComponent with a map restored after it', () => {
  let fixture: ComponentFixture<ExploreHostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ExploreHostComponent],
      providers: [
        {
          provide: MultiMapConfigState,
          useValue: { selectedMapId$: new BehaviorSubject(1) },
        },
        { provide: WorkspaceState, useValue: { currentWorkspace$: EMPTY } },
        { provide: MatDialog, useValue: {} },
      ],
    })
      .overrideComponent(ExploreSidebarComponent, {
        remove: { imports: [MapTabsComponent, BaseLayersComponent] },
        add: {
          imports: MockComponents(MapTabsComponent, BaseLayersComponent),
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ExploreHostComponent);
  });

  it('shows the restored category without changing the header mid-check', fakeAsync(() => {
    expect(() => fixture.detectChanges()).not.toThrow();

    flushMicrotasks();
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('.panel-header h4')).nativeElement
        .textContent
    ).toContain('Fire-Adapted');
  }));
});
