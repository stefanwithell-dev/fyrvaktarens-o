export interface Env {
  LOBBY: DurableObjectNamespace;
  ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
  /** "1" only in local development: lets rooms run the counting test game. */
  ALLOW_TEST_ENGINE?: string;
}
