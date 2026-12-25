import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

const isWorker = /\bCloudflare\.(Worker<|Website\.\w+\()/;
const sharesCompatibility = /^\s+compatibility,$/m;
const sharesLogs = /^\s+.*\blogs(,| \})/m;

layer(NodeServices.layer)("Workers", (it) => {
  // A Worker without them deploys fine, then logs nothing and never notices a disconnect.
  it.effect("take their compatibility and logs from worker.ts", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const files = yield* fs.readDirectory("packages", { recursive: true });
      const sources = yield* Effect.forEach(
        files.filter((file) => /^(server|infra)\/src\/.*\.ts$/.test(file)),
        Effect.fnUntraced(function* (file) {
          const source = yield* fs.readFileString(`packages/${file}`);
          return { file, source };
        }),
        { concurrency: 8 },
      );
      const workers = sources.filter(({ source }) => isWorker.test(source));
      const own = workers
        .filter(({ source }) => !(sharesCompatibility.test(source) && sharesLogs.test(source)))
        .map(({ file }) => file);
      assert.deepStrictEqual(own, []);
      // Fails when `isWorker` stops recognizing them.
      assert.isNotEmpty(workers);
    }),
  );
});
