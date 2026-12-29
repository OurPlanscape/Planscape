import {
  ComponentRef,
  Directive,
  ElementRef,
  inject,
  Input,
  OnDestroy,
  OnInit,
  ViewContainerRef,
} from '@angular/core';
import { MapComponent } from '@maplibre/ngx-maplibre-gl';
import { Map as MapLibreMap } from 'maplibre-gl';
import { Subscription } from 'rxjs';
import { MapSnapshotService } from './map-snapshot.service';
import { MapPlaceholderComponent } from './map-placeholder.component';

const FADE = 'opacity 200ms ease-out';

const COVER = {
  position: 'absolute',
  inset: '0',
  width: '100%',
  height: '100%',
  pointerEvents: 'none',
  zIndex: '1',
  transition: FADE,
};

/**
 * For small maps that start over on every visit: covers the map until it has
 * drawn, with the picture of how it last looked or, the first time, a
 * placeholder.
 */
@Directive({
  selector: 'mgl-map[appMapSnapshot]',
  standalone: true,
})
export class MapSnapshotDirective implements OnInit, OnDestroy {
  private mapComponent = inject(MapComponent);
  private host: HTMLElement = inject(ElementRef).nativeElement;
  private snapshots = inject(MapSnapshotService);
  private viewContainer = inject(ViewContainerRef);

  /** What the map shows: maps with the same key look the same. */
  @Input({ required: true }) appMapSnapshot!: string;

  private cover: HTMLElement | null = null;
  private placeholder?: ComponentRef<MapPlaceholderComponent>;
  private subscription = new Subscription();

  ngOnInit() {
    const snapshot = this.snapshots.get(this.appMapSnapshot);
    this.host.style.position = 'relative';
    this.cover = snapshot ? this.showPicture(snapshot) : this.showPlaceholder();
    this.subscription.add(
      this.mapComponent.mapLoad.subscribe((map) => this.whenDrawn(map))
    );
    // a map that can't draw shouldn't stay covered
    this.subscription.add(
      this.mapComponent.mapError.subscribe(() => this.reveal())
    );
  }

  ngOnDestroy() {
    this.subscription.unsubscribe();
    this.placeholder?.destroy();
  }

  private whenDrawn(map: MapLibreMap) {
    map.once('idle', () => {
      this.keepPicture(map);
      this.reveal();
    });
  }

  private reveal() {
    const cover = this.cover;
    if (!cover) {
      return;
    }
    this.cover = null;
    cover.style.opacity = '0';
    cover.addEventListener('transitionend', () => {
      cover.remove();
      this.placeholder?.destroy();
      this.placeholder = undefined;
    });
  }

  // the canvas only has its pixels while it renders
  private keepPicture(map: MapLibreMap) {
    map.once('render', () => {
      try {
        // lossless, or the labels visibly sharpen when the map takes over
        this.snapshots.set(
          this.appMapSnapshot,
          map.getCanvas().toDataURL('image/png')
        );
      } catch {
        // a tile from elsewhere without CORS makes the canvas unreadable
      }
    });
    map.triggerRepaint();
  }

  private showPicture(src: string): HTMLImageElement {
    const picture = document.createElement('img');
    picture.src = src;
    picture.alt = '';
    Object.assign(picture.style, COVER, { objectFit: 'cover' });
    this.host.appendChild(picture);
    return picture;
  }

  private showPlaceholder(): HTMLElement {
    this.placeholder = this.viewContainer.createComponent(
      MapPlaceholderComponent
    );
    const element: HTMLElement = this.placeholder.location.nativeElement;
    Object.assign(element.style, COVER);
    this.host.appendChild(element);
    return element;
  }
}
