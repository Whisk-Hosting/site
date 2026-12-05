import { spawnSync } from "node:child_process"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")

const run = (cmd, args, cwd = root) => {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32" })
  if (r.status !== 0) process.exit(r.status ?? 1)
}
const files = () => run(process.execPath, [path.join(root, "scripts", "optimise.mjs")])
const server = () => run("go", ["build", "-trimpath", "-o", process.platform === "win32" ? "server.exe" : "server", "."])

const steps = {
  build: server,
  files,
  dev: () => run("go", ["run", ".", "--develop"]),
}

const step = steps[process.argv[2]]
if (!step) {
  console.error(`usage: node scripts/site.mjs ${Object.keys(steps).join("|")}`)
  process.exit(2)
}
step()
