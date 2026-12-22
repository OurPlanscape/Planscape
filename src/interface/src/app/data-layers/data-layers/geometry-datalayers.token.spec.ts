import { TestBed } from '@angular/core/testing';
import {
  provideDataOrganizationGeometry,
  USE_GEOMETRY,
} from './geometry-datalayers.token';

describe('provideDataOrganizationGeometry', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideDataOrganizationGeometry()],
    });
  });

  it('sends geometry', () => {
    expect(TestBed.inject(USE_GEOMETRY)).toBeTrue();
  });
});
