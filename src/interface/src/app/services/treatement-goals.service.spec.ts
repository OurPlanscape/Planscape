import { TestBed } from '@angular/core/testing';

import { TreatmentGoalsService } from './treatment-goals.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('TreatmentGoalsService', () => {
  let service: TreatmentGoalsService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(TreatmentGoalsService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
