import { browserActivitySchema } from "@compatlab/contracts";
import { sql } from "drizzle-orm";
import { z } from "zod";
import type { CatalogDatabase } from "../database.js";
import { reportControlError } from "../telemetry.js";
import {
  type PublicConfig,
  PublicRequestError,
  readAdmissionBody,
  requesterKey,
} from "./security.js";

// The project checker has its own page and mutually exclusive coverage outcomes.
// Derive the shared check counter here so a client cannot submit it independently.
const projectAction = z.enum([
  "page_view",
  "project_example",
  "project_file_selected",
  "project_file_error",
  "project_all",
  "project_partial",
  "project_none",
  "project_report_opened",
]);
export type ProjectAction = z.infer<typeof projectAction>;
const projectEvent = z
  .strictObject({
    ...browserActivitySchema.shape,
    page: z.literal("project"),
    actions: z.array(projectAction).min(1).max(6),
  })
  .refine(
    ({ actions }) =>
      new Set(actions).size === actions.length && actions.filter(isOutcome).length <= 1,
  );
function isOutcome(action: string) {
  return action === "project_all" || action === "project_partial" || action === "project_none";
}
const webActivity = z.union([browserActivitySchema, projectEvent]);
type BrowserActivity = z.infer<typeof webActivity>;

export function browserActivityRecorder(db: CatalogDatabase) {
  return async (event: BrowserActivity) => {
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL statement_timeout='250ms'`);
      await tx.execute(sql`SET LOCAL lock_timeout='100ms'`);
      const categories: string[] = [...event.actions];
      if (event.page === "project" && event.actions.some(isOutcome))
        categories.push("project_checked");
      const values = categories.sort().map(
        (action) => sql`(
        (clock_timestamp() AT TIME ZONE 'UTC')::date,
        ${action},${event.page},${event.source},${event.research},${event.automated},
        floor(extract(epoch FROM clock_timestamp())/600)::bigint
      )`,
      );
      await tx.execute(sql`
        INSERT INTO browser_activity(day,action,page,source,research,automated,last_bucket)
        VALUES ${sql.join(values, sql`,`)}
        ON CONFLICT(day,action,page,source,research,automated) DO UPDATE
        SET windows=least(browser_activity.windows+1,144),last_bucket=EXCLUDED.last_bucket
        WHERE browser_activity.last_bucket<EXCLUDED.last_bucket`);
    });
  };
}

export function createBrowserActivityApi(
  config: PublicConfig,
  record: (event: BrowserActivity) => Promise<void>,
) {
  let pending = 0,
    minute = -1,
    count = 0;
  const clients = new Map<string, number>();
  let expiry: ReturnType<typeof setTimeout> | undefined;
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") return reply(405, { allow: "POST" });
    if (pending >= 2) return reply(429, { "retry-after": "60" });
    pending++;
    try {
      const current = Math.floor(Date.now() / 60_000);
      if (current !== minute) {
        clearTimeout(expiry);
        minute = current;
        count = 0;
        clients.clear();
        expiry = setTimeout(
          () => {
            clients.clear();
            count = 0;
            minute = -1;
          },
          60_000 - (Date.now() % 60_000),
        );
        expiry.unref();
      }
      if (++count > 120) return reply(429, { "retry-after": "60" });
      const key = requesterKey(request, config);
      const attempts = (clients.get(key) ?? 0) + 1;
      clients.set(key, attempts);
      if (attempts > 20) return reply(429, { "retry-after": "60" });
      const event = webActivity.parse(await readAdmissionBody(request, config.origin));
      if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1")
        return reply(204);
      const agent = request.headers.get("user-agent") ?? "";
      event.automated ||= /bot|crawler|spider|headless|playwright/i.test(agent);
      event.research ||=
        request.headers.get("x-compatlab-research") === "1" ||
        agent.startsWith("CompatLab-operator-audit/");
      try {
        await record(event);
      } catch {
        reportControlError("browser_measurement_failed");
      }
      return reply(204);
    } catch (error) {
      return reply(error instanceof PublicRequestError ? error.status : 400);
    } finally {
      pending--;
    }
  };
}
function reply(status: number, extra: Record<string, string> = {}) {
  return new Response(null, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex, follow",
      ...extra,
    },
  });
}
export async function browserActivity(db: CatalogDatabase) {
  const rows = await db.execute(sql`
    SELECT day::text,action,page,source,research,automated,windows FROM browser_activity
    WHERE day>=(clock_timestamp() AT TIME ZONE 'UTC')::date-29
    ORDER BY day DESC,action,page,source,research,automated`);
  return {
    schemaVersion: 1,
    retentionDays: 30,
    windowMinutes: 10,
    uniqueUsers: null,
    description:
      "Browser action categories in shared ten-minute windows, not clicks, people or conversions. Source and research are self-reported. Automation detection is incomplete; automated=false does not establish a human. No identifiers or raw URLs are stored.",
    activity: rows.rows,
  };
}
