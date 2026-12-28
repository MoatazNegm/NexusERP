// Module hooks for runtimes that cannot load .ts: compile each source in memory as it is loaded (nothing is written).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND' || !/^\.\.?\//.test(specifier)) throw error;
    // Relative imports without a file ending, as in utils.ts.
    for (const ending of ['.ts', '.js']) {
      try {
        return await nextResolve(specifier + ending, context);
      } catch (next) {
        if (next.code !== 'ERR_MODULE_NOT_FOUND') throw next;
      }
    }
    throw error;
  }
}

export async function load(url, context, nextLoad) {
  if (!url.startsWith('file:') || !url.endsWith('.ts')) return nextLoad(url, context);
  const fileName = fileURLToPath(url);
  const { outputText, diagnostics } = ts.transpileModule(await readFile(fileName, 'utf8'), {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  if (diagnostics.length) {
    throw new SyntaxError(`${fileName}: ${ts.flattenDiagnosticMessageText(diagnostics[0].messageText, '\n')}`);
  }
  return { format: 'module', source: outputText, shortCircuit: true };
}
