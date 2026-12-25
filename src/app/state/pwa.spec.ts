import { installGuideFor } from './pwa';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';

describe('installGuideFor', () => {
  const guide = (userAgent: string, maxTouchPoints = 0) =>
    installGuideFor({ userAgent, maxTouchPoints });

  it('sends Safari on iPhone and iPad to Share → Add to Home Screen', () => {
    expect(guide(`${IPHONE} Version/18.5 Mobile/15E148 Safari/604.1`, 5)).toBe('ios-safari');
    // An iPad asking for desktop sites looks like a Mac with a touch screen.
    expect(
      guide(`${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15`, 5),
    ).toBe('ios-safari');
  });

  it('says to try Safari in other iOS browsers and in-app browsers', () => {
    expect(guide(`${IPHONE} CriOS/138.0.7204.156 Mobile/15E148 Safari/604.1`, 5)).toBe('ios-other');
    expect(guide(`${IPHONE} FxiOS/140.0 Mobile/15E148 Safari/605.1.15`, 5)).toBe('ios-other');
    expect(guide(`${IPHONE} Version/18.0 EdgiOS/138.0 Mobile/15E148 Safari/604.1`, 5)).toBe(
      'ios-other',
    );
    // A page opened inside another app has no Safari in its name.
    expect(guide(`${IPHONE} Mobile/15E148 Instagram 390.0`, 5)).toBe('ios-other');
  });

  it('sends Safari 17 and later on a Mac to File → Add to Dock', () => {
    const safari = (version: string) =>
      guide(`${MAC} AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${version} Safari/605.1.15`);
    expect(safari('17.0')).toBe('mac-safari');
    expect(safari('26.1')).toBe('mac-safari');
    expect(safari('16.6')).toBeNull();
  });

  it('sends Firefox on Android to its menu', () => {
    expect(guide('Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0', 5)).toBe(
      'android-firefox',
    );
  });

  it('leaves browsers that prompt, or cannot install, alone', () => {
    const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36';
    expect(guide(`${MAC} ${chrome}`)).toBeNull();
    expect(guide(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Edg/138.0.0.0`)).toBeNull();
    expect(
      guide(
        `Mozilla/5.0 (Linux; Android 15; Pixel 9) ${chrome.replace('Safari', 'Mobile Safari')}`,
        5,
      ),
    ).toBeNull();
    expect(
      guide(
        'Mozilla/5.0 (Linux; Android 15; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
        5,
      ),
    ).toBeNull();
    expect(
      guide('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'),
    ).toBeNull();
    expect(guide(`${MAC.replace(')', '; rv:140.0)')} Gecko/20100101 Firefox/140.0`)).toBeNull();
  });
});
