import {
  createComponent,
  EnvironmentInjector,
  Injectable,
  Injector,
  inject,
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
      (b) =>
        b ? resolve(b) : reject(new Error('Failed to create canvas element')),
      type
    )
  );

export class ReportExportException extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MapRenderError';
  }
}

export interface MapCaptureOptions {
  width?: number;
  height?: number;
  pixelRatio?: number;
  timeoutMs?: number;
}

/**
 * This class handles the capture of various elements for PDF and export
 */
@Injectable()
export class FundingReportCaptureService {
  private authService = inject(AuthService);
  private fundingMapConfigState = inject(FundingMapConfigState);
  private injector = inject(EnvironmentInjector);
  private dataLayerStateService = inject(DataLayersStateService);

  private static readonly MAP_WIDTH = 1600;
  private static readonly MAP_HEIGHT = 1066;
  private static readonly PIXEL_RATIO = 1;
  private static readonly TIMEOUT_MS = 20000;

  /** Renders the snapshot in a hidden, resized map and returns a copy of its canvas. */
  async captureMap(
    snapshot: MapViewSnapshot,
    opts: MapCaptureOptions = {}
  ): Promise<HTMLCanvasElement> {
    //get constants for opts
    const { MAP_WIDTH, MAP_HEIGHT, PIXEL_RATIO, TIMEOUT_MS } =
      FundingReportCaptureService;

    const {
      width = MAP_WIDTH,
      height = MAP_HEIGHT,
      pixelRatio = PIXEL_RATIO,
      timeoutMs = TIMEOUT_MS,
    } = opts;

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
      canvasContextAttributes: { preserveDrawingBuffer: true },
      fadeDuration: 0,
      pixelRatio,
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
      return this.cloneCanvas(map.getCanvas());
    } finally {
      map.remove(); // releases the map context
      container.remove();
    }
  }

  /** Legend for the currently selected data layers, if any are selected. */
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

  // Rasterize DOM element
  captureElement(el: HTMLElement, scale = 2): Promise<HTMLCanvasElement> {
    return html2canvas(el, {
      scale,
      useCORS: true,
      backgroundColor: '#ffffff',
    });
  }

  captureChartCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
    // sets white background for export
    return this.cloneCanvas(source, '#ffffff');
  }

  /** Toggles the class that hides UI while capturing. */
  async withExportMode<T>(fn: () => Promise<T>): Promise<T> {
    document.body.classList.add('is-exporting');
    try {
      return await fn();
    } finally {
      document.body.classList.remove('is-exporting');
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
      const onError = (e: Error) => {
        throw new ReportExportException(e.message);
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
