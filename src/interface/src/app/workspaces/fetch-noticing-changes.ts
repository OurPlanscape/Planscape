import { defer, finalize, map, Observable } from 'rxjs';

/** Fetches, and says whether `changes$` reported anything meanwhile. */
export function fetchNoticingChanges<T>(
  fetch$: Observable<T>,
  changes$: Observable<unknown>
): Observable<[T, boolean]> {
  return defer(() => {
    let changed = false;
    const listening = changes$.subscribe(() => (changed = true));
    return fetch$.pipe(
      map((value): [T, boolean] => {
        listening.unsubscribe();
        return [value, changed];
      }),
      finalize(() => listening.unsubscribe())
    );
  });
}
