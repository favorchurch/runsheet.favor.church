import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(__dirname, '..', '..');
const DIRS = ['src/server-actions', 'src/v3/actions/server'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

function isUseServer(source: ts.SourceFile): boolean {
  const first = source.statements[0];
  return (
    !!first &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use server'
  );
}

// Turbopack puts every named export of a 'use server' module in the generated action manifest, including
// type re-exports it cannot find at runtime ("Export X doesn't exist in target module"). Types stay at their source.
function typeReExports(source: ts.SourceFile): string[] {
  return source.statements.flatMap((statement) => {
    if (!ts.isExportDeclaration(statement)) return [];
    const clause = statement.exportClause;
    const hasTypeSpecifier = !!clause && ts.isNamedExports(clause) && clause.elements.some((e) => e.isTypeOnly);
    return statement.isTypeOnly || hasTypeSpecifier ? [statement.getText(source)] : [];
  });
}

describe("'use server' modules", () => {
  const files = DIRS.flatMap((dir) => sourceFiles(join(ROOT, dir)));

  it('finds the server-action modules', () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it('do not re-export types', () => {
    const offenders: Record<string, string[]> = {};
    for (const file of files) {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
      if (!isUseServer(source)) continue;
      const found = typeReExports(source);
      if (found.length) offenders[relative(ROOT, file)] = found;
    }
    expect(offenders).toEqual({});
  });
});
