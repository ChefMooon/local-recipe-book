import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tsc = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc')

function runTsc(project) {
  const result = spawnSync(process.execPath, [tsc, '-p', project, '--noEmit'], {
    cwd: root,
    stdio: 'inherit'
  })
  if (result.error) {
    console.error(`typecheck: failed to start tsc for ${project}: ${result.error.message}`)
    return 1
  }
  return result.status ?? 1
}

const webExit = runTsc('tsconfig.web.json')
const nodeExit = runTsc('tsconfig.node.json')

console.log(`typecheck: web exit ${webExit}, node exit ${nodeExit}`)
process.exit(webExit === 0 && nodeExit === 0 ? 0 : 1)
