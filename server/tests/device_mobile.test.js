// APEX ZONE — Automated Cross-Platform Device Detection, Auto Quality & FPS Limit Tests
// Run with: node --test server/tests/device_mobile.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyDevice, shouldFrameRun } from '../../src/game/device.ts';

test('classifies desktop, tablet, Android phone, and iPhone Safari accurately', () => {
  const desktop = classifyDevice({
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0.0.0 Safari/537.36',
    screenWidth: 1920,
    screenHeight: 1080,
    maxTouchPoints: 0,
    devicePixelRatio: 1,
    hardwareConcurrency: 12,
    deviceMemoryGb: 16,
  });
  assert.equal(desktop.kind, 'desktop');
  assert.equal(desktop.hasTouch, false);
  assert.equal(desktop.recommendedQuality, 'high');

  const androidLow = classifyDevice({
    userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A145F) AppleWebKit/537.36 Mobile Safari/537.36',
    screenWidth: 390,
    screenHeight: 844,
    maxTouchPoints: 5,
    devicePixelRatio: 2,
    hardwareConcurrency: 4,
    deviceMemoryGb: 2,
  });
  assert.equal(androidLow.kind, 'mobile');
  assert.equal(androidLow.isAndroid, true);
  assert.equal(androidLow.isPortrait, true);
  assert.equal(androidLow.recommendedQuality, 'very_low'); // NEVER forces Ultra on low-powered phones!

  const iPhone = classifyDevice({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    screenWidth: 844,
    screenHeight: 390,
    maxTouchPoints: 5,
    devicePixelRatio: 3,
    hardwareConcurrency: 6,
    deviceMemoryGb: 4,
    hasDeviceOrientation: true,
  });
  assert.equal(iPhone.kind, 'mobile');
  assert.equal(iPhone.isIOS, true);
  assert.equal(iPhone.isSafari, true);
  assert.equal(iPhone.isPortrait, false);
  assert.equal(iPhone.supportsGyro, true);
  assert.notEqual(iPhone.recommendedQuality, 'ultra');

  const iPad = classifyDevice({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
    screenWidth: 1024,
    screenHeight: 768,
    maxTouchPoints: 5,
    devicePixelRatio: 2,
    hardwareConcurrency: 8,
    deviceMemoryGb: 6,
  });
  assert.equal(iPad.kind, 'tablet');
  assert.equal(iPad.isIOS, true);
  assert.equal(iPad.recommendedQuality, 'medium');
});

test('FPS limiter permits unlimited frames and enforces 30/60 FPS caps cleanly', () => {
  assert.equal(shouldFrameRun(100, 99, 0), true);   // unlimited
  assert.equal(shouldFrameRun(110, 100, 30), false); // 10ms < 33.3ms
  assert.equal(shouldFrameRun(134, 100, 30), true);  // 34ms >= 33.3ms
  assert.equal(shouldFrameRun(110, 100, 60), false); // 10ms < 16.6ms
  assert.equal(shouldFrameRun(117, 100, 60), true);  // 17ms >= 16.6ms
});
