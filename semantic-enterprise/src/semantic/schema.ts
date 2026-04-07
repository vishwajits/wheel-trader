import { z } from "zod";

/** Core building blocks: entities, dimensions, measures, metrics (see semantic model YAML). */

const relationshipSchema = z.object({
  to_entity: z.string(),
  join: z.string(),
});

const entitySchema = z.object({
  primary_key: z.string(),
  table_ref: z.string(),
  relationships: z.record(relationshipSchema).optional(),
});

const dimensionSchema = z.object({
  entity: z.string(),
  expression: z.string(),
  description: z.string().optional(),
});

const measureSchema = z.object({
  entity: z.string(),
  expression: z.string(),
  description: z.string().optional(),
});

const metricSchema = z.object({
  description: z.string().optional(),
  formula: z.string(),
  default_dimensions: z.array(z.string()).optional(),
  owner_team: z.string().optional(),
  freshness_sla_minutes: z.number().optional(),
});

export const semanticModelSchema = z.object({
  version: z.string(),
  namespace: z.string(),
  entities: z.record(entitySchema),
  dimensions: z.record(dimensionSchema),
  measures: z.record(measureSchema),
  metrics: z.record(metricSchema),
});

export type SemanticModel = z.infer<typeof semanticModelSchema>;
export type MetricName = keyof SemanticModel["metrics"] & string;
