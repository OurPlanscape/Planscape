import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TreatmentEffectsHomeComponent } from './treatment-effects-home.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute } from '@angular/router';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('TreatmentEffectsHomeComponent', () => {
  let component: TreatmentEffectsHomeComponent;
  let fixture: ComponentFixture<TreatmentEffectsHomeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TreatmentEffectsHomeComponent,
        MatDialogModule,
        MatSnackBarModule,
      ],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: {} } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatmentEffectsHomeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
