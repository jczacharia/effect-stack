import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { cli } from "./cli.ts";
import { Vendor } from "./vendor.ts";

// `provideMerge` also hands the Bun services to the command line, which needs them too.
const services = Vendor.layerNoDeps().pipe(Layer.provideMerge(BunServices.layer));

cli.pipe(Command.run({ version: "0.0.0" }), Effect.provide(services), BunRuntime.runMain);
