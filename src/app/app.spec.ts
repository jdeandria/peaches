import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { seededBackend } from '../testing/test-app';
import { App } from './app';
import { routes } from './app.routes';
import { AppState } from './state/app-state';
import { SPLASH_LINGER_MS } from './state/tokens';

describe('App', () => {
  let staticSplash: HTMLElement | undefined;

  beforeEach(async () => {
    const backend = await seededBackend();
    TestBed.configureTestingModule({
      providers: [
        ...backend.providers,
        { provide: SPLASH_LINGER_MS, useValue: 2_000 },
        provideRouter(routes),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    staticSplash?.remove();
    staticSplash = undefined;
  });

  /** The static splash of `index.html`, up since `shownAt` on the page clock. */
  function paintStaticSplash(shownAt: number): void {
    staticSplash = document.createElement('div');
    staticSplash.id = 'splash';
    staticSplash.dataset['shownAt'] = String(Math.round(shownAt));
    document.body.append(staticSplash);
  }

  async function after(ms: number, f: ComponentFixture<App>): Promise<HTMLElement> {
    await vi.advanceTimersByTimeAsync(ms);
    await f.whenStable();
    return f.nativeElement;
  }

  it('keeps the splash up long enough to read, however fast the session loads', async () => {
    const f = TestBed.createComponent(App);
    let el = await after(1_999, f);
    expect(TestBed.inject(AppState).status()).toBe('ready');
    expect(el.querySelector('pch-splash .note-name')?.textContent).toBe('Stevie');
    expect(el.querySelector('router-outlet')).toBeNull();

    el = await after(1, f);
    expect(el.querySelector('pch-splash')).toBeNull();
    expect(el.querySelector('router-outlet')).not.toBeNull();
  });

  it('counts the time the static splash has already been up', async () => {
    paintStaticSplash(performance.now() - 1_500);
    const f = TestBed.createComponent(App);
    let el = await after(499, f);
    expect(el.querySelector('pch-splash')).not.toBeNull();

    el = await after(1, f);
    expect(el.querySelector('pch-splash')).toBeNull();
  });

  it('does not hold a start that already took longer', async () => {
    paintStaticSplash(performance.now() - 5_000);
    const f = TestBed.createComponent(App);
    const el = await after(0, f);
    expect(el.querySelector('pch-splash')).toBeNull();
    expect(el.querySelector('router-outlet')).not.toBeNull();
  });
});
