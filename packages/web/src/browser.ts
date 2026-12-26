import * as Effect from "effect/Effect";
import { Command } from "effect/ui";

/**
 * Loads the page again. That also closes every connection and forgets everything it was shown, so
 * use it when someone logs out.
 */
export class ReloadPage extends Command.Service<ReloadPage>()("app/ReloadPage") {
  static readonly layer = this.toLayer(() => Effect.sync(() => location.reload()));
}
