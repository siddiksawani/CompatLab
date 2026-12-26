import { type ParseError, parse } from "jsonc-parser";
import { parseDocument } from "yaml";

type Emit = (name: string, version: string, external: boolean, direct?: boolean) => void;

export function wholeLock(text: string) {
  if (/^# yarn lockfile v1\s*$/m.test(text)) return "Yarn Classic";
  if (/^__metadata:\s*$/m.test(text)) return "Yarn";
  if (
    /"workspaces"\s*:\s*\{/.test(text) &&
    /"lockfileVersion"\s*:\s*[01]\b/.test(text) &&
    /"packages"\s*:\s*\{/.test(text)
  )
    return "Bun";
  return null;
}

function mapping(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid lockfile structure.");
  return value as Record<string, unknown>;
}

function packageName(descriptor: string) {
  const name = /^"?((?:@[^/\s"]+\/)?[^@/\s"]+)@/.exec(descriptor)?.[1];
  if (!name) throw new Error("Invalid package identifier in the lockfile.");
  return name;
}

function bun(text: string, emit: Emit) {
  const errors: ParseError[] = [];
  const input = mapping(parse(text, errors, { allowTrailingComma: true }));
  if (errors.length || ![0, 1].includes(Number(input.lockfileVersion)))
    throw new Error("Invalid bun.lock.");
  const root = mapping(mapping(input.workspaces)[""] ?? {});
  const declared = new Set([
    ...Object.keys(mapping(root.dependencies ?? {})),
    ...Object.keys(mapping(root.optionalDependencies ?? {})),
  ]);
  for (const [path, row] of Object.entries(mapping(input.packages))) {
    if (!Array.isArray(row) || typeof row[0] !== "string")
      throw new Error("Invalid bun.lock package.");
    const [id, registry] = row;
    const name = packageName(id);
    const version = id.slice(name.length + 1);
    const alias = path !== name && !path.endsWith(`/${name}`);
    const external =
      alias ||
      (registry !== "" &&
        registry !== "https://registry.npmjs.org/" &&
        registry !== "https://registry.npmjs.org") ||
      !/^\d+\.\d+\.\d+([-+][0-9A-Za-z.+-]+)?$/.test(version) ||
      Object.hasOwn(mapping(input.patchedDependencies ?? {}), id);
    emit(name, version, external, path === name && declared.has(name));
  }
}

function yarn(text: string, emit: Emit) {
  const doc = parseDocument(text, { schema: "core", prettyErrors: false, stringKeys: true });
  if (doc.errors.length || doc.warnings.length) throw new Error("Invalid yarn.lock.");
  const entries = mapping(doc.toJS({ maxAliasCount: 0 }));
  const format = mapping(entries.__metadata).version;
  if (!Number.isInteger(format) || Number(format) < 4 || Number(format) > 10)
    throw new Error("Unsupported Yarn format.");
  for (const [descriptor, value] of Object.entries(entries)) {
    if (descriptor === "__metadata") continue;
    const name = packageName(descriptor);
    const { version, resolution, linkType } = mapping(value);
    if (typeof version !== "string" || typeof resolution !== "string")
      throw new Error("Invalid Yarn resolution.");
    emit(name, version, linkType === "soft" || resolution !== `${name}@npm:${version}`);
  }
}

function classic(text: string, emit: Emit) {
  const records = text.replaceAll("\r\n", "\n").split(/\n(?=\S)/);
  for (const block of records) {
    if (!block.trim() || block.startsWith("#")) continue;
    const header = block.split("\n", 1)[0] ?? "";
    const name = packageName(header);
    const version = /^ {2}version "?([^"\s]+)"?\s*$/m.exec(block)?.[1];
    if (!header.endsWith(":") || !version) throw new Error("Invalid Yarn Classic entry.");
    const tarball = /^ {2}resolved "?([^"\s]+)/m.exec(block)?.[1];
    const registry = ["https://registry.yarnpkg.com/", "https://registry.npmjs.org/"];
    emit(
      name,
      version,
      !tarball ||
        !registry.some((prefix) => tarball.startsWith(`${prefix + name}/-/`)) ||
        /@(?:npm:|https?:|git|file:|link:)/.test(header),
    );
  }
}

export function additionalEntries(
  kind: NonNullable<ReturnType<typeof wholeLock>>,
  text: string,
  emit: Emit,
) {
  try {
    if (kind === "Bun") bun(text, emit);
    else if (kind === "Yarn") yarn(text, emit);
    else classic(text, emit);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Choose a smaller file")) throw error;
    throw new Error(`Couldn’t read this ${kind} lockfile. Use the original text lockfile.`);
  }
}
