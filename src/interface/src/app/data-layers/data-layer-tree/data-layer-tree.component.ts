import { NestedTreeControl } from '@angular/cdk/tree';
import { AsyncPipe, NgClass, NgIf } from '@angular/common';
import { Component, ElementRef, Input, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  MAT_CHECKBOX_DEFAULT_OPTIONS,
  MatCheckboxChange,
  MatCheckboxModule,
} from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatTreeModule } from '@angular/material/tree';
import { unselectableReason } from '@app/shared';
import { DataLayerTooltipComponent } from '@data-layers/data-layer-tooltip/data-layer-tooltip.component';
import { TreeNode } from '@data-layers/data-layers/tree-node';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { ButtonComponent, ToggleComponent } from '@styleguide';
import { DataLayer } from '@types';
import { map, shareReplay, switchMap } from 'rxjs';
import { DataLayersStateService } from '../data-layers.state.service';
import { FavoriteStarComponent } from '@data-layers/favorite-star/favorite-star.component';
import { SingleOpenMenuDirective } from '@standalone/single-open-menu-directive/single-open-menu.directive';

@UntilDestroy()
@Component({
  selector: 'app-data-layer-tree',
  standalone: true,
  imports: [
    AsyncPipe,
    ButtonComponent,
    MatProgressSpinnerModule,
    MatTreeModule,
    NgIf,
    NgClass,
    MatRadioModule,
    MatTooltipModule,
    FormsModule,
    MatMenuModule,
    DataLayerTooltipComponent,
    SingleOpenMenuDirective,
    MatIconModule,
    MatCheckboxModule,
    ToggleComponent,
    FavoriteStarComponent,
  ],
  templateUrl: './data-layer-tree.component.html',
  styleUrl: './data-layer-tree.component.scss',
  providers: [
    {
      provide: MAT_CHECKBOX_DEFAULT_OPTIONS,
      useValue: { clickAction: 'noop' },
    },
  ],
})
export class DataLayerTreeComponent {
  @Input() displayAddButton = false;

  constructor(protected dataLayersStateService: DataLayersStateService) {
    this.dataLayersStateService.paths$
      .pipe(
        untilDestroyed(this),
        switchMap((path) =>
          this.treeData$.pipe(
            map((data) => ({
              path,
              data,
            }))
          )
        )
      )
      .subscribe(({ path, data }) => {
        if (path.length > 0) {
          this.expandNodePath(data, path);
        }
      });
  }

  treeData$ = this.dataLayersStateService.dataTree$.pipe(shareReplay(1));
  viewedDataLayer$ = this.dataLayersStateService.viewedDataLayer$;

  isSelectionCompleted$ = this.dataLayersStateService.selectedDataLayers$.pipe(
    untilDestroyed(this),
    map(
      (layers) =>
        layers.length === this.dataLayersStateService.getMaxSelectedLayers()
    )
  );

  loadingDataLayer$ = this.dataLayersStateService.loadingLayer$;
  treeControl = new NestedTreeControl<TreeNode>((node) => node.children);
  @ViewChild('treeContainer', { static: false }) treeContainer!: ElementRef;

  selectDataLayer(dataLayer: DataLayer, event: Event) {
    const target = event.target as HTMLInputElement;

    this.dataLayersStateService.viewDataLayer(
      target.checked ? dataLayer : null
    );
  }

  private scrollToSelectedNode() {
    if (!this.treeContainer) return;
    const scrollOpts: ScrollIntoViewOptions = {
      behavior: 'smooth',
      block: 'center',
    };

    const selectedButton = this.treeContainer.nativeElement.querySelector(
      '.data-layer-input.selected'
    );

    if (selectedButton) {
      selectedButton.scrollIntoView(scrollOpts);
    } else {
      const allExpanded = this.treeContainer.nativeElement.querySelectorAll(
        '.data-layer-node.expanded'
      );
      const expanded = allExpanded[allExpanded.length - 1];
      if (expanded) {
        expanded.scrollIntoView(scrollOpts);
      }
    }
  }

  expandNodePath(data: TreeNode[] | null, path: string[]) {
    let currentNodes = data;
    let nodeToExpand: TreeNode | undefined;

    for (const name of path) {
      nodeToExpand = currentNodes?.find((node) => node.name === name);
      if (nodeToExpand && nodeToExpand.children) {
        this.treeControl.expand(nodeToExpand);
        currentNodes = nodeToExpand.children;
      } else {
        break;
      }
    }
    // wait until this is rendered (next tick)
    setTimeout(() => this.scrollToSelectedNode(), 0);
  }

  selectedIds$ = this.dataLayersStateService.selectedDataLayers$.pipe(
    map((layers) => new Set(layers.map((l) => l.id)))
  );

  isDatalayerSelected(layer: DataLayer) {
    return this.dataLayersStateService.isSelectedLayer(layer);
  }

  isUnselectable(layer: DataLayer) {
    return this.dataLayersStateService.isLayerUnselectable(layer);
  }

  getTooltipText(
    layer: DataLayer,
    isSelectionCompleted: boolean | null
  ): string {
    if (!this.isDatalayerSelected(layer)) {
      const uLayer = this.dataLayersStateService.getUnselectableLayer(layer);
      if (uLayer) {
        return unselectableReason[uLayer.reason];
      }
      if (isSelectionCompleted) {
        return 'You have selected the maximum number of layers';
      }
    }
    return '';
  }

  toggleDataLayerSelection(dl: DataLayer, event: MatCheckboxChange) {
    this.dataLayersStateService.handleLayerClick(dl);
    event.source.checked = this.dataLayersStateService.isSelectedLayer(dl);
  }

  hasLeafChildren(node: any): boolean {
    if (node.children && node.children.length > 0) {
      return node.children.some(
        (child: any) => !child.children || child.children.length === 0
      );
    }
    return false;
  }

  hasAnyNestedNodes(treeData: any[]): boolean {
    return treeData.some((node) => this.hasChild(0, node));
  }

  hasChild = (_: number, node: TreeNode) =>
    !!node.children && node.children.length > 0;
}
