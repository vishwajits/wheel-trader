import { readFile } from "node:fs/promises";
import { parse as parseYaml } from "yaml";
import { semanticModelSchema, type SemanticModel } from "./schema.js";

export async function loadSemanticModelFromYaml(
  path: string
): Promise<SemanticModel> {
  const raw = await readFile(path, "utf8");
  const data = parseYaml(raw);
  return semanticModelSchema.parse(data);
}
