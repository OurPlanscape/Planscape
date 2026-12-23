import { Subject } from 'rxjs';
import { Resource } from '@types';
import { asResource } from './as-resource';

describe('asResource', () => {
  let source$: Subject<string>;
  let resources: Resource<string>[];

  beforeEach(() => {
    source$ = new Subject();
    resources = [];
  });

  it('is loading until the first value', () => {
    source$.pipe(asResource()).subscribe((r) => resources.push(r));
    source$.next('a');
    source$.next('b');

    expect(resources).toEqual([
      { isLoading: true },
      { data: 'a', isLoading: false },
      { data: 'b', isLoading: false },
    ]);
  });

  it('starts with the cached copy instead of loading', () => {
    source$.pipe(asResource('cached')).subscribe((r) => resources.push(r));
    expect(resources).toEqual([{ data: 'cached', isLoading: false }]);
  });

  it('ends with the error', () => {
    const error = new Error('404');
    source$.pipe(asResource()).subscribe((r) => resources.push(r));
    source$.error(error);

    expect(resources.at(-1)).toEqual({ isLoading: false, error });
  });
});
