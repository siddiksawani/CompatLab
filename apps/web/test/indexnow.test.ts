import { existsSync } from "node:fs";
import { INDEXNOW_KEY, INDEXNOW_KEY_PATH } from "@compatlab/catalog/web";
import { expect, it } from "vitest";
import { GET } from "../src/app/0ba91087467198bf144a5849a65b0f17.txt/route.js";

it("serves the IndexNow key from the root path named after it", async () => {
  expect(INDEXNOW_KEY_PATH).toBe(`/${INDEXNOW_KEY}.txt`);
  expect(existsSync(new URL(`../src/app/${INDEXNOW_KEY}.txt/route.ts`, import.meta.url))).toBe(
    true,
  );
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(await response.text()).toBe(INDEXNOW_KEY);
});
