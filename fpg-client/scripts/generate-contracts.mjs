import { readFile, writeFile } from "node:fs/promises";

// Generate component types from the server's published OpenAPI schema.
const source = process.argv[2] ?? "http://localhost:8000/openapi.json";
const schema = source.startsWith("http")
  ? await fetch(source).then((response) => {
      if (!response.ok) throw new Error(`OpenAPI request failed: ${response.status}`);
      return response.json();
    })
  : JSON.parse(await readFile(source, "utf8"));

function type(node) {
  if (node.$ref) return `components[${JSON.stringify(node.$ref.split("/").at(-1))}]`;
  if (node.const !== undefined) return JSON.stringify(node.const);
  if (node.enum) return node.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (node.anyOf || node.oneOf) return (node.anyOf ?? node.oneOf).map(type).join(" | ");
  if (node.type === "array") return `Array<${type(node.items)}> `;
  if (node.type === "object" || node.properties || node.additionalProperties) {
    const required = new Set(node.required ?? []);
    const fields = Object.entries(node.properties ?? {}).map(([name, value]) =>
      `${JSON.stringify(name)}${required.has(name) ? "" : "?"}: ${type(value)};`);
    if (node.additionalProperties === true) fields.push("[key: string]: unknown;");
    else if (typeof node.additionalProperties === "object") fields.push(`[key: string]: ${type(node.additionalProperties)};`);
    return fields.length ? `{ ${fields.join(" ")} }` : "Record<string, unknown>";
  }
  return ({ string: "string", integer: "number", number: "number", boolean: "boolean", null: "null" })[node.type] ?? "unknown";
}

const entries = Object.entries(schema.components.schemas).map(([name, value]) => `  ${JSON.stringify(name)}: ${type(value)};`);
await writeFile(new URL("../src/service/openapi.generated.ts", import.meta.url),
  `// Generated from the FPG Server OpenAPI schema. Do not edit.\nexport interface components {\n${entries.join("\n")}\n}\n`);
