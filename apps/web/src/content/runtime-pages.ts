export const checkers = {
  Bun: {
    path: "/bun-compatibility-checker",
    title: "Bun compatibility checker for npm packages",
    description:
      "Compare package-lock.json or package.json with recorded Bun import and require results. Find failing versions and see which dependencies still need testing.",
  },
  Deno: {
    path: "/deno-compatibility-checker",
    title: "Deno compatibility checker for npm packages",
    description:
      "Check your npm lockfile against Deno loading results. Separate missing evidence from failed imports and plan follow-up checks for permissions and Node APIs.",
  },
} as const;

export const migrations = {
  Bun: {
    path: "/node-to-bun-migration",
    title: "Migrating a Node.js app to Bun",
    description:
      "Test the same dependency tree under Node.js and Bun, compare a real HTTP response and isolate package manager changes before switching.",
  },
  Deno: {
    path: "/node-to-deno-migration",
    title: "Migrating a Node.js app to Deno",
    description:
      "Move one Node.js entry point to Deno with an existing npm lockfile. Check module resolution, permissions, native bindings and application behavior separately.",
  },
} as const;

export const nativeAddons = {
  path: "/npm-native-addons",
  title: "Testing native npm addons on Node.js, Bun and Deno",
  description:
    "Diagnose missing binaries, platform mismatches and deferred native binding failures with practical sharp and better-sqlite3 checks.",
} as const;

export const runtimePages = [
  ...Object.values(checkers),
  ...Object.values(migrations),
  nativeAddons,
];

export function isProjectPage(path: string) {
  return path === "/scan" || path === checkers.Bun.path || path === checkers.Deno.path;
}
