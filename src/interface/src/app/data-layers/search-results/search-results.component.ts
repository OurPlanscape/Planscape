import { Component, Input, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DataLayerSearchResult, DataSetSearchResult } from '@types';
import { KeyValuePipe } from '@angular/common';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { GroupedResults } from '@data-layers/data-layers/search';
import { DataSetComponent } from '@data-layers/data-set/data-set.component';
import { DataLayersStateService } from '../data-layers.state.service';

@Component({
  selector: 'app-search-results',
  imports: [
    FormsModule,
    KeyValuePipe,
    MatProgressSpinnerModule,
    DataSetComponent,
  ],
  templateUrl: './search-results.component.html',
  styleUrl: './search-results.component.scss',
})
export class SearchResultsComponent {
  private dataLayersStateService = inject(DataLayersStateService);

  @Input() results: {
    dataSets: DataSetSearchResult[];
    groupedLayers: GroupedResults;
  } | null = null;
  @Input() searchTerm = '';
  @Input() displayAddButton = false;

  goToDataSet(result: DataSetSearchResult) {
    this.dataLayersStateService.selectDataSet(result.data);
  }

  goToDataLayerDataSet(result: DataLayerSearchResult[]) {
    this.dataLayersStateService.resetPath();
    this.dataLayersStateService.goToDataLayerCategory(result[0].data);
  }
}
