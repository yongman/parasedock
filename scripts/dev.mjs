import { spawn } from 'node:child_process'
import { createServer } from 'vite'
import { build } from 'esbuild'
import electron from 'electron'

await build({
  entryPoints: { main: 'src/main/main.ts', preload: 'src/main/preload.ts' },
  outdir: 'dist-electron',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
})
const server = await createServer()
await server.listen()
const child = spawn(electron, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, PARASEDOCK_DEV_URL: 'http://127.0.0.1:5173' },
})
const close = async () => {
  child.kill()
  await server.close()
}
process.on('SIGINT', close)
process.on('SIGTERM', close)
child.on('exit', async (code) => {
  await server.close()
  process.exit(code ?? 0)
})
