import {
  catchError,
  map,
  Observable,
  of,
  OperatorFunction,
  startWith,
} from 'rxjs';
import { LoadedResult, Resource } from '@types';

/**
 * Wraps a stream into a Resource: loading, or the cached copy, first; then
 * each value, or the error.
 */
export function asResource<T>(
  cached: T | null = null
): OperatorFunction<T, Resource<T>> {
  return (source$: Observable<T>) =>
    source$.pipe(
      map(
        (data): Resource<T> => ({ data, isLoading: false }) as LoadedResult<T>
      ),
      catchError((error) => of<Resource<T>>({ isLoading: false, error })),
      startWith<Resource<T>>(
        cached ? { data: cached, isLoading: false } : { isLoading: true }
      )
    );
}
