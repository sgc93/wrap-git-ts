// Packs the package as npm would and installs it in an empty project, .packed, with the tests pointed at it.
// The examples are type checked there too, against the types that ship.
import { execSync } from "node:child_process";
import { cpSync, globSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const root = new URL("..", import.meta.url);
const out = new URL(".packed/", root);
const run = (command, cwd) => execSync(command, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

rmSync(out, { recursive: true, force: true });
mkdirSync(out);
const [{ filename }] = JSON.parse(run("npm pack --json --ignore-scripts --pack-destination .packed", root));
writeFileSync(new URL("package.json", out), JSON.stringify({ private: true, type: "module", dependencies: { "wrap-git": `file:${filename}` } }));

// What the package exports is read from the package. Its internals are bundled into the test that reads them.
const shipped = {
  name: "shipped",
  setup(plugin) {
    plugin.onResolve({ filter: /\/src\/(public\/)?client\.ts$/ }, () => ({ path: "wrap-git", external: true }));
    plugin.onResolve({ filter: /\/src\/stats\/index\.ts$/ }, () => ({ path: "wrap-git/stats", external: true }));
  }
};
await build({
  absWorkingDir: decodeURIComponent(root.pathname).replace(/^\/(?=[A-Za-z]:)/, ""),
  entryPoints: globSync("test/*.test.ts", { cwd: root }),
  outdir: ".packed/test",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node18",
  plugins: [shipped],
  logLevel: "warning"
});
cpSync(new URL("test/package", root), new URL("test", out), { recursive: true });
cpSync(new URL("examples", root), new URL("examples", out), { recursive: true, filter: (path) => !path.endsWith("tsconfig.json") });
run("npm install --no-package-lock --no-audit --no-fund --prefer-offline", out);
run(`node node_modules/typescript/bin/tsc --noEmit --strict --target es2022 --module nodenext --types node ${globSync("examples/*.ts", { cwd: root }).map((file) => `.packed/${file}`).join(" ")}`, root);
