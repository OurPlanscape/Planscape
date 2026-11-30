import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-section-loader',
  templateUrl: './section-loader.component.html',
  styleUrls: ['./section-loader.component.scss'],
  standalone: false,
})
export class SectionLoaderComponent {
  @Input() isLoading = false;
  @Input() hasData = false;
  @Input() emptyStateTitle = '';
  @Input() emptyStateContent = '';
  @Input() hasError? = false;
  @Input() errorMsg?: string;
  @Input() errorTitle?: string;
}
