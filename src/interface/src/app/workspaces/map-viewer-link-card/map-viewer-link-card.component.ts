import { Component, EventEmitter, Output } from '@angular/core';

@Component({
  selector: 'app-map-viewer-link-card',
  standalone: true,
  templateUrl: './map-viewer-link-card.component.html',
  styleUrl: './map-viewer-link-card.component.scss',
})
export class MapViewerLinkCardComponent {
  @Output() navigate = new EventEmitter<void>();
}
