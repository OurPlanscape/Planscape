import { Component, EventEmitter } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MapComponent } from '@maplibre/ngx-maplibre-gl';
import { MapSnapshotDirective } from './map-snapshot.directive';
import { MapSnapshotService } from './map-snapshot.service';

@Component({
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'mgl-map',
  standalone: true,
  template: '',
  providers: [{ provide: MapComponent, useExisting: MapStubComponent }],
})
class MapStubComponent {
  mapLoad = new EventEmitter<unknown>();
  mapError = new EventEmitter<unknown>();
}

@Component({
  standalone: true,
  imports: [MapStubComponent, MapSnapshotDirective],
  template: `<mgl-map appMapSnapshot="card:1"></mgl-map>`,
})
class HostComponent {}

function fakeMap() {
  const handlers: Record<string, () => void> = {};
  return {
    once: (event: string, handler: () => void) => (handlers[event] = handler),
    fire: (event: string) => handlers[event]?.(),
    triggerRepaint: () => handlers['render']?.(),
    getCanvas: () => ({ toDataURL: () => 'data:drawn' }),
  };
}

describe('MapSnapshotDirective', () => {
  let fixture: ComponentFixture<HostComponent>;
  let snapshots: MapSnapshotService;

  const host = () =>
    fixture.nativeElement.querySelector('mgl-map') as HTMLElement;
  const picture = () =>
    host().querySelector(':scope > img') as HTMLImageElement | null;
  const placeholder = () =>
    host().querySelector(':scope > app-map-placeholder') as HTMLElement | null;
  const map = () =>
    fixture.debugElement.children[0].injector.get(MapStubComponent);

  function create() {
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  }

  beforeEach(() => {
    snapshots = TestBed.inject(MapSnapshotService);
  });

  describe('the first time', () => {
    beforeEach(create);

    it('shows a placeholder until the map is drawn', () => {
      expect(placeholder()).not.toBeNull();
      expect(placeholder()?.querySelector('mat-spinner')).not.toBeNull();
      expect(picture()).toBeNull();

      const m = fakeMap();
      map().mapLoad.emit(m);
      m.fire('idle');

      expect(placeholder()?.style.opacity).toBe('0');
      placeholder()!.dispatchEvent(new Event('transitionend'));
      expect(placeholder()).toBeNull();
    });

    it('keeps a picture of the drawn map', () => {
      const m = fakeMap();
      map().mapLoad.emit(m);
      m.fire('idle');

      expect(snapshots.get('card:1')).toBe('data:drawn');
    });

    it('shows a map that fails to draw', () => {
      map().mapError.emit(new Error('503'));
      expect(placeholder()?.style.opacity).toBe('0');
    });
  });

  describe('with a picture of the map', () => {
    beforeEach(() => {
      snapshots.set('card:1', 'data:before');
      create();
    });

    it('shows the picture over the map until it is drawn', () => {
      expect(picture()?.getAttribute('src')).toBe('data:before');
      expect(placeholder()).toBeNull();

      const m = fakeMap();
      map().mapLoad.emit(m);
      m.fire('idle');

      expect(picture()?.style.opacity).toBe('0');
      picture()!.dispatchEvent(new Event('transitionend'));
      expect(picture()).toBeNull();
    });
  });
});
