import { Injectable } from '@angular/core';

const MAX_SNAPSHOTS = 200;

/** Pictures of small maps as they last finished drawing, by key. */
@Injectable({
  providedIn: 'root',
})
export class MapSnapshotService {
  private snapshots = new Map<string, string>();

  get(key: string): string | null {
    return this.snapshots.get(key) ?? null;
  }

  set(key: string, dataUrl: string) {
    // re-inserting keeps the most recent last, so the oldest go first
    this.snapshots.delete(key);
    this.snapshots.set(key, dataUrl);
    if (this.snapshots.size > MAX_SNAPSHOTS) {
      this.snapshots.delete(this.snapshots.keys().next().value!);
    }
  }
}
