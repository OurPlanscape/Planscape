import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FundingReportFooterComponent } from './funding-report-footer.component';
import { ActivatedRoute } from '@angular/router';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('FundingReportFooterComponent', () => {
  let component: FundingReportFooterComponent;
  let fixture: ComponentFixture<FundingReportFooterComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FundingReportFooterComponent, MatSnackBarModule],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: {} } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FundingReportFooterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
