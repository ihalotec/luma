import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvgMarkup, svgToDataUrl } from './svgSanitizer';

test('sanitizeSvgMarkup strips scripts, event handlers, foreignObject, and unsafe URIs', () => {
  const malicious = `
    <svg viewBox="0 0 100 100" onload="alert(1)">
      <script>alert('xss')</script>
      <foreignObject><div>evil</div></foreignObject>
      <a href="javascript:alert(2)"><rect width="50" height="50" onclick="steal()" /></a>
      <image href="https://evil.example/tracker.png" width="10" height="10" />
      <circle cx="50" cy="50" r="20" fill="#0F766E" />
    </svg>
  `;

  const sanitized = sanitizeSvgMarkup(malicious, '1:1');
  assert.ok(!sanitized.includes('<script'));
  assert.ok(!sanitized.includes('foreignObject'));
  assert.ok(!sanitized.includes('onload'));
  assert.ok(!sanitized.includes('onclick'));
  assert.ok(!sanitized.includes('javascript:'));
  assert.ok(!sanitized.includes('https://evil.example'));
  assert.ok(sanitized.includes('<circle cx="50" cy="50" r="20" fill="#0F766E" />'));
  assert.ok(sanitized.includes('xmlns="http://www.w3.org/2000/svg"'));
});

test('sanitizeSvgMarkup returns safe fallback when input has no svg root', () => {
  const fallback = sanitizeSvgMarkup('<div>not an svg</div>', '16:9');
  assert.ok(fallback.startsWith('<svg'));
  assert.ok(fallback.includes('viewBox="0 0 1200 675"'));
});

test('svgToDataUrl produces a valid utf-8 svg data URL', () => {
  const url = svgToDataUrl('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'));
});
