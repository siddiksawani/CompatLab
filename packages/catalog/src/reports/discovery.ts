import {
  CLASSIFIER_REVISION,
  compatibilityOutcomeSchema,
  dependencyReportSchema,
  hostedReportSchema,
  normalizedFailureSchema,
  reportCellSchema,
} from "@compatlab/contracts";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { assertionSelectionAllowed } from "../assertions/policy.js";
import type { CatalogReader } from "../database.js";
import { selectionAllowed } from "../policy.js";

export const SITEMAP_PREFIXES = "0123456789abcdef".split("");
export const SITEMAP_LIMIT = 50_000;
const source = sql`FROM reports r JOIN scans s ON s.id=r.scan_id
  JOIN preparations prep ON prep.id=s.preparation_id JOIN package_versions v ON v.id=prep.artifact_id
  JOIN packages p ON p.id=v.package_id JOIN matrices m ON m.id=s.matrix_id`;
const eligible = sql`s.state='completed' AND r.invalidated_at IS NULL AND r.replaced_by IS NULL
  AND ${selectionAllowed} AND ${assertionSelectionAllowed}`;

const previewSchema = hostedReportSchema
  .pick({ id: true, observedAt: true, matrix: true, outcome: true, coverageComplete: true })
  .extend({
    artifact: hostedReportSchema.shape.artifact.pick({ name: true, version: true }),
    preparation: hostedReportSchema.shape.preparation.pick({ outcome: true }),
    cells: z
      .array(
        reportCellSchema.pick({
          profileId: true,
          group: true,
          mode: true,
          outcome: true,
          coverage: true,
        }),
      )
      .min(4)
      .max(64),
  });
export type ReportPreview = z.infer<typeof previewSchema>;

export async function discoverReportPreviews(db: CatalogReader, packageNames: string[]) {
  const names = z.array(z.string().min(1).max(214)).min(1).max(3).parse(packageNames);
  const wanted = sql.join(
    names.map((name, position) => sql`(${name}::text,${position}::int)`),
    sql`, `,
  );
  const result = await db.execute<{ preview: unknown }>(sql`
    SELECT jsonb_build_object(
      'id', chosen.id, 'artifact', jsonb_build_object('name', wanted.name, 'version', chosen.version),
      'observedAt', payload->'observedAt', 'matrix', payload->'matrix',
      'outcome', payload->'outcome', 'coverageComplete', payload->'coverageComplete',
      'preparation', jsonb_build_object('outcome', payload->'preparation'->'outcome'),
      'cells', (SELECT jsonb_agg(jsonb_build_object(
        'profileId', cell->'profileId', 'group', cell->'group', 'mode', cell->'mode',
        'outcome', cell->'outcome', 'coverage', cell->'coverage') ORDER BY position)
        FROM jsonb_array_elements(payload->'cells') WITH ORDINALITY AS entries(cell, position))
    ) AS preview
    FROM (VALUES ${wanted}) AS wanted(name, position)
    CROSS JOIN LATERAL (
      SELECT r.id, r.payload, v.version ${source}
      WHERE p.name=wanted.name AND ${eligible}
      ORDER BY r.created_at DESC,r.id LIMIT 1
    ) chosen
    ORDER BY wanted.position`);
  return result.rows.map((row) => previewSchema.parse(row.preview));
}

export async function reportIsDiscoverable(db: CatalogReader, id: string) {
  z.uuid().parse(id);
  const result = await db.execute(sql`SELECT r.id ${source} WHERE r.id=${id} AND ${eligible}`);
  return result.rows.length === 1;
}

const otherObservationSchema = hostedReportSchema
  .pick({ id: true, observedAt: true, outcome: true })
  .extend({ matrixRevision: hostedReportSchema.shape.matrix.shape.revision });

export async function findOtherReportObservations(db: CatalogReader, reportId: string) {
  z.uuid().parse(reportId);
  const result = await db.execute(sql`
    WITH selected AS (
      SELECT r.scan_id, prep.artifact_id FROM reports r
      JOIN scans s ON s.id=r.scan_id JOIN preparations prep ON prep.id=s.preparation_id
      WHERE r.id=${reportId}
    )
    SELECT id,"observedAt",outcome,"matrixRevision" FROM (
      SELECT DISTINCT ON (s.id) r.id,r.payload->>'observedAt' AS "observedAt",
        r.payload->>'outcome' AS outcome,m.revision AS "matrixRevision",r.created_at
      ${source} JOIN selected ON selected.artifact_id=v.id
      WHERE s.id<>selected.scan_id AND s.assertion_revision_id IS NULL AND ${eligible}
      ORDER BY s.id,r.created_at DESC,r.id
    ) observations
    ORDER BY "observedAt" DESC NULLS LAST,created_at DESC,id LIMIT 24`);
  return result.rows.map((row) => otherObservationSchema.parse(row));
}

export async function discoverRecentReports(db: CatalogReader) {
  const result = await db.execute<{
    id: string;
    name: string;
    version: string;
    outcome: unknown;
  }>(sql`SELECT r.id,p.name,v.version,r.payload->>'outcome' AS outcome ${source}
    WHERE ${eligible} ORDER BY r.created_at DESC,r.id LIMIT 6`);
  return result.rows.map((row) => ({
    ...row,
    outcome: compatibilityOutcomeSchema.parse(row.outcome),
  }));
}

export async function discoverReports(db: CatalogReader, prefix?: string) {
  const digit =
    prefix === undefined
      ? undefined
      : z
          .string()
          .regex(/^[a-f0-9]$/)
          .parse(prefix);
  const lower = digit === undefined ? null : `${digit}0000000-0000-0000-0000-000000000000`;
  const upper =
    digit === undefined || digit === "f"
      ? null
      : `${(Number.parseInt(digit, 16) + 1).toString(16)}0000000-0000-0000-0000-000000000000`;
  const range = lower
    ? sql`AND r.id>=${lower}::uuid ${upper ? sql`AND r.id<${upper}::uuid` : sql``}`
    : sql``;
  const result = await db.execute<{
    id: string;
    name: string;
    version: string;
    updatedAt: string;
  }>(sql`
    SELECT r.id,p.name,v.version,r.created_at AS "updatedAt" ${source}
    WHERE ${eligible} ${range}
    ORDER BY ${digit === undefined ? sql`r.created_at DESC,r.id` : sql`r.id`}
    LIMIT ${digit === undefined ? 6 : SITEMAP_LIMIT + 1}`);
  if (result.rows.length > SITEMAP_LIMIT)
    throw new Error("Report sitemap partition is full; increase its UUID prefix depth.");
  return result.rows.map((row) => ({ ...row, updatedAt: new Date(row.updatedAt).toISOString() }));
}

export async function discoverPackageVersions(db: CatalogReader, prefix: string) {
  const digit = z
    .string()
    .regex(/^[a-f0-9]$/)
    .parse(prefix);
  const lower = `${digit}0000000-0000-0000-0000-000000000000`;
  const upper =
    digit === "f"
      ? null
      : `${(Number.parseInt(digit, 16) + 1).toString(16)}0000000-0000-0000-0000-000000000000`;
  const result = await db.execute<{ name: string; version: string }>(sql`
    SELECT DISTINCT p.name,v.version ${source}
    WHERE p.id>=${lower}::uuid ${upper ? sql`AND p.id<${upper}::uuid` : sql``}
      AND s.state IN ('completed','inconclusive') AND s.assertion_revision_id IS NULL
      AND r.classifier_revision=${CLASSIFIER_REVISION}
      AND r.invalidated_at IS NULL AND r.replaced_by IS NULL AND ${selectionAllowed}
    ORDER BY p.name,v.version LIMIT ${SITEMAP_LIMIT + 1}`);
  if (result.rows.length > SITEMAP_LIMIT)
    throw new Error("Package sitemap partition is full; increase its UUID prefix depth.");
  return result.rows;
}

export async function discoverCompatibility(
  db: CatalogReader,
  matrixId: string,
  options: {
    after?: string;
    failureRuntime?: "any" | "node" | "bun" | "deno";
    limit?: number;
  } = {},
) {
  z.uuid().parse(matrixId);
  const { after, failureRuntime, limit } = z
    .strictObject({
      after: z.uuid().optional(),
      failureRuntime: z.enum(["any", "node", "bun", "deno"]).optional(),
      limit: z.number().int().min(1).max(24).default(24),
    })
    .parse(options);
  const result = await db.execute<{
    artifactId: string;
    matchesCurrentMatrix: boolean;
    preview: unknown;
  }>(sql`
    SELECT v.id AS "artifactId",chosen."matchesCurrentMatrix",
      jsonb_build_object(
        'id',chosen.id,'artifact',jsonb_build_object('name',p.name,'version',v.version),
        'observedAt',payload->'observedAt','matrix',payload->'matrix',
        'outcome',payload->'outcome','coverageComplete',payload->'coverageComplete',
        'preparation',jsonb_build_object('outcome',payload->'preparation'->'outcome'),
        'cells',(SELECT jsonb_agg(jsonb_build_object(
          'profileId',cell->'profileId','group',cell->'group','mode',cell->'mode',
          'outcome',cell->'outcome','coverage',cell->'coverage') ORDER BY position)
          FROM jsonb_array_elements(payload->'cells') WITH ORDINALITY AS entries(cell,position))
      ) AS preview
    ${selectedVersions(matrixId)}
    WHERE ${after ? sql`v.id>${after}::uuid AND EXISTS (SELECT 1 FROM package_versions cursor WHERE cursor.id=${after}::uuid)` : sql`true`}
      ${
        failureRuntime
          ? sql`AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(payload->'matrix'->'images') image,
          jsonb_array_elements(payload->'cells') cell,
          jsonb_array_elements(cell->'entries') entry
        WHERE ${failureRuntime === "any" ? sql`true` : sql`image->>'kind'=${failureRuntime}`} AND cell->>'profileId'=image->>'profileId'
          AND entry->>'outcome'='fail' AND entry->'failure'->>'origin'='package'
      )`
          : sql``
      }
    ORDER BY v.id LIMIT ${limit + 1}`);
  const entries = result.rows.slice(0, limit).map((row) => ({
    artifactId: z.uuid().parse(row.artifactId),
    matchesCurrentMatrix: z.boolean().parse(row.matchesCurrentMatrix),
    report: previewSchema.parse(row.preview),
  }));
  return {
    entries,
    next: result.rows.length > limit ? (entries.at(-1)?.artifactId ?? null) : null,
  };
}

function selectedVersions(matrixId: string) {
  return sql`    FROM package_versions v JOIN packages p ON p.id=v.package_id
    CROSS JOIN LATERAL (
      SELECT r.id,r.payload,m.id=${matrixId} AS "matchesCurrentMatrix"
      FROM preparations prep JOIN scans s ON s.preparation_id=prep.id
      JOIN matrices m ON m.id=s.matrix_id JOIN reports r ON r.scan_id=s.id
      WHERE prep.artifact_id=v.id AND ${selectionAllowed}
        AND s.state IN ('completed','inconclusive') AND s.assertion_revision_id IS NULL
        AND r.classifier_revision=${CLASSIFIER_REVISION}
        AND r.invalidated_at IS NULL AND r.replaced_by IS NULL
      ORDER BY (m.id=${matrixId}) DESC,s.requested_at DESC,s.id,r.created_at DESC,r.id LIMIT 1
    ) chosen
`;
}

const projectPreview = previewSchema.extend({
  cells: z
    .array(
      reportCellSchema.pick({ profileId: true, mode: true, outcome: true }).extend({
        group: z.literal("root"),
        optionalPeer: normalizedFailureSchema.shape.optionalPeer.unwrap().nullable(),
      }),
    )
    .min(1)
    .max(64),
});

export const PROJECT_REPORT_LIMIT = 2_000;
export const PROJECT_DEPENDENCY_LIMIT = 5_000;

// Reports are immutable. Recheck selection and the independent dependency exclusions
// in the same read snapshot before reusing any precomputed public rows.
export async function projectSelectionRevision(db: CatalogReader, matrixId: string) {
  z.uuid().parse(matrixId);
  const result = await db.execute<{ revision: string }>(sql`
    SELECT encode(sha256(convert_to(jsonb_build_array(
      ${matrixId}::text,
      (SELECT jsonb_agg(chosen.id ORDER BY chosen.id) ${selectedVersions(matrixId)}),
      (SELECT jsonb_agg(jsonb_build_array(p.name,v.version,v.id,v.integrity,v.integrity_anomaly) ORDER BY v.id)
        FROM package_versions v JOIN packages p ON p.id=v.package_id),
      (SELECT jsonb_agg(jsonb_build_array(scope,subject) ORDER BY scope,subject)
        FROM blocks WHERE revoked_at IS NULL AND scope IN ('package','artifact'))
    )::text,'UTF8')),'hex') AS revision`);
  return z.string().length(64).parse(result.rows[0]?.revision);
}

export async function discoverProjectCatalog(
  db: CatalogReader,
  matrixId: string,
  { limit = PROJECT_REPORT_LIMIT, dependencyLimit = PROJECT_DEPENDENCY_LIMIT } = {},
) {
  z.uuid().parse(matrixId);
  const result = await db.execute<{ matchesCurrentMatrix: boolean; preview: unknown }>(sql`
    SELECT v.id AS "artifactId",chosen."matchesCurrentMatrix",
      jsonb_build_object(
        'id',chosen.id,'artifact',jsonb_build_object('name',p.name,'version',v.version),
        'observedAt',parts."observedAt",'matrix',parts."matrix",
        'outcome',parts."outcome",'coverageComplete',parts."coverageComplete",
        'preparation',jsonb_build_object('outcome',parts."preparation"->'outcome'),
        'cells',(SELECT jsonb_agg(jsonb_build_object(
          'profileId',cell->'profileId','group',cell->'group','mode',cell->'mode',
          'outcome',cell->'outcome', 'optionalPeer', CASE
            WHEN cell#>>'{entries,0,failure,classification}'='optional_peer_missing'
            THEN cell#>'{entries,0,failure,optionalPeer}' END) ORDER BY position)
          FROM jsonb_array_elements(parts."cells") WITH ORDINALITY AS entries(cell,position) WHERE cell->>'group'='root')
      ) AS preview
    ${selectedVersions(matrixId)}
    CROSS JOIN LATERAL jsonb_to_record(payload) as parts("observedAt" jsonb,matrix jsonb,outcome jsonb,"coverageComplete" jsonb,preparation jsonb,cells jsonb)
    ORDER BY chosen."matchesCurrentMatrix" DESC,parts."observedAt"#>>'{}' DESC NULLS LAST,v.id
    LIMIT ${limit + 1}`);
  const entries = result.rows.slice(0, limit).map((row) => ({
    matchesCurrentMatrix: z.boolean().parse(row.matchesCurrentMatrix),
    report: projectPreview.parse(row.preview),
  }));
  const dependencies = await reportedDependencies(
    db,
    entries.map(({ report }) => report.id),
    dependencyLimit + 1,
  );
  return {
    entries,
    dependencies: dependencies.slice(0, dependencyLimit),
    limited: result.rows.length > limit || dependencies.length > dependencyLimit,
  };
}

const projectDependencySchema = dependencyReportSchema.pick({ name: true, version: true }).extend({
  reportId: z.uuid(),
  results: z.array(
    dependencyReportSchema.shape.results.element.pick({
      profileId: true,
      mode: true,
      outcome: true,
    }),
  ),
});
export type ProjectDependency = z.infer<typeof projectDependencySchema>;

/** One result per dependency version, from the first listed report that loaded it. */
async function reportedDependencies(
  db: CatalogReader,
  reportIds: string[],
  limit: number,
): Promise<ProjectDependency[]> {
  if (!reportIds.length) return [];
  const result = await db.execute(sql`
    WITH chosen AS MATERIALIZED (
      SELECT ids.id,ids.position,r.payload->'dependencies' AS dependencies,prep.artifact_id
      FROM unnest(${sql.param(reportIds)}::uuid[]) WITH ORDINALITY ids(id,position)
      JOIN reports r ON r.id=ids.id JOIN scans s ON s.id=r.scan_id
      JOIN preparations prep ON prep.id=s.preparation_id
    )
    SELECT DISTINCT ON (d.name,d.version) d.name,d.version,chosen.id AS "reportId",
      (SELECT jsonb_agg(item-'failure') FROM jsonb_array_elements(d.results) item) AS results
    FROM chosen CROSS JOIN LATERAL jsonb_to_recordset(chosen.dependencies)
      d(name text,version text,integrity text,results jsonb)
    WHERE d.results @? '$[*].outcome ? (@ == "pass" || @ == "fail")'
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE b.revoked_at IS NULL AND b.scope='package' AND b.subject=d.name)
      AND NOT EXISTS (
        SELECT 1 FROM packages p JOIN package_versions v ON v.package_id=p.id
        WHERE p.name=d.name AND v.version=d.version AND (
          v.integrity_anomaly OR v.integrity<>d.integrity
          OR v.id IN (SELECT artifact_id FROM chosen)
          OR EXISTS (SELECT 1 FROM blocks b WHERE b.revoked_at IS NULL AND b.scope='artifact' AND b.subject=v.id::text)
        )
      )
    ORDER BY d.name,d.version,chosen.position LIMIT ${limit}`);
  return result.rows.map((row) => projectDependencySchema.parse(row));
}
