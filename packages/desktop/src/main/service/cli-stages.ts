import { Effect, FileSystem, Path } from "effect"

// Retain the bundled copy and any stages for the running service's version: its registration has no build hash.
// Windows refuses to delete an executable that has not exited yet, so a failed removal is logged and retried.
export const cleanStages = Effect.fn("DesktopCli.cleanStages")(function* (
  binary: string,
  options?: { readonly keep?: ReadonlyArray<string> },
) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const directory = path.dirname(binary)
  const current = path.basename(directory)
  const root = path.dirname(directory)
  const keep = options?.keep ?? []
  const entries = yield* fs.readDirectory(root)
  yield* Effect.forEach(
    entries,
    Effect.fnUntraced(function* (entry) {
      if (entry === current || keep.some((stage) => entry === stage || entry.startsWith(`${stage}+`))) return
      const target = path.join(root, entry)
      const stat = yield* fs.stat(target).pipe(Effect.orElseSucceed(() => undefined))

      if (stat?.type !== "Directory") return
      yield* fs
        .remove(target, { recursive: true, force: true })
        .pipe(Effect.catch((error) => Effect.logError("failed to clean staged v2 CLI", { path: target, error })))
    }),
    { concurrency: "unbounded" },
  )
})
