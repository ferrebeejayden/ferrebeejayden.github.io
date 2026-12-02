// Type-only shim so the edge functions can be type-checked with tsc (scripts: typecheck:functions).
// At runtime Deno provides these globals; this file is not imported by any function.
declare namespace Deno {
  const env: { get(key: string): string | undefined };
  function serve(handler: (req: Request) => Response | Promise<Response>): unknown;
}
