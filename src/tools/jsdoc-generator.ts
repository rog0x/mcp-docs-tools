import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

interface ParsedParam {
  name: string;
  type: string;
  optional: boolean;
  defaultValue?: string;
}

interface ParsedFunction {
  name: string;
  params: ParsedParam[];
  returnType: string;
  isAsync: boolean;
  isGenerator: boolean;
}

function parseFunctionSignature(signature: string): ParsedFunction {
  const trimmed = signature.trim();

  const isAsync = /\basync\b/.test(trimmed);
  const isGenerator = /\bfunction\s*\*/.test(trimmed);

  // Extract function name
  const nameMatch = trimmed.match(
    /(?:function\s*\*?\s+|const\s+|let\s+|var\s+)(\w+)/
  );
  const name = nameMatch ? nameMatch[1] : "anonymous";

  // Extract parameters block
  const paramsMatch = trimmed.match(/\(([^)]*)\)/);
  const paramsStr = paramsMatch ? paramsMatch[1].trim() : "";

  const params: ParsedParam[] = [];
  if (paramsStr.length > 0) {
    // Split on commas that are not inside angle brackets or braces
    const rawParams = splitParams(paramsStr);
    for (const raw of rawParams) {
      const p = raw.trim();
      if (!p) continue;

      let optional = false;
      let defaultValue: string | undefined;
      let paramName: string;
      let type = "any";

      // Check for default value
      const defaultMatch = p.match(/^([^=]+)=\s*(.+)$/);
      const baseParam = defaultMatch ? defaultMatch[1].trim() : p;
      if (defaultMatch) {
        defaultValue = defaultMatch[2].trim();
        optional = true;
      }

      // Check for TypeScript type annotation
      const typeMatch = baseParam.match(/^(\w+\??)\s*:\s*(.+)$/);
      if (typeMatch) {
        paramName = typeMatch[1].replace(/\?$/, "");
        type = typeMatch[2].trim();
        if (typeMatch[1].endsWith("?")) optional = true;
      } else {
        // Destructured or rest params
        paramName = baseParam.replace(/^\.\.\./, "");
        if (baseParam.startsWith("...")) {
          type = "any[]";
        }
        // Infer type from default value
        if (defaultValue !== undefined && type === "any") {
          type = inferTypeFromValue(defaultValue);
        }
      }

      params.push({ name: paramName, type, optional, defaultValue });
    }
  }

  // Extract return type
  let returnType = "void";
  const returnMatch = trimmed.match(/\)\s*:\s*([^{=]+)/);
  if (returnMatch) {
    returnType = returnMatch[1].trim();
  }
  if (isAsync && !returnType.startsWith("Promise")) {
    returnType = returnType === "void" ? "Promise<void>" : `Promise<${returnType}>`;
  }
  if (isGenerator && !returnType.startsWith("Generator")) {
    returnType = `Generator<${returnType}>`;
  }

  return { name, params, returnType, isAsync, isGenerator };
}

function splitParams(paramsStr: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of paramsStr) {
    if (ch === "<" || ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === ">" || ch === "}" || ch === "]" || ch === ")") depth--;

    if (ch === "," && depth === 0) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current);
  return result;
}

function inferTypeFromValue(val: string): string {
  if (val === "true" || val === "false") return "boolean";
  if (/^['"`]/.test(val)) return "string";
  if (/^\d+(\.\d+)?$/.test(val)) return "number";
  if (val === "null") return "null";
  if (val === "undefined") return "undefined";
  if (val.startsWith("[")) return "any[]";
  if (val.startsWith("{")) return "object";
  return "any";
}

function generateJSDoc(parsed: ParsedFunction, description: string, includeExample: boolean): string {
  const lines: string[] = [];
  lines.push("/**");
  lines.push(` * ${description || `Performs the ${parsed.name} operation.`}`);

  if (parsed.params.length > 0) {
    lines.push(" *");
    for (const param of parsed.params) {
      const optTag = param.optional ? " (optional)" : "";
      const defTag = param.defaultValue !== undefined ? ` - Defaults to ${param.defaultValue}` : "";
      lines.push(
        ` * @param {${param.type}} ${param.optional ? `[${param.name}]` : param.name} - Description of ${param.name}${optTag}${defTag}`
      );
    }
  }

  if (parsed.returnType && parsed.returnType !== "void" && parsed.returnType !== "Promise<void>") {
    lines.push(` * @returns {${parsed.returnType}} Description of return value`);
  }

  lines.push(` * @throws {Error} If an unexpected condition occurs`);

  if (includeExample) {
    lines.push(" *");
    lines.push(" * @example");
    const args = parsed.params
      .filter((p) => !p.optional)
      .map((p) => exampleValue(p.type))
      .join(", ");
    const call = `${parsed.name}(${args})`;
    if (parsed.isAsync) {
      lines.push(` * const result = await ${call};`);
    } else {
      lines.push(` * const result = ${call};`);
    }
  }

  lines.push(" */");
  return lines.join("\n");
}

function exampleValue(type: string): string {
  switch (type.toLowerCase()) {
    case "string":
      return '"value"';
    case "number":
      return "42";
    case "boolean":
      return "true";
    case "any[]":
    case "array":
      return "[]";
    case "object":
      return "{}";
    default:
      return "value";
  }
}

export function registerJSDocGenerator(server: McpServer): void {
  server.tool(
    "generate_jsdoc",
    "Generate JSDoc/TSDoc comments for a function signature. Parses the signature and produces @param, @returns, @throws, and @example tags.",
    {
      functionSignature: z
        .string()
        .describe("The function signature to document, e.g. 'async function fetchUser(id: string): Promise<User>'"),
      description: z
        .string()
        .optional()
        .describe("Optional description of what the function does"),
      includeExample: z
        .boolean()
        .optional()
        .default(true)
        .describe("Whether to include an @example tag"),
    },
    async ({ functionSignature, description, includeExample }) => {
      try {
        const parsed = parseFunctionSignature(functionSignature);
        const jsdoc = generateJSDoc(parsed, description ?? "", includeExample);

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  jsdoc,
                  parsed: {
                    name: parsed.name,
                    params: parsed.params,
                    returnType: parsed.returnType,
                    isAsync: parsed.isAsync,
                    isGenerator: parsed.isGenerator,
                  },
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          content: [{ type: "text" as const, text: `Error generating JSDoc: ${message}` }],
          isError: true,
        };
      }
    }
  );
}
