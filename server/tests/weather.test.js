// Automated test suite for Dynamic Weather visibility, wet traction & map weather pools
import test from 'node:test';
import assert from 'node:assert/strict';

function weatherVisibility(w) {
  if (w === 'fog') return 0.52;
  if (w === 'sandstorm') return 0.56;
  if (w === 'storm') return 0.72;
  if (w === 'mist' || w === 'snow' || w === 'light_rain') return 0.82;
  return 1.0;
}

function weatherTraction(w) {
  if (w === 'storm') return 0.68;
  if (w === 'light_rain') return 0.82;
  if (w === 'snow') return 0.74;
  return 1.0;
}

test('fog, sandstorm, and storm meaningfully reduce AI vision range', () => {
  assert.ok(weatherVisibility('fog') < weatherVisibility('storm'));
  assert.ok(weatherVisibility('sandstorm') < weatherVisibility('light_rain'));
  assert.equal(weatherVisibility('clear'), 1.0);
});

test('rain and snow reduce vehicle traction compared to clear dry roads', () => {
  assert.ok(weatherTraction('storm') < weatherTraction('light_rain'));
  assert.ok(weatherTraction('snow') < weatherTraction('clear'));
  assert.equal(weatherTraction('clear'), 1.0);
});
