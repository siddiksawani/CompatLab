import { parseAllDocuments } from "yaml";

type Data = Record<string, unknown>;
function map(value: unknown): Data {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Expected lockfile mapping.");
  return value as Data;
}

function readLock(text: string) {
  try {
    const docs = parseAllDocuments(text, { schema: "core", prettyErrors: false, stringKeys: true });
    if (!docs.length || docs.length > 2) throw new Error();
    const inputs = docs.map((d) => {
      if (d.errors.length || d.warnings.length) throw new Error();
      return map(d.toJS({ maxAliasCount: 0 }));
    });
    // pnpm 12 can prepend an independent package-manager lock.
    if (inputs.length === 2 && !map(map(inputs[0]?.importers)["."]).packageManagerDependencies)
      throw new Error();
    return map(inputs.at(-1));
  } catch {
    throw new Error("Couldn’t read pnpm-lock.yaml. Choose an unmodified pnpm lockfile.");
  }
}

export function pnpmEntries(
  text: string,
  includeDev: boolean,
  count: () => void,
  add: (name: string, version: string, external: boolean, direct: boolean) => void,
) {
  const lock = readLock(text);
  const legacy = String(lock.lockfileVersion) === "6.0" || lock.lockfileVersion === 6;
  if (!legacy && String(lock.lockfileVersion) !== "9.0" && lock.lockfileVersion !== 9)
    throw new Error("Use pnpm lockfile version 6 or 9.");
  const packages = map(lock.packages ?? {});
  const snapshots = legacy ? packages : map(lock.snapshots ?? {});
  for (const _key of Object.keys(snapshots)) count();
  const seen = new Set<string>();
  const queue: Data[] = [];
  function visit(parent: Data, importer = false) {
    for (const field of [
      "dependencies",
      "optionalDependencies",
      ...(importer && includeDev ? ["devDependencies"] : []),
    ]) {
      for (const [name, item] of Object.entries(map(parent[field] ?? {}))) {
        const ref = typeof item === "string" ? item : map(item).version;
        if (typeof ref !== "string" || !ref) throw new Error("Invalid pnpm dependency reference.");
        const key = `${(legacy ? "/" : "") + name}@${ref}`;
        const direct = importer && field !== "devDependencies";
        // A dev reference in one importer can be a runtime dependency in another.
        if (seen.has(key) && !direct) continue;
        const first = !seen.has(key);
        seen.add(key);
        const version = ref.split("(", 1)[0] ?? "";
        const meta = packages[legacy ? key : `${name}@${version}`];
        const snapshot = snapshots[key];
        if (
          !meta ||
          !snapshot ||
          !/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version) ||
          ref.includes("(patch_hash=")
        ) {
          if (!snapshot && first) count();
          add(name, "link", true, direct);
          continue;
        }
        const resolution = map(map(meta).resolution ?? {});
        const tarball = resolution.tarball;
        const external =
          resolution.type !== undefined ||
          resolution.directory !== undefined ||
          resolution.repo !== undefined ||
          (tarball !== undefined &&
            (typeof tarball !== "string" || !tarball.startsWith("https://registry.npmjs.org/")));
        add(name, version, external, direct);
        if (first) queue.push(map(snapshot));
      }
    }
  }
  for (const importer of Object.values(map(lock.importers ?? { ".": lock })))
    visit(map(importer), true);
  for (const pkg of queue) visit(pkg);
}
