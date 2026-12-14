import { Component, OnInit, inject } from '@angular/core';
import { SectionComponent } from '@styleguide';
import { CommonModule } from '@angular/common';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { StepDirective } from '@styleguide/steps/step.component';
import { BaseLayer, ScenarioDraftConfiguration } from '@types';
import { NewScenarioState } from '../new-scenario.state';
import { ForsysService } from '@services/forsys.service';
import { filter, map, switchMap, take } from 'rxjs';
import { SelectableListComponent } from '@styleguide/selectable-list/selectable-list.component';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';

@Component({
  selector: 'app-exclude-areas-selector',
  imports: [
    CommonModule,
    MatCheckboxModule,
    SectionComponent,
    ReactiveFormsModule,
    SelectableListComponent,
  ],
  providers: [
    { provide: StepDirective, useExisting: ExcludeAreasSelectorComponent },
  ],
  templateUrl: './exclude-areas-selector.component.html',
  styleUrl: './exclude-areas-selector.component.scss',
})
export class ExcludeAreasSelectorComponent
  extends StepDirective<ScenarioDraftConfiguration>
  implements OnInit
{
  private newScenarioState = inject(NewScenarioState);
  private forsysService = inject(ForsysService);
  private baseLayersStateService = inject(BaseLayersStateService);

  constructor() {
    super();
    this.baseLayersStateService.enableBaseLayerHover(false);
  }

  form = new FormGroup({}); // keeping the inheritance happy
  excludableAreas$ = this.forsysService.excludedAreas$.pipe(
    map((areas) => areas.sort((a, b) => a.name.localeCompare(b.name)))
  );
  loadingAreas$ = this.baseLayersStateService.loadingLayers$;
  selectedAreas: BaseLayer[] = [];
  // Whether the step was left once, so the prefill is no longer in charge
  private leftWithPendingSelection = false;
  viewingAreas: BaseLayer[] = [];

  ngOnInit() {
    this.prefillExcludedAreas();
  }

  private prefillExcludedAreas() {
    this.newScenarioState.scenarioConfig$
      .pipe(
        filter((c) => !!c?.excluded_areas),
        take(1),
        switchMap((config) =>
          this.forsysService.excludedAreas$.pipe(
            take(1),
            map((excludableAreas: BaseLayer[]) =>
              excludableAreas.filter((ea) =>
                config.excluded_areas?.includes(ea.id)
              )
            )
          )
        )
      )
      .subscribe((selectedAreas: BaseLayer[]) => {
        this.selectedAreas = selectedAreas;
      });
  }

  handleSelectedItemsChange(selectedItems: BaseLayer[]) {
    this.selectedAreas = [...selectedItems];
    this.newScenarioState.setExcludedAreas(this.getSelectedExcludedAreaIds());
  }

  getSelectedExcludedAreaIds(): number[] {
    return this.selectedAreas.map((s) => s.id);
  }

  handleViewedItemsChange(viewedItems: BaseLayer[]) {
    this.replaceViewingLayers([...viewedItems]);
  }

  getData() {
    return { excluded_areas: this.getSelectedExcludedAreaIds() };
  }

  clearViewedLayers() {
    this.baseLayersStateService.enableBaseLayerHover(false);
    this.replaceViewingLayers([]);
  }

  private replaceViewingLayers(next: BaseLayer[]) {
    const currentViewingIds = new Set(this.viewingAreas.map((l) => l.id));
    this.viewingAreas = next;
    this.baseLayersStateService.selectedBaseLayers$
      .pipe(take(1))
      .subscribe((layers) => {
        const persistent = (layers ?? []).filter(
          (l) => !currentViewingIds.has(l.id)
        );
        this.baseLayersStateService.setBaseLayers([...persistent, ...next]);
      });
  }

  /**
   * The content of a step is built once and only moved around, so the
   * selection the user left here is still on screen when they come back,
   * while `beforeStepExit` sent the state back to what was saved. Put it back,
   * or the areas stay checked while the stands stop being painted as excluded.
   */
  override beforeStepLoad(): void {
    if (!this.leftWithPendingSelection) {
      return;
    }
    this.newScenarioState.setExcludedAreas(this.getSelectedExcludedAreaIds());
  }

  override beforeStepExit(): void {
    this.leftWithPendingSelection = true;
    this.clearViewedLayers(); // clears layer selection after step in completed
    // Revert any unsaved selection so going back doesn't persist changes.
    // On save this is a no-op since the config was already updated.
    this.newScenarioState.scenarioConfig$
      .pipe(take(1))
      .subscribe((config) =>
        this.newScenarioState.setExcludedAreas(config.excluded_areas ?? [])
      );
  }
}
