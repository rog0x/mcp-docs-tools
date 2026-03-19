import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

interface MarkerComment {
  type: "TODO" | "FIXME" | "HACK" | "NOTE" | "XXX" | "BUG" | "OPTIMIZE";
  line: number;
  text: string;
}

interface UndocumentedFunction {
  name: string;
  line: number;
  signature: string;
}

interface AnalysisResult {
  totalLines: number;
  codeLines: number;
  commentLines: number;
  blankLines: number;
  commentRatio: number;
  singleLineComments: number;
  multiLineComments: number;
  jsdocComments: number;
  markers: MarkerComment[];
  undocumentedFunctions: UndocumentedFunction[];
  suggestions: string[];
}

function analyzeCodeComments(code: string, language: string): AnalysisResult {
  const lines = code.split("\n");
  const totalLines = lines.length;

  let codeLines = 0;
  let commentLines = 0;
  let blankLines = 0;
  let singleLineComments = 0;
  let multiLineComments = 0;
  let jsdocComments = 0;

  const markers: MarkerComment[] = [];
  const undocumentedFunctions: UndocumentedFunction[] = [];

  // Determine comment syntax based on language
  const singleLinePrefix = getSingleLinePrefix(language);
  const multiLineStart = getMultiLineStart(language);
  const multiLineEnd = getMultiLineEnd(language);

  let inMultiLineComment = false;
  let inJSDoc = false;
  let multiLineBlockCount = 0;

  // Track if previous line(s) had doc comments for function detection
  let lastDocCommentEnd = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed === "") {
      blankLines++;
      continue;
    }

    // Check for multi-line comment boundaries
    if (!inMultiLineComment) {
      if (multiLineStart && trimmed.startsWith("/**")) {
        inMultiLineComment = true;
        inJSDoc = true;
        commentLines++;
        checkForMarkers(trimmed, i + 1, markers);
        if (multiLineEnd && trimmed.includes(multiLineEnd) && trimmed !== "/**") {
          inMultiLineComment = false;
          lastDocCommentEnd = i;
          jsdocComments++;
          inJSDoc = false;
        }
        continue;
      } else if (multiLineStart && trimmed.startsWith(multiLineStart)) {
        inMultiLineComment = true;
        inJSDoc = false;
        multiLineBlockCount++;
        commentLines++;
        checkForMarkers(trimmed, i + 1, markers);
        if (multiLineEnd && trimmed.includes(multiLineEnd) && trimmed !== multiLineStart) {
          inMultiLineComment = false;
        }
        continue;
      }
    }

    if (inMultiLineComment) {
      commentLines++;
      checkForMarkers(trimmed, i + 1, markers);
      if (multiLineEnd && trimmed.includes(multiLineEnd)) {
        inMultiLineComment = false;
        if (inJSDoc) {
          jsdocComments++;
          lastDocCommentEnd = i;
          inJSDoc = false;
        }
      }
      continue;
    }

    // Check for single-line comments
    if (singleLinePrefix && trimmed.startsWith(singleLinePrefix)) {
      commentLines++;
      singleLineComments++;
      checkForMarkers(trimmed, i + 1, markers);
      continue;
    }

    // It's a code line (may contain inline comments)
    codeLines++;

    // Check for inline comments
    if (singleLinePrefix) {
      const inlineIdx = findInlineComment(trimmed, singleLinePrefix);
      if (inlineIdx >= 0) {
        const inlineComment = trimmed.slice(inlineIdx);
        checkForMarkers(inlineComment, i + 1, markers);
      }
    }

    // Check if this is a function definition without preceding doc comment
    const funcMatch = detectFunctionDeclaration(trimmed, language);
    if (funcMatch) {
      const hasDoc = lastDocCommentEnd >= i - 2 && lastDocCommentEnd >= 0;
      // Also check if previous line is a single-line comment
      const prevLine = i > 0 ? lines[i - 1].trim() : "";
      const hasSingleLineDoc = singleLinePrefix ? prevLine.startsWith(singleLinePrefix) : false;

      if (!hasDoc && !hasSingleLineDoc) {
        undocumentedFunctions.push({
          name: funcMatch.name,
          line: i + 1,
          signature: funcMatch.signature,
        });
      }
    }
  }

  // Handle unclosed multi-line comments
  multiLineComments = multiLineBlockCount;

  const commentRatio = codeLines > 0 ? Math.round((commentLines / codeLines) * 100) / 100 : 0;

  // Generate suggestions
  const suggestions: string[] = [];

  if (commentRatio < 0.1 && codeLines > 20) {
    suggestions.push(
      `Low comment-to-code ratio (${commentRatio}). Consider adding more documentation comments, especially for public APIs.`
    );
  }

  if (undocumentedFunctions.length > 0) {
    suggestions.push(
      `Found ${undocumentedFunctions.length} function(s) without documentation comments. Add JSDoc/docstring comments for: ${undocumentedFunctions.map((f) => f.name).join(", ")}.`
    );
  }

  const todos = markers.filter((m) => m.type === "TODO");
  if (todos.length > 5) {
    suggestions.push(
      `High number of TODO comments (${todos.length}). Consider creating issues for tracking and resolving them.`
    );
  }

  const fixmes = markers.filter((m) => m.type === "FIXME");
  if (fixmes.length > 0) {
    suggestions.push(
      `Found ${fixmes.length} FIXME comment(s) indicating known bugs. These should be prioritized for fixing.`
    );
  }

  const hacks = markers.filter((m) => m.type === "HACK");
  if (hacks.length > 0) {
    suggestions.push(
      `Found ${hacks.length} HACK comment(s) indicating workarounds. Consider refactoring these areas.`
    );
  }

  if (jsdocComments === 0 && codeLines > 50 && (language === "typescript" || language === "javascript")) {
    suggestions.push("No JSDoc comments found. Adding JSDoc comments improves IDE support and documentation generation.");
  }

  if (commentRatio > 0.8) {
    suggestions.push(
      "Very high comment-to-code ratio. Some comments may be redundant or the code could be self-documenting."
    );
  }

  return {
    totalLines,
    codeLines,
    commentLines,
    blankLines,
    commentRatio,
    singleLineComments,
    multiLineComments,
    jsdocComments,
    markers,
    undocumentedFunctions,
    suggestions,
  };
}

function getSingleLinePrefix(language: string): string | null {
  switch (language.toLowerCase()) {
    case "javascript":
    case "typescript":
    case "java":
    case "c":
    case "cpp":
    case "csharp":
    case "go":
    case "rust":
    case "swift":
    case "kotlin":
    case "dart":
      return "//";
    case "python":
    case "ruby":
    case "shell":
    case "bash":
    case "yaml":
    case "toml":
      return "#";
    case "lua":
      return "--";
    case "sql":
      return "--";
    default:
      return "//";
  }
}

function getMultiLineStart(language: string): string | null {
  switch (language.toLowerCase()) {
    case "javascript":
    case "typescript":
    case "java":
    case "c":
    case "cpp":
    case "csharp":
    case "go":
    case "rust":
    case "swift":
    case "kotlin":
    case "dart":
    case "css":
      return "/*";
    case "python":
      return '"""';
    case "html":
    case "xml":
      return "<!--";
    default:
      return "/*";
  }
}

function getMultiLineEnd(language: string): string | null {
  switch (language.toLowerCase()) {
    case "javascript":
    case "typescript":
    case "java":
    case "c":
    case "cpp":
    case "csharp":
    case "go":
    case "rust":
    case "swift":
    case "kotlin":
    case "dart":
    case "css":
      return "*/";
    case "python":
      return '"""';
    case "html":
    case "xml":
      return "-->";
    default:
      return "*/";
  }
}

function checkForMarkers(text: string, lineNumber: number, markers: MarkerComment[]): void {
  const markerTypes = ["TODO", "FIXME", "HACK", "NOTE", "XXX", "BUG", "OPTIMIZE"] as const;
  for (const markerType of markerTypes) {
    const regex = new RegExp(`\\b${markerType}\\b[:\\s]*(.*)`, "i");
    const match = text.match(regex);
    if (match) {
      markers.push({
        type: markerType,
        line: lineNumber,
        text: match[1]?.trim() || "",
      });
    }
  }
}

function findInlineComment(line: string, prefix: string): number {
  let inString = false;
  let stringChar = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inString) {
      if (ch === stringChar && line[i - 1] !== "\\") inString = false;
    } else {
      if (ch === '"' || ch === "'" || ch === "`") {
        inString = true;
        stringChar = ch;
      } else if (line.slice(i, i + prefix.length) === prefix) {
        return i;
      }
    }
  }
  return -1;
}

function detectFunctionDeclaration(
  line: string,
  language: string
): { name: string; signature: string } | null {
  const lang = language.toLowerCase();
  let match: RegExpMatchArray | null;

  if (lang === "javascript" || lang === "typescript") {
    // function declarations
    match = line.match(/(?:export\s+)?(?:async\s+)?function\s*\*?\s+(\w+)\s*\(/);
    if (match) return { name: match[1], signature: line.trim() };

    // Arrow / method shorthand: const name = or name(
    match = line.match(/(?:export\s+)?(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s*)?\(/);
    if (match) return { name: match[1], signature: line.trim() };

    // Class method
    match = line.match(/^\s*(?:async\s+)?(\w+)\s*\([^)]*\)\s*[:{]/);
    if (match && !["if", "for", "while", "switch", "catch", "return", "else"].includes(match[1])) {
      return { name: match[1], signature: line.trim() };
    }
  } else if (lang === "python") {
    match = line.match(/^\s*(?:async\s+)?def\s+(\w+)\s*\(/);
    if (match) return { name: match[1], signature: line.trim() };
  } else if (lang === "go") {
    match = line.match(/^func\s+(\w+)\s*\(/);
    if (match) return { name: match[1], signature: line.trim() };
  } else if (lang === "rust") {
    match = line.match(/^\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)\s*[<(]/);
    if (match) return { name: match[1], signature: line.trim() };
  } else if (lang === "java" || lang === "csharp" || lang === "kotlin") {
    match = line.match(
      /(?:public|private|protected|static|final|abstract|override|suspend)?\s*(?:\w+\s+)*(\w+)\s*\([^)]*\)\s*[:{]/
    );
    if (match && !["if", "for", "while", "switch", "catch", "return"].includes(match[1])) {
      return { name: match[1], signature: line.trim() };
    }
  }

  return null;
}

export function registerCodeCommentAnalyzer(server: McpServer): void {
  server.tool(
    "analyze_code_comments",
    "Analyze code comments: compute comment-to-code ratio, find TODO/FIXME/HACK markers, detect functions without documentation, and suggest where docs are needed.",
    {
      code: z.string().describe("The source code to analyze"),
      language: z
        .string()
        .optional()
        .default("typescript")
        .describe(
          "Programming language of the code (e.g. 'typescript', 'python', 'go', 'rust', 'java')"
        ),
    },
    async ({ code, language }) => {
      try {
        const result = analyzeCodeComments(code, language);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: `Error analyzing comments: ${message}` }],
          isError: true,
        };
      }
    }
  );
}
