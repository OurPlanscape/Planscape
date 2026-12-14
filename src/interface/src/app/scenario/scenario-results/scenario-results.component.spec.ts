import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ScenarioResultsComponent } from './scenario-results.component';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FileSaverService, ScenarioService } from '@services';
import { MockProvider } from 'ng-mocks';
import { of } from 'rxjs';
import { FeaturesModule } from '@features/features.module';
import { ProjectAreasComponent } from '@plan/project-areas/project-areas.component';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { CurrencyPipe } from '@angular/common';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('ScenarioResultsComponent', () => {
  let component: ScenarioResultsComponent;
  let fixture: ComponentFixture<ScenarioResultsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [
        BrowserAnimationsModule,
        ScenarioResultsComponent,
        FeaturesModule,
        ProjectAreasComponent,
      ],
      providers: [
        MockProvider(CurrencyPipe),
        MockProvider(ScenarioService, {
          downloadCsvData: () => of(true),
          downloadShapeFiles: () => of(true),
        }),
        MockProvider(FileSaverService),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioResultsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('scenarioId', 1234);
    fixture.componentRef.setInput('scenarioName', 'A\\great.scenario/result');

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
