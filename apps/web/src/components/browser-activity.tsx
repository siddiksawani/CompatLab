"use client";
import type { ProjectAction } from "@compatlab/catalog/web";
import { activityPage, activitySource, type BrowserAction } from "@compatlab/contracts";
import { useEffect } from "react";
import { isProjectPage } from "../content/runtime-pages";

const sent = new Map<string, number>();
const pending = new Set<BrowserAction | ProjectAction>();
let scheduled = false;
export function recordBrowserAction(action: BrowserAction | ProjectAction) {
  try {
    if (
      navigator.doNotTrack === "1" ||
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl
    )
      return;
    const page = isProjectPage(location.pathname) ? "project" : activityPage(location.pathname);
    const key = `${page}:${action}`;
    const bucket = Math.floor(Date.now() / 600_000);
    if (sent.get(key) === bucket) return;
    sent.set(key, bucket);
    pending.add(action);
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      const actions = [...pending];
      pending.clear();
      try {
        void fetch("/api/v1/browser-activity", {
          method: "POST",
          credentials: "omit",
          keepalive: true,
          referrerPolicy: "no-referrer",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            actions,
            page,
            source: activitySource(document.referrer, location.origin),
            research: new URL(location.href).searchParams.get("research") === "1",
            automated: navigator.webdriver === true,
          }),
        }).catch(() => {});
      } catch {}
    });
  } catch {}
}
export function ActivitySignal({ action }: { action: BrowserAction }) {
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState !== "hidden") recordBrowserAction(action);
    };
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [action]);
  return null;
}
export function BrowserActivity() {
  useEffect(() => {
    const submit = (event: SubmitEvent) => {
      const form = event.target;
      if (form instanceof HTMLFormElement && form.dataset.browserActivity === "version_selected")
        recordBrowserAction("version_selected");
    };
    const enterProject = (event: MouseEvent) => {
      if (
        !isProjectPage(location.pathname) &&
        event.target instanceof Element &&
        isProjectPage(event.target.closest("a")?.getAttribute("href")?.split("#")[0] ?? "")
      )
        recordBrowserAction("project_entry");
    };
    document.addEventListener("click", enterProject, true);
    document.addEventListener("submit", submit, true);
    return () => {
      document.removeEventListener("click", enterProject, true);
      document.removeEventListener("submit", submit, true);
    };
  }, []);
  return <ActivitySignal action="page_view" />;
}
