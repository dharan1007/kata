import test from 'node:test';
import assert from 'node:assert/strict';
import {landing, pageTurnProgress} from '../src/landing.js';

test('landing retains real workflow destinations and accessible controls', () => {
  const html = landing();
  for (const route of ['/research', '/teach', '/tools', '/dashboard', '/learn', '/developers']) {
    assert.ok(html.includes(`href="${route}"`), route);
  }
  assert.equal((html.match(/data-book-step/g) ?? []).length, 3);
  assert.match(html, /href="#method"/);
  assert.match(html, /data-book-motion hidden aria-pressed="false"/);
  assert.match(html, /data-book-prev aria-label=/);
  assert.match(html, /data-book-next aria-label=/);
  assert.doesNotMatch(html, /\s(?:style|on\w+)\s*=/i);
});

test('page turning clamps before and after the track and handles a single page', () => {
  assert.equal(pageTurnProgress(100, 200, 3), 0);
  assert.equal(pageTurnProgress(-50, 200, 3), 0.5);
  assert.equal(pageTurnProgress(-100, 200, 3), 1);
  assert.equal(pageTurnProgress(-300, 200, 3), 2);
  assert.equal(pageTurnProgress(-100, 0, 1), 0);
});
