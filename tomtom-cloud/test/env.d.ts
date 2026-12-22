type WorkerEnv = import("../src/auth").Env;
declare namespace Cloudflare {
  interface Env extends WorkerEnv {}
  interface GlobalProps {
    mainModule: typeof import("../src/index");
  }
}
declare module "*.sql?raw" {
  const text: string;
  export default text;
}
