import { Injectable, inject } from '@angular/core';
import JSZip from 'jszip';
import { Chart } from 'chart.js';
import { firstValueFrom } from 'rxjs';
import { FundingReport } from '@app/types';
import { FundingMapConfigState } from './funding-map-config-state';
import {
  canvasToBlob,
  FundingReportCaptureService,
} from './funding-report-capture.service';

/**
 * Bundles the report's visual assets (map, legends, cards, individual charts)
 * into a zip and intiates a download.
 */
@Injectable()
export class FundingReportToZipService {
  private fundingMapConfigState = inject(FundingMapConfigState);
  private capture = inject(FundingReportCaptureService);

  async exportZip(
    element: HTMLElement,
    isPreview: boolean,
    report: FundingReport,
    selectedProjects?: number[],
    onProgress?: (done: number, total: number) => void
  ): Promise<void> {
    const zip = new JSZip();
    const snapshot = this.fundingMapConfigState.getViewSnapshot();
    const allProjectAreas = await firstValueFrom(
      this.fundingMapConfigState.allProjectAreas$
    );
    this.fundingMapConfigState.setFundingLegendVisibility(true);

    const cards = Array.from(
      element.querySelectorAll<HTMLElement>('.report-section')
    ).slice(isPreview ? 1 : 0);

    const total = (snapshot ? 1 : 0) + 2 + cards.length;
    let done = 0;
    const tick = () => onProgress?.(++done, total);

    // This uses a WebGL context
    if (snapshot) {
      zip.file(
        'maps/map.png',
        await canvasToBlob(await this.capture.captureMap(snapshot))
      );
      tick();
    }

    const layerLegend = await this.capture.captureLayerLegend();
    if (layerLegend) {
      zip.file('legends/layer-legend.png', await canvasToBlob(layerLegend));
    }
    tick();

    zip.file(
      'legends/selection-legend.png',
      await canvasToBlob(
        await this.capture.captureSelectionLegend(
          report,
          selectedProjects,
          allProjectAreas
        )
      )
    );
    tick();

    await this.capture.withExportMode(async () => {
      const usedSections = new Set<string>();
      const usedCharts = new Set<string>(); // charts/ is a separate folder, so separate names

      for (const [i, card] of cards.entries()) {
        const name = this.uniqueName(this.cardName(card, i), usedSections);

        // capture the surrounding chart element, with title and subtitle
        const wrappers = Array.from(
          card.querySelectorAll<HTMLElement>('.chart-w-label')
        );
        for (const [j, wrapper] of wrappers.entries()) {
          const raw =
            wrapper.dataset['exportName'] ||
            wrapper.id ||
            wrapper.querySelector('h5')?.textContent?.trim() ||
            `${name}-chart-${j + 1}`;
          const chartName = this.uniqueName(
            this.slugify(raw, `${name}-chart-${j + 1}`),
            usedCharts
          );
          zip.file(
            `charts/${chartName}.png`,
            await canvasToBlob(await this.capture.captureElement(wrapper, 3))
          );
        }

        // then also capture any other charts without a title...
        const bareCharts = Array.from(card.querySelectorAll('canvas')).filter(
          (c) => Chart.getChart(c) && !c.closest('.chart-w-label')
        );
        for (const [j, canvas] of bareCharts.entries()) {
          const suffix = bareCharts.length > 1 ? `-${j + 1}` : '';
          const chartName = this.uniqueName(`${name}${suffix}`, usedCharts);
          zip.file(
            `charts/${chartName}.png`,
            await canvasToBlob(this.capture.captureChartCanvas(canvas))
          );
        }
        zip.file(
          `sections/${name}.png`,
          await canvasToBlob(await this.capture.captureElement(card))
        );
        tick();
      }
    });

    zip.file('data/report.json', JSON.stringify(report.results, null, 2));
    zip.file(
      'README.txt',
      [
        `Funding report assets (scenario ${report.scenario})`,
        `Generated ${new Date().toISOString()}`,
        // TODO: before releasing 'ASSETS_ZIP_DOWNLOAD' include any attributions here
        '',
        'maps/      map image of the current view',
        'legends/   map and selection legends',
        'charts/    individual charts',
        'sections/  full report sections as shown in the app',
        'data/      raw report data',
      ].join('\n')
    );

    const blob = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
    });
    this.download(blob, `planscape-funding-report-${report.scenario}.zip`);
  }

  // sanitize element names for inclusion
  private cardName(card: HTMLElement, index: number): string {
    const fallback = `section-${index + 1}`;
    return this.slugify(
      card.dataset['exportName'] || card.id || fallback,
      fallback
    );
  }

  // prevent name collisions for sections with multiple elements
  private uniqueName(name: string, used: Set<string>): string {
    let possibleName = name;
    for (let n = 2; used.has(possibleName); n++) {
      possibleName = `${name}-${n}`;
    }
    used.add(possibleName);
    return possibleName;
  }

  // actually set the download
  private download(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  //create safe asset file name
  private slugify(raw: string, fallback: string): string {
    const slug = raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/([a-z0-9])([A-Z])/g, '$1-$2') // camelCase ids -> camel-case
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return slug || fallback;
  }
}
