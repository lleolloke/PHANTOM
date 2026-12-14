import path from 'node:path';
import { Project, type SourceFile, ts } from 'ts-morph';
import type { ParseError, ScannedFile } from './types.js';

export interface LoadedProject {
  project: Project;
  sourceFiles: SourceFile[];
  /** Relative POSIX file path for each parsed source file. */
  relativePaths: Map<SourceFile, string>;
  files: ScannedFile[];
  parseErrors: ParseError[];
}

/**
 * Creates a standalone ts-morph project. We intentionally ignore the scanned
 * project's tsconfig: PHANTOM must scan files even when the project cannot be
 * type-checked, and only syntactic diagnostics are relevant here.
 */
function createProject(): Project {
  return new Project({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: {
      allowJs: true,
      checkJs: false,
      noEmit: true,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      esModuleInterop: true,
      allowSyntheticDefaultImports: true,
      resolveJsonModule: true,
      skipLibCheck: true,
      strict: false,
      types: [],
    },
  });
}

function flattenDiagnosticMessage(message: string | ts.DiagnosticMessageChain): string {
  return typeof message === 'string'
    ? message
    : ts.flattenDiagnosticMessageText(message, ' ');
}

/**
 * Loads every discovered file into one ts-morph project so imports between
 * scanned files can be resolved. Syntax errors are recorded but never abort the
 * scan; malformed files are still analyzed on a best-effort basis.
 */
export function loadProject(root: string, relativeFilePaths: string[]): LoadedProject {
  const project = createProject();
  const relativePaths = new Map<SourceFile, string>();
  const files: ScannedFile[] = [];
  const parseErrors: ParseError[] = [];
  const parsedFiles: SourceFile[] = [];

  for (const relativePath of relativeFilePaths) {
    const absolutePath = path.join(root, relativePath);
    try {
      const sourceFile = project.addSourceFileAtPath(absolutePath);
      relativePaths.set(sourceFile, relativePath);
      parsedFiles.push(sourceFile);
      files.push({ path: relativePath, parsed: true, syntaxErrorCount: 0 });
    } catch (error) {
      files.push({ path: relativePath, parsed: false, syntaxErrorCount: 0 });
      parseErrors.push({
        file: relativePath,
        line: 1,
        column: 1,
        message: `Unable to read file: ${error instanceof Error ? error.message : String(error)}`,
      });
    }
  }

  let program: ReturnType<Project['getProgram']> | undefined;
  try {
    program = project.getProgram();
  } catch (error) {
    parseErrors.push({
      file: '.',
      line: 1,
      column: 1,
      message: `Unable to create a TypeScript program: ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  }

  if (program) {
    for (const sourceFile of parsedFiles) {
      const relativePath = relativePaths.get(sourceFile) ?? sourceFile.getBaseName();
      let diagnostics: ReturnType<typeof program.getSyntacticDiagnostics>;
      try {
        diagnostics = program.getSyntacticDiagnostics(sourceFile);
      } catch (error) {
        parseErrors.push({
          file: relativePath,
          line: 1,
          column: 1,
          message: `Unable to compute syntax diagnostics: ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
        continue;
      }

      const fileRecord = files.find((file) => file.path === relativePath);
      for (const diagnostic of diagnostics) {
        const start = diagnostic.getStart() ?? 0;
        const { line, character } =
          sourceFile.compilerNode.getLineAndCharacterOfPosition(start);
        const message = flattenDiagnosticMessage(
          diagnostic.compilerObject.messageText,
        );
        parseErrors.push({
          file: relativePath,
          line: line + 1,
          // TypeScript reports a zero-based character offset; PHANTOM
          // documents 1-based columns consistently with handler locations.
          column: character + 1,
          message: `TS${diagnostic.getCode()}: ${message}`,
        });
        if (fileRecord) fileRecord.syntaxErrorCount += 1;
      }
    }
  }

  return {
    project,
    sourceFiles: parsedFiles,
    relativePaths,
    files,
    parseErrors,
  };
}
