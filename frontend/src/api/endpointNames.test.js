import { describe, expect, it } from 'vitest';

// Every feature injects its endpoints into the one `baseApi`. RTK Query keeps the first
// definition of a name and silently ignores later ones, so two features using the same
// name would make one of them call the other's endpoint. This guards against that.
const sources = import.meta.glob('../features/**/*Api.js', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('RTK Query endpoint names', () => {
  it('are unique across every injected API', () => {
    const seen = new Map();
    const duplicates = [];
    for (const [file, source] of Object.entries(sources)) {
      for (const [, name] of source.matchAll(/^\s+(\w+): build\.(?:query|mutation)\(/gm)) {
        if (seen.has(name)) duplicates.push(`${name} (${seen.get(name)} and ${file})`);
        seen.set(name, file);
      }
    }
    expect(seen.size).toBeGreaterThan(20);
    expect(duplicates).toEqual([]);
  });
});
