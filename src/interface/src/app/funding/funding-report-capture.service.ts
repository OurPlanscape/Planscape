import {
  createComponent,
  EnvironmentInjector,
  Injectable,
  Injector,
} from '@angular/core';
import html2canvas from 'html2canvas';
import { Map as MapLibreMap } from 'maplibre-gl';
import { addRequestHeaders } from '@app/maplibre-map/maplibre.helper';
import { AuthService } from '@app/services';
import { FundingReport } from '@app/types';
import { DataLayersStateService } from '@app/data-layers/data-layers.state.service';
import { MapLayerColorLegendComponent } from '@app/maplibre-map/map-layer-color-legend/map-layer-color-legend.component';
import {
  FundingMapConfigState,
  MapViewSnapshot,
} from './funding-map-config-state';
import { FundingAcreageLegendComponent } from './funding-acreage-legend/funding-acreage-legend.component';
import { generateLegendFromReport } from './funding-report/funding-report.helper';

export const canvasToBlob = (
  canvas: HTMLCanvasElement,
  type = 'image/png'
): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('canvas.toBlob failed'))),
      type
    )
  );

export interface MapCaptureOptions {
  width?: number;
  height?: number;
  pixelRatio?: number;
  timeoutMs?: number;
}

/**
 * Shared "turn something on screen into a canvas" primitives.
 * Everything returns an HTMLCanvasElement so callers choose the output:
 * canvas.toDataURL() for jsPDF, canvasToBlob() for zip.
 *
 * Provide this wherever the PDF/zip exporters are provided.
 */
@Injectable()
export class FundingReportCaptureService {
  constructor(
    private authService: AuthService,
    private fundingMapConfigState: FundingMapConfigState,
    private injector: EnvironmentInjector,
    private dataLayerStateService: DataLayersStateService
  ) {}

  /** Renders the snapshot in a hidden, correctly-sized map and returns a copy of its canvas. */
  async captureMap(
    snapshot: MapViewSnapshot,
    opts: MapCaptureOptions = {}
  ): Promise<HTMLCanvasElement> {
    const {
      width = 1600,
      height = 1066,
      pixelRatio = 1,
      timeoutMs = 20000,
    } = opts;

    // Must be attached and sized, or MapLibre falls back to 400x300.
    const container = document.createElement('div');
    Object.assign(container.style, {
      position: 'absolute',
      left: '-9999px',
      top: '0',
      width: `${width}px`,
      height: `${height}px`,
    });
    document.body.appendChild(container);

    const map = new MapLibreMap({
      container,
      preserveDrawingBuffer: true,
      fadeDuration: 0,
      pixelRatio, // verify this option exists in your maplibre-gl version
      style: snapshot.style,
      center: snapshot.center,
      zoom: snapshot.zoom,
      bearing: snapshot.bearing,
      pitch: snapshot.pitch,
      bounds: snapshot.bounds,
      transformRequest: (url, resourceType) =>
        addRequestHeaders(url, resourceType, this.authService.getAuthCookie()),
    });

    try {
      await this.waitForIdle(map, timeoutMs);
      // Copy out before map.remove() destroys the WebGL canvas.
      return this.cloneCanvas(map.getCanvas());
    } finally {
      map.remove(); // releases the WebGL context (browsers cap these at ~16)
      container.remove();
    }
  }

  /** Legend for the currently selected data layer, or null if none is selected. */
  async captureLayerLegend(): Promise<HTMLCanvasElement | null> {
    const canvas = await this.captureComponent(
      MapLayerColorLegendComponent,
      {}
    );
    return canvas.width && canvas.height ? canvas : null;
  }

  async captureSelectionLegend(
    report: FundingReport,
    selectedProjects: number[] | undefined,
    allProjectAreas: Parameters<typeof generateLegendFromReport>[2]
  ): Promise<HTMLCanvasElement> {
    const legendData = generateLegendFromReport(
      report.results,
      selectedProjects ?? [],
      allProjectAreas,
      report.planning_area_acres
    );
    return this.captureComponent(FundingAcreageLegendComponent, { legendData });
  }

  /** Rasterize a DOM element (html2canvas). Slower/less faithful than grabbing a chart canvas directly. */
  captureElement(el: HTMLElement, scale = 2): Promise<HTMLCanvasElement> {
    return html2canvas(el, {
      scale,
      useCORS: true,
      backgroundColor: '#ffffff',
    });
  }

  /** Chart.js canvases are transparent; composite onto white so they look right outside the app. */
  captureChartCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
    return this.cloneCanvas(source, '#ffffff');
  }

  /** Toggles the body class that hides UI chrome while capturing. */
  async withExportMode<T>(fn: () => Promise<T>): Promise<T> {
    // Class name kept so existing CSS keeps working; rename to 'is-exporting' when convenient.
    document.body.classList.add('is-generating-pdf');
    try {
      return await fn();
    } finally {
      document.body.classList.remove('is-generating-pdf');
    }
  }

  async captureComponent<T>(
    component: new (...args: any[]) => T,
    inputs?: Partial<T>,
    cssClasses: string[] = ['pdf-version']
  ): Promise<HTMLCanvasElement> {
    const elementInjector = Injector.create({
      providers: [
        {
          provide: FundingMapConfigState,
          useValue: this.fundingMapConfigState,
        },
        {
          provide: DataLayersStateService,
          useValue: this.dataLayerStateService,
        },
      ],
      parent: this.injector,
    });

    const compRef = createComponent(component, {
      environmentInjector: this.injector,
      elementInjector,
    });
    if (inputs) {
      Object.assign(compRef.instance as object, inputs);
    }

    const element = compRef.location.nativeElement as HTMLElement;
    Object.assign(element.style, {
      position: 'absolute',
      left: '-9000px',
      top: '-9000px',
    });
    cssClasses.forEach((cls) => element.classList.add(cls));
    document.body.appendChild(element);

    try {
      compRef.changeDetectorRef.detectChanges();
      await document.fonts.ready;
      return await html2canvas(element, {
        backgroundColor: null,
        scale: 3,
        windowWidth: 1000,
        windowHeight: 2000,
      });
    } finally {
      element.remove();
      compRef.destroy();
    }
  }

  private waitForIdle(map: MapLibreMap, timeoutMs: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('Map idle timeout')),
        timeoutMs
      );
      // Individual tile errors are often non-fatal: log, don't reject.
      const onError = (e: unknown) => {
        // TODO: log this?
      };
      map.on('error', onError);
      map.once('idle', () => {
        clearTimeout(timer);
        map.off('error', onError);
        resolve();
      });
    });
  }

  private cloneCanvas(
    source: HTMLCanvasElement,
    background?: string
  ): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = source.width;
    out.height = source.height;
    const ctx = out.getContext('2d')!;
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, out.width, out.height);
    }
    ctx.drawImage(source, 0, 0);
    return out;
  }
}
