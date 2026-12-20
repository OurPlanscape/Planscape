import { Subject } from 'rxjs';
import { fetchNoticingChanges } from './fetch-noticing-changes';

describe('fetchNoticingChanges', () => {
  let fetch$: Subject<string>;
  let changes$: Subject<void>;
  let results: [string, boolean][];

  beforeEach(() => {
    fetch$ = new Subject();
    changes$ = new Subject();
    results = [];
  });

  function start() {
    return fetchNoticingChanges(fetch$, changes$).subscribe((r) =>
      results.push(r)
    );
  }

  it('says nothing changed when nothing came during the fetch', () => {
    start();
    fetch$.next('value');
    expect(results).toEqual([['value', false]]);
  });

  it('says something changed when a change came during the fetch', () => {
    start();
    changes$.next();
    fetch$.next('value');
    expect(results).toEqual([['value', true]]);
  });

  it('only listens from when it starts until the fetch returns', () => {
    changes$.next();
    start();
    fetch$.next('value');
    expect(results).toEqual([['value', false]]);
    expect(changes$.observed).toBeFalse();
  });

  it('stops listening when it is dropped before the fetch returns', () => {
    start().unsubscribe();
    expect(changes$.observed).toBeFalse();
  });
});
