import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Executable architecture rules (SPEC §2, §14).
 *
 * CLAUDE.md requires the domain-purity rule to be machine-checked, because the
 * failure it prevents is invisible in review: the domain quietly acquires a
 * framework dependency and nobody notices until it needs to be ported or tested
 * in isolation. This normally lives in an ESLint config; config writes are
 * blocked in this environment, so the check runs here instead — see
 * docs/DECISIONS.md.
 *
 * Resolving specifiers to absolute paths makes this stricter than a lint rule
 * would be: `../../../db/client` is caught by construction rather than by
 * enumerating one glob per nesting depth.
 */

const SRC_DIR = resolve(import.meta.dirname);
const DOMAIN_DIR = join(SRC_DIR, 'domain');

/** Runtime packages that would tie the domain to a framework or to I/O. */
const DOMAIN_FORBIDDEN_PACKAGES = [
  'next',
  'react',
  'react-dom',
  'server-only',
  'drizzle-orm',
  'drizzle-kit',
  '@libsql/client',
  'grammy',
  '@modelcontextprotocol/sdk',
  'node-cron',
  'zod',
  'clsx',
  'tailwind-merge',
];

/** Layers that must reach business logic through `services/`, never the DB. */
const SERVICES_ONLY_LAYERS = ['app', 'mcp', 'bot', 'components', 'retailers'];

type SourceFile = {
  readonly absolutePath: string;
  readonly displayPath: string;
  readonly specifiers: readonly string[];
};

/**
 * Removes comments while leaving string literals intact.
 *
 * Necessary rather than fussy: matching `from '...'` against raw source treats
 * ordinary prose as an import. A doc comment containing `distinct from "zero"`
 * reported `domain/kcal.ts imports 'zero'` — a rule that cries wolf gets
 * disabled, so it has to read code and not comments.
 *
 * Newlines inside comments are preserved so line-anchored patterns still line up.
 */
export function stripComments(source: string): string {
  type Mode = 'code' | 'lineComment' | 'blockComment' | 'single' | 'double' | 'template';

  const QUOTE_MODE: Readonly<Record<string, Mode>> = {
    "'": 'single',
    '"': 'double',
    '`': 'template',
  };
  const MODE_QUOTE: Readonly<Record<string, string>> = {
    single: "'",
    double: '"',
    template: '`',
  };

  let result = '';
  let mode: Mode = 'code';
  let index = 0;

  while (index < source.length) {
    const char = source[index] ?? '';
    const next = source[index + 1];

    if (mode === 'code') {
      if (char === '/' && next === '/') {
        mode = 'lineComment';
        index += 2;
        continue;
      }
      if (char === '/' && next === '*') {
        mode = 'blockComment';
        index += 2;
        continue;
      }
      const quoted = QUOTE_MODE[char];
      if (quoted !== undefined) mode = quoted;
      result += char;
      index += 1;
      continue;
    }

    if (mode === 'lineComment') {
      if (char === '\n') {
        mode = 'code';
        result += char;
      }
      index += 1;
      continue;
    }

    if (mode === 'blockComment') {
      if (char === '*' && next === '/') {
        mode = 'code';
        index += 2;
        continue;
      }
      if (char === '\n') result += char;
      index += 1;
      continue;
    }

    // Inside a string literal: copy verbatim, honouring escapes.
    if (char === '\\') {
      result += char + (next ?? '');
      index += 2;
      continue;
    }
    if (char === MODE_QUOTE[mode]) mode = 'code';
    result += char;
    index += 1;
  }

  return result;
}

/**
 * Import specifiers in a source file.
 *
 * Two patterns cover every form actually used: anything after `from`, inside
 * `import(...)` or inside `require(...)`, plus bare side-effect imports which
 * have no `from` clause.
 */
export function parseSpecifiers(rawSource: string): readonly string[] {
  const source = stripComments(rawSource);
  const withClause = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;
  const sideEffect = /^\s*import\s+['"]([^'"]+)['"]/gm;

  const found = new Set<string>();
  for (const pattern of [withClause, sideEffect]) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier !== undefined) found.add(specifier);
    }
  }
  return [...found];
}

function collectSourceFiles(dir: string): readonly SourceFile[] {
  if (!existsSync(dir)) return [];

  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.ts') || entry.endsWith('.tsx'))
    .map((entry) => {
      const absolutePath = join(dir, entry);
      return {
        absolutePath,
        displayPath: relative(SRC_DIR, absolutePath),
        specifiers: parseSpecifiers(readFileSync(absolutePath, 'utf8')),
      };
    });
}

/** Absolute path a specifier points at, or `null` for a bare package name. */
function resolveSpecifier(fromFile: string, specifier: string): string | null {
  if (specifier.startsWith('@/')) return join(SRC_DIR, specifier.slice('@/'.length));
  if (specifier.startsWith('.')) return resolve(dirname(fromFile), specifier);
  return null;
}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** True when `specifier` is `pkg` itself or a subpath of it. */
function matchesPackage(specifier: string, pkg: string): boolean {
  return specifier === pkg || specifier.startsWith(`${pkg}/`);
}

/** Human-readable "file imports specifier" lines; empty means compliant. */
type Violation = string;

function report(file: SourceFile, specifier: string): Violation {
  return `${file.displayPath} imports '${specifier}'`;
}

/** Flags imports of any listed package, including subpath imports. */
export function findPackageViolations(
  files: readonly SourceFile[],
  packages: readonly string[],
): readonly Violation[] {
  return files.flatMap((file) =>
    file.specifiers
      .filter((specifier) => packages.some((pkg) => matchesPackage(specifier, pkg)))
      .map((specifier) => report(file, specifier)),
  );
}

/** Flags `node:*` imports — the domain performs no I/O at all. */
export function findBuiltinViolations(
  files: readonly SourceFile[],
): readonly Violation[] {
  return files.flatMap((file) =>
    file.specifiers
      .filter((specifier) => specifier.startsWith('node:'))
      .map((specifier) => report(file, specifier)),
  );
}

/** Flags imports that resolve OUTSIDE `boundaryDir`, at any nesting depth. */
export function findEscapingViolations(
  files: readonly SourceFile[],
  boundaryDir: string,
): readonly Violation[] {
  return files.flatMap((file) =>
    file.specifiers
      .filter((specifier) => {
        const resolved = resolveSpecifier(file.absolutePath, specifier);
        return resolved !== null && !isInside(boundaryDir, resolved);
      })
      .map((specifier) => report(file, specifier)),
  );
}

/** Flags imports that resolve INTO `targetDir`, at any nesting depth. */
export function findReachingViolations(
  files: readonly SourceFile[],
  targetDir: string,
): readonly Violation[] {
  return files.flatMap((file) =>
    file.specifiers
      .filter((specifier) => {
        const resolved = resolveSpecifier(file.absolutePath, specifier);
        return resolved !== null && isInside(targetDir, resolved);
      })
      .map((specifier) => report(file, specifier)),
  );
}

/** Flags bare package imports that `isAllowed` does not permit. */
export function findBarePackageViolations(
  files: readonly SourceFile[],
  isAllowed: (specifier: string, file: SourceFile) => boolean,
): readonly Violation[] {
  return files.flatMap((file) =>
    file.specifiers
      .filter((specifier) => resolveSpecifier(file.absolutePath, specifier) === null)
      .filter((specifier) => !isAllowed(specifier, file))
      .map((specifier) => report(file, specifier)),
  );
}

const DB_DIR = join(SRC_DIR, 'db');
const domainFiles = collectSourceFiles(DOMAIN_DIR);

describe('src/domain is pure TypeScript', () => {
  it('has files to check', () => {
    // Guards against the whole suite passing because the glob broke.
    expect(domainFiles.length).toBeGreaterThan(5);
  });

  it('imports no framework or I/O package', () => {
    expect(findPackageViolations(domainFiles, DOMAIN_FORBIDDEN_PACKAGES)).toEqual([]);
  });

  it('imports no Node built-in', () => {
    expect(findBuiltinViolations(domainFiles)).toEqual([]);
  });

  it('never reaches outside src/domain', () => {
    expect(findEscapingViolations(domainFiles, DOMAIN_DIR)).toEqual([]);
  });

  it('only allows the test runner as an external dependency, and only in tests', () => {
    const violations = findBarePackageViolations(
      domainFiles,
      (specifier, file) =>
        file.displayPath.endsWith('.test.ts') && matchesPackage(specifier, 'vitest'),
    );

    expect(violations).toEqual([]);
  });
});

describe('services/ is the only entry point to business logic', () => {
  it.each(SERVICES_ONLY_LAYERS)('src/%s does not touch the database directly', (layer) => {
    const files = collectSourceFiles(join(SRC_DIR, layer));
    expect(findReachingViolations(files, DB_DIR)).toEqual([]);
  });

  it.each(SERVICES_ONLY_LAYERS)('src/%s does not import an ORM directly', (layer) => {
    const files = collectSourceFiles(join(SRC_DIR, layer));
    expect(findPackageViolations(files, ['drizzle-orm', '@libsql/client'])).toEqual([]);
  });
});

/**
 * Proves each rule actually fires.
 *
 * Without these, every assertion above would keep passing if a predicate were
 * broken or a path constant were wrong — a boundary check that cannot fail is
 * worse than none, because it advertises safety it does not provide.
 */
describe('the rules detect violations', () => {
  function fakeFile(displayPath: string, specifiers: readonly string[]): SourceFile {
    return { absolutePath: join(SRC_DIR, displayPath), displayPath, specifiers };
  }

  it('flags a forbidden package and its subpaths', () => {
    expect(
      findPackageViolations([fakeFile('domain/units.ts', ['next'])], ['next']),
    ).toEqual(["domain/units.ts imports 'next'"]);

    expect(
      findPackageViolations(
        [fakeFile('domain/units.ts', ['drizzle-orm/sqlite-core'])],
        ['drizzle-orm'],
      ),
    ).toHaveLength(1);
  });

  it('does not flag a package that merely shares a prefix', () => {
    expect(
      findPackageViolations([fakeFile('domain/units.ts', ['nextish'])], ['next']),
    ).toEqual([]);
  });

  it('flags a Node built-in', () => {
    expect(findBuiltinViolations([fakeFile('domain/units.ts', ['node:fs'])])).toHaveLength(
      1,
    );
  });

  it('flags a relative escape and an alias escape', () => {
    expect(
      findEscapingViolations([fakeFile('domain/units.ts', ['../db/client'])], DOMAIN_DIR),
    ).toHaveLength(1);

    expect(
      findEscapingViolations([fakeFile('domain/units.ts', ['@/services/dishes'])], DOMAIN_DIR),
    ).toHaveLength(1);
  });

  it('allows an in-domain import from a nested directory', () => {
    // The case a depth-indexed glob rule gets wrong: from domain/generator/,
    // '../units' is legal, while '../../db/client' is not.
    expect(
      findEscapingViolations(
        [fakeFile('domain/generator/scoring.ts', ['../units', '../types'])],
        DOMAIN_DIR,
      ),
    ).toEqual([]);

    expect(
      findEscapingViolations(
        [fakeFile('domain/generator/scoring.ts', ['../../db/client'])],
        DOMAIN_DIR,
      ),
    ).toHaveLength(1);
  });

  it('flags a UI file reaching into the database layer', () => {
    expect(
      findReachingViolations([fakeFile('app/page.tsx', ['@/db/client'])], DB_DIR),
    ).toHaveLength(1);

    expect(
      findReachingViolations(
        [fakeFile('app/dishes/page.tsx', ['../../db/schema'])],
        DB_DIR,
      ),
    ).toHaveLength(1);
  });

  it('allows a UI file to use services and the domain', () => {
    expect(
      findReachingViolations(
        [fakeFile('app/page.tsx', ['@/services/menus', '@/domain/dates', 'react'])],
        DB_DIR,
      ),
    ).toEqual([]);
  });

  it('flags a bare package the allow-list does not permit', () => {
    const isVitestInTest = (specifier: string, file: SourceFile): boolean =>
      file.displayPath.endsWith('.test.ts') && matchesPackage(specifier, 'vitest');

    expect(
      findBarePackageViolations([fakeFile('domain/units.ts', ['vitest'])], isVitestInTest),
    ).toHaveLength(1);

    expect(
      findBarePackageViolations(
        [fakeFile('domain/units.test.ts', ['vitest'])],
        isVitestInTest,
      ),
    ).toEqual([]);
  });
});

describe('specifier parsing', () => {
  it('finds every import form the rules depend on', () => {
    const source = [
      "import a from 'pkg-a';",
      "import type { B } from './b';",
      "export { C } from '@/c';",
      "const d = await import('pkg-d');",
      "const e = require('pkg-e');",
      "import 'pkg-f';",
    ].join('\n');

    expect([...parseSpecifiers(source)].sort()).toEqual([
      './b',
      '@/c',
      'pkg-a',
      'pkg-d',
      'pkg-e',
      'pkg-f',
    ]);
  });

  it('ignores prose in comments that reads like an import', () => {
    const source = [
      '/**',
      ' * Keep "unknown" distinct from "zero" all the way up.',
      ' * Values come from \'somewhere\' conceptually.',
      ' */',
      "// import fake from 'not-real';",
      "import real from 'pkg-real';",
    ].join('\n');

    expect(parseSpecifiers(source)).toEqual(['pkg-real']);
  });

  it('does not mistake a division or a string for a comment', () => {
    const source = ["const ratio = total / 100; // fine", "import x from 'pkg-x';"].join(
      '\n',
    );

    expect(parseSpecifiers(source)).toEqual(['pkg-x']);
  });
});

describe('stripComments', () => {
  it('removes line and block comments', () => {
    expect(stripComments('const a = 1; // trailing').trim()).toBe('const a = 1;');
    expect(stripComments('const /* inline */ b = 2;')).toBe('const  b = 2;');
  });

  it('preserves string contents that look like comments', () => {
    expect(stripComments("const url = 'https://example.com/a';")).toBe(
      "const url = 'https://example.com/a';",
    );
    expect(stripComments('const s = "/* not a comment */";')).toBe(
      'const s = "/* not a comment */";',
    );
  });

  it('honours escapes inside strings', () => {
    expect(stripComments("const q = 'it\\'s // fine';")).toBe("const q = 'it\\'s // fine';");
  });

  it('keeps line numbers stable across a multi-line comment', () => {
    const source = ['a;', '/*', ' x', '*/', 'b;'].join('\n');
    expect(stripComments(source).split('\n')).toHaveLength(5);
  });
});
