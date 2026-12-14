import { Injectable, inject } from '@angular/core';
import jsPDF from 'jspdf';
import { firstValueFrom } from 'rxjs';
import { FundingReport, ProjectArea } from '@app/types';
import {
  FundingMapConfigState,
  MapViewSnapshot,
} from './funding-map-config-state';
import { FundingReportCaptureService } from './funding-report-capture.service';

/**
 * Exports the funding report as a PDF: map + legends + the live report cards,
 * paginated across A4 pages. All rasterizing lives in FundingReportCaptureService.
 */
@Injectable()
export class FundingReportToPdfService {
  private fundingMapConfigState = inject(FundingMapConfigState);
  private capture = inject(FundingReportCaptureService);

  // ---- PDF page geometry (A4 portrait, mm) ----
  private static readonly PAGE_WIDTH_MM = 210;
  private static readonly PAGE_HEIGHT_MM = 297;
  private static readonly MARGIN_MM = 12;
  private static readonly VERTICAL_GAP = 8;
  private static readonly CARD_SCALE_MULTIPLIER = 0.7;
  private static readonly LOGO_PATH = 'assets/svg/theapp-color-logo.svg';
  private static readonly MAP_ASPECT = 0.666;
  private static readonly PIXEL_WIDTH = 1600;

  async exportPDFReport(
    element: HTMLElement,
    isPreview: boolean,
    fundingReport: FundingReport,
    selectedProjects?: number[]
  ): Promise<void> {
    const pdf = new jsPDF('p', 'mm', 'a4');
    const { MARGIN_MM, PAGE_WIDTH_MM, VERTICAL_GAP, MAP_ASPECT } =
      FundingReportToPdfService;
    const mapSnapshot = this.fundingMapConfigState.getViewSnapshot();
    const mapWidth = PAGE_WIDTH_MM - MARGIN_MM * 2;
    const mapHeight = mapWidth * MAP_ASPECT;
    const allProjectAreas = await firstValueFrom(
      this.fundingMapConfigState.allProjectAreas$
    );

    const logoDataUrl = await this.loadLogo(
      FundingReportToPdfService.LOGO_PATH
    );
    const selectedProjectAreas = selectedProjects
      ? this.getSelectedProjectAreas(selectedProjects, allProjectAreas)
      : [];
    this.fundingMapConfigState.setFundingLegendVisibility(true);

    const renderHeader = () =>
      this.drawHeader(pdf, logoDataUrl, selectedProjectAreas);
    renderHeader();

    let currentY = 20;

    if (mapSnapshot) {
      await this.addMapToPdf(
        pdf,
        mapSnapshot,
        MARGIN_MM,
        currentY,
        mapWidth,
        mapHeight
      );
    }

    currentY += mapHeight + VERTICAL_GAP;
    const rightLegendWidth = mapWidth / 3;

    const leftLegend = await this.addCanvasToPdf(
      pdf,
      await this.capture.captureLayerLegend(),
      MARGIN_MM,
      currentY,
      mapWidth / 4
    );

    const rightLegend = await this.addCanvasToPdf(
      pdf,
      await this.capture.captureSelectionLegend(
        fundingReport,
        selectedProjects,
        allProjectAreas
      ),
      MARGIN_MM + rightLegendWidth * 2,
      currentY,
      rightLegendWidth
    );

    currentY += Math.max(rightLegend.height, leftLegend.height) + VERTICAL_GAP;
    await this.capture.withExportMode(() =>
      this.renderReportCards(pdf, isPreview, element, currentY, renderHeader)
    );

    pdf.save(`theapp-funding-report-${fundingReport.scenario}.pdf`);
  }

  private drawHeader(
    pdf: jsPDF,
    logoDataUrl: string | null,
    selectedProjectAreas: number[]
  ): void {
    const { MARGIN_MM, PAGE_WIDTH_MM } = FundingReportToPdfService;

    if (logoDataUrl) {
      pdf.addImage(logoDataUrl, 'PNG', MARGIN_MM, 7, 32, 6);
    }

    pdf.setFont('Helvetica', 'normal');
    pdf.setFontSize(8);

    const selectedList =
      selectedProjectAreas.length > 0 ? selectedProjectAreas.join(', ') : 'All';
    const text = `Selected Project Areas: ${selectedList}`;
    pdf.text(text, PAGE_WIDTH_MM - MARGIN_MM - pdf.getTextWidth(text), 12);
    pdf.setDrawColor('#E2E8F0');
    pdf.setLineWidth(0.5);
    pdf.line(MARGIN_MM, 16, PAGE_WIDTH_MM - MARGIN_MM, 16);
  }

  private async addMapToPdf(
    pdf: jsPDF,
    snapshot: MapViewSnapshot,
    x: number,
    y: number,
    width: number,
    height: number
  ): Promise<void> {
    // Pixel size matches the PDF slot's aspect ratio. Bump for print resolution.
    const pxWidth = FundingReportToPdfService.PIXEL_WIDTH;
    const canvas = await this.capture.captureMap(snapshot, {
      width: pxWidth,
      height: Math.round(pxWidth * FundingReportToPdfService.MAP_ASPECT),
    });
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, y, width, height);

    pdf.setDrawColor(167, 170, 224);
    pdf.setLineWidth(0.2);
    pdf.rect(x, y, width, height);
  }

  /** Places a canvas at a target width (height follows aspect). Null canvas => 0x0. */
  private async addCanvasToPdf(
    pdf: jsPDF,
    canvas: HTMLCanvasElement | null,
    x: number,
    y: number,
    targetWidth: number
  ): Promise<{ width: number; height: number }> {
    if (!canvas) {
      return { width: 0, height: 0 };
    }
    const targetHeight = (canvas.height / canvas.width) * targetWidth;
    pdf.addImage(
      canvas.toDataURL('image/png'),
      'PNG',
      x,
      y,
      targetWidth,
      targetHeight
    );
    return { width: targetWidth, height: targetHeight };
  }

  private async renderReportCards(
    pdf: jsPDF,
    isPreview: boolean,
    element: HTMLElement,
    startY: number,
    drawHeader: () => void
  ): Promise<void> {
    const { MARGIN_MM, PAGE_WIDTH_MM, PAGE_HEIGHT_MM, CARD_SCALE_MULTIPLIER } =
      FundingReportToPdfService;
    const cards = element.querySelectorAll<HTMLElement>('.report-section');

    const HEADER_OFFSET_Y = 20;
    const colWidth = (PAGE_WIDTH_MM - MARGIN_MM) / 2;
    const colXPositions = [MARGIN_MM * 2, PAGE_WIDTH_MM - colWidth];

    let currentY = startY;
    let pageStartY = startY;
    let currentColumn = 0;
    const startingCard = isPreview ? 1 : 0;

    for (let i = startingCard; i < cards.length; i++) {
      const canvas = await this.capture.captureElement(cards[i]);
      const layout = this.scaleCardImage(
        canvas,
        colWidth,
        CARD_SCALE_MULTIPLIER,
        MARGIN_MM
      );

      if (currentY + layout.height > PAGE_HEIGHT_MM - MARGIN_MM) {
        const isFirstItemOnPage = currentY === pageStartY;

        if (currentColumn === 0 && !isFirstItemOnPage) {
          currentColumn = 1;
          currentY = pageStartY;
        } else {
          pdf.addPage();
          drawHeader();
          currentColumn = 0;
          pageStartY = HEADER_OFFSET_Y;
          currentY = pageStartY;
        }
      }

      pdf.addImage(
        canvas.toDataURL('image/png'),
        'PNG',
        colXPositions[currentColumn],
        currentY,
        layout.width,
        layout.height
      );
      currentY += layout.height + 10;
    }
  }

  private scaleCardImage(
    canvas: HTMLCanvasElement,
    targetContentWidth: number,
    scaleMultiplier: number,
    marginMm: number
  ): { x: number; width: number; height: number } {
    const imgHeight = (canvas.height * targetContentWidth) / canvas.width;
    const width = targetContentWidth * scaleMultiplier;
    const height = imgHeight * scaleMultiplier;
    return { x: marginMm + (targetContentWidth - width) / 2, width, height };
  }

  private getSelectedProjectAreas(
    selectedIds: number[],
    allProjectAreas: ProjectArea[]
  ): number[] {
    return allProjectAreas
      .filter((pa) => selectedIds.includes(pa.id))
      .map((pa) => pa.data.treatment_rank);
  }

  private loadLogo(src: string): Promise<string | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = img.naturalWidth || 200;
        canvas.height = img.naturalHeight || 50;
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } else {
          resolve(null);
        }
      };
      img.onerror = () => {
        console.error(`Failed to load PDF logo header from: ${src}`);
        resolve(null);
      };
      img.src = src;
    });
  }
}
