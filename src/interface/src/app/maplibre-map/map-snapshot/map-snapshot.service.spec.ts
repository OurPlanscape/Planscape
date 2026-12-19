import { TestBed } from '@angular/core/testing';
import { MapSnapshotService } from './map-snapshot.service';

describe('MapSnapshotService', () => {
  let service: MapSnapshotService;

  beforeEach(() => {
    service = TestBed.inject(MapSnapshotService);
  });

  it('keeps pictures by key', () => {
    service.set('a', 'data:a');
    expect(service.get('a')).toBe('data:a');
    expect(service.get('b')).toBeNull();
  });

  it('forgets the least recently kept once full', () => {
    for (let i = 0; i < 200; i++) {
      service.set(`map:${i}`, `data:${i}`);
    }
    service.set('map:0', 'data:0 again');
    service.set('map:200', 'data:200');

    expect(service.get('map:1')).toBeNull();
    expect(service.get('map:0')).toBe('data:0 again');
    expect(service.get('map:200')).toBe('data:200');
  });
});
