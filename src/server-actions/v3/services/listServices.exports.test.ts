import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

it('does not re-export types from the server-action module', () => {
  const filename = join(__dirname, 'listServices.ts');
  const source = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest);
  // Turbopack includes named type re-exports in the generated action manifest.
  const typeReExports = source.statements.flatMap((statement) =>
    ts.isExportDeclaration(statement) && statement.isTypeOnly ? [statement.getText(source)] : [],
  );
  expect(typeReExports).toEqual([]);
});
