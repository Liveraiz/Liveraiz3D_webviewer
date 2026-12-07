import test from 'node:test';
import assert from 'node:assert/strict';
import { DeviceDetector } from '../src/utils/DeviceDetector.js';

const desktopChrome = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const androidTablet = 'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

function setup(t, overrides = {}) {
    const options = {
        userAgent: desktopChrome, touchPoints: 5,
        coarse: true, anyCoarse: true,
        width: 1280, height: 800, viewportWidth: 1280,
        search: '', stored: {}, ...overrides,
    };
    const storage = new Map(Object.entries(options.stored));
    // Replace descriptors without invoking Node's native browser-global getters.
    const setGlobal = (name, value) => {
        const original = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, value });
        t.after(() => {
            if (original) Object.defineProperty(globalThis, name, original);
            else delete globalThis[name];
        });
    };
    setGlobal('navigator', {
        userAgent: options.userAgent, maxTouchPoints: options.touchPoints,
    });
    setGlobal('window', {
        location: { search: options.search },
        innerWidth: options.viewportWidth, innerHeight: options.height,
        screen: { width: options.width, height: options.height },
        matchMedia: query => ({ matches: query === '(pointer: coarse)' ? options.coarse : options.anyCoarse }),
    });
    setGlobal('localStorage', {
        getItem: key => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
    });
    return new DeviceDetector();
}

for (const [name, userAgent] of [
    ['Chrome desktop UA', desktopChrome],
    ['Samsung Internet desktop UA', `${desktopChrome} SamsungBrowser/27.0`],
    ['Android tablet UA', androidTablet],
    ['Kakao in-app tablet UA', `${androidTablet} KAKAOTALK`],
]) {
    test(`wide tablet remains a tablet with ${name}`, t => {
        const detector = setup(t, { userAgent });
        assert.equal(detector.isTablet(), true);
        assert.equal(detector.shouldShowFullscreenButton(), true);
    });
}

test('tablet with a mouse still exposes its secondary touch pointer', t => {
    assert.equal(setup(t, { coarse: false }).isTablet(), true);
});

test('split-screen tablet detection uses the display size', t => {
    assert.equal(setup(t, { viewportWidth: 480 }).isTablet(), true);
});

test('landscape phone with a desktop UA is not classified as a tablet', t => {
    assert.equal(setup(t, { width: 915, height: 412, viewportWidth: 915 }).isTablet(), false);
});

test('non-touch desktop does not get tablet controls', t => {
    const detector = setup(t, { touchPoints: 0, coarse: false, anyCoarse: false });
    assert.equal(detector.isTablet(), false);
    assert.equal(detector.shouldShowFullscreenButton(), false);
});

test('saved desktop layout keeps the tablet fullscreen button', t => {
    const detector = setup(t, { stored: { forceDesktop: '1' } });
    assert.equal(detector.isTablet(), false);
    assert.equal(detector.isMobile(), false);
    assert.equal(detector.shouldShowFullscreenButton(), true);
});

test('desktop layout query keeps the tablet fullscreen button', t => {
    const detector = setup(t, { search: '?forceDesktop=1' });
    assert.equal(detector.isTablet(), false);
    assert.equal(detector.shouldShowFullscreenButton(), true);
});

test('explicit tablet preview still works on a desktop', t => {
    assert.equal(setup(t, {
        search: '?forceTablet=1', touchPoints: 0, coarse: false, anyCoarse: false,
    }).isTablet(), true);
});
