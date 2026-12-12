/**
 * Minimal, dependency-free matcher for workspace globs ("packages/*", "apps/**", "!**\/test/**").
 * Supports `*`, `**`, `?` and `{a,b}` within segments. Patterns are matched against POSIX relative paths.
 */
export function globToRegExp(pattern: string): RegExp {
  let p = pattern.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (p === '') p = '.';
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i]!;
    if (c === '*') {
      if (p[i + 1] === '*') {
        const atSegStart = i === 0 || p[i - 1] === '/';
        const atSegEnd = p[i + 2] === '/' || i + 2 === p.length;
        if (atSegStart && atSegEnd) {
          re += p[i + 2] === '/' ? '(?:[^/]+/)*' : '.*';
          i += p[i + 2] === '/' ? 2 : 1;
          continue;
        }
      }
      re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') {
      const end = p.indexOf('}', i);
      if (end === -1) re += '\\{';
      else {
        re += `(?:${p
          .slice(i + 1, end)
          .split(',')
          .map((s) => s.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
          .join('|')})`;
        i = end;
      }
    } else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** Returns directories (from `dirs`) matched by the include patterns and not by negated ones. */
export function matchWorkspaceDirs(patterns: string[], dirs: string[]): string[] {
  const inc = patterns.filter((p) => !p.startsWith('!')).map(globToRegExp);
  const exc = patterns.filter((p) => p.startsWith('!')).map((p) => globToRegExp(p.slice(1)));
  return dirs.filter((d) => inc.some((r) => r.test(d)) && !exc.some((r) => r.test(d))).sort();
}
