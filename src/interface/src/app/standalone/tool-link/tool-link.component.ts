import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-tool-link',
  templateUrl: './tool-link.component.html',
  styleUrl: './tool-link.component.scss',
})
export class ToolLinkComponent {
  @Input() label = '';
  @Input() image = '';
  @Input() imageBackground = '#dfede6';
  @Output() navigate = new EventEmitter<void>();
}
