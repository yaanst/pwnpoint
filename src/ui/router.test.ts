import { describe, expect, it } from 'vitest';
import { findingHref, matchRoute, routeFromHash, scenarioHref } from './router';

describe('routeFromHash', () => {
  it.each([
    ['', '/'],
    ['#', '/'],
    ['#/settings', '/settings'],
    ['#settings', '/'],
  ])('%j → %j', (hash, route) => {
    expect(routeFromHash(hash)).toBe(route);
  });
});

describe('matchRoute', () => {
  it.each([
    ['/', { name: 'audit' }],
    ['/audit', { name: 'audit' }],
    ['/vulnerabilities', { name: 'findings' }],
    ['/vulnerabilities/abc-123', { name: 'finding', id: 'abc-123' }],
    // Addresses from before the rename still work.
    ['/findings', { name: 'findings' }],
    ['/findings/abc-123', { name: 'finding', id: 'abc-123' }],
    ['/scenarios', { name: 'scenarios' }],
    ['/scenarios/s-1', { name: 'scenario', id: 's-1' }],
    ['/recommendations', { name: 'recommendations' }],
    ['/recommendations/r-1', { name: 'recommendation', id: 'r-1' }],
    ['/recommendations/r-1/x', { name: 'not-found' }],
    ['/recommendations/r-1?from=f%201', { name: 'recommendation', id: 'r-1', from: 'f 1' }],
    ['/findings/f-1?from=x', { name: 'finding', id: 'f-1' }],
    ['/toString/x', { name: 'not-found' }],
    ['/scenarios/%E0%A4%A', { name: 'not-found' }],
    ['/library', { name: 'library' }],
    ['/library/e-1', { name: 'library-entry', id: 'e-1' }],
    ['/library/e-1/x', { name: 'not-found' }],
    ['/report', { name: 'report' }],
    ['/cvss', { name: 'cvss' }],
    ['/settings', { name: 'settings', section: 'appearance' }],
    ['/settings/template', { name: 'settings', section: 'template' }],
    ['/settings/nope', { name: 'not-found' }],
    ['/findings/a/b', { name: 'not-found' }],
    ['/nope', { name: 'not-found' }],
    ['/findings/%E0%A4%A', { name: 'not-found' }],
  ])('%s', (route, page) => {
    expect(matchRoute(route)).toEqual(page);
  });

  it('round-trips vulnerability links', () => {
    const id = 'id with/slash';
    expect(matchRoute(routeFromHash(findingHref(id)))).toEqual({ name: 'finding', id });
    expect(matchRoute(routeFromHash(scenarioHref(id)))).toEqual({ name: 'scenario', id });
  });
});
