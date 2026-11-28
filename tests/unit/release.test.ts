import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('../../scripts/release.mjs', import.meta.url))
const folders: string[] = []
const tag = 'v0.1.0'
const artifacts = [
  'PhraseDock-0.1.0-win-x64.exe', 'PhraseDock-0.1.0-win-x64.zip',
  'PhraseDock-0.1.0-mac-x64.dmg', 'PhraseDock-0.1.0-mac-x64.zip',
  'PhraseDock-0.1.0-mac-arm64.dmg', 'PhraseDock-0.1.0-mac-arm64.zip',
]
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })))

function fixture(annotated = false) {
  const folder = mkdtempSync(join(tmpdir(), 'phrasedock-release-'))
  folders.push(folder)
  const source = join(folder, 'source')
  const checkout = join(folder, 'checkout')
  mkdirSync(source)
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git(source, 'init', '-b', 'main')
  git(source, 'config', 'user.name', 'Release Test')
  git(source, 'config', 'user.email', 'release-test@example.invalid')
  writeFileSync(join(source, 'package.json'), '{"version":"0.1.0"}')
  git(source, 'add', '.')
  git(source, 'commit', '-m', 'Initial version')
  const commit = git(source, 'rev-parse', 'HEAD')
  git(source, 'tag', ...(annotated ? ['-a', tag, '-m', 'Release version'] : [tag]))
  writeFileSync(join(source, 'package.json'), '{"version":"9.9.9"}')
  git(source, 'commit', '-am', 'Branch version')
  git(source, 'branch', tag)
  git(folder, 'clone', source, checkout)
  git(checkout, 'checkout', '--detach', `refs/tags/${tag}`)
  mkdirSync(join(checkout, 'artifacts'))
  for (const name of artifacts) writeFileSync(join(checkout, 'artifacts', name), 'binary fixture')
  const run = (command: string, env: Record<string, string> = {}) => spawnSync(process.execPath, [script, command], {
    cwd: checkout, encoding: 'utf8',
    env: { ...process.env, RELEASE_TAG: tag, RELEASE_COMMIT: commit, GITHUB_OUTPUT: join(folder, 'output'), ...env },
  })
  return { folder, source, checkout, commit, git, run }
}

describe('release integrity', () => {
  it.each([false, true])('locks a full tag ref to its peeled commit despite a same-named branch (annotated: %s)', (annotated) => {
    const fixtureData = fixture(annotated)
    const result = fixtureData.run('validate')
    expect(result.status, result.stderr).toBe(0)
    expect(readFileSync(join(fixtureData.folder, 'output'), 'utf8')).toBe(`tag=${tag}\ncommit=${fixtureData.commit}\n`)
    const verification = fixtureData.run('verify')
    expect(verification.status, verification.stderr).toBe(0)
  })
  it('rejects checking out the same-named branch and a mismatched package version', () => {
    const { checkout, commit, git, run } = fixture()
    git(checkout, 'checkout', '-B', tag, `origin/${tag}`)
    expect(run('validate').stderr).toContain('Checkout must point to the full release tag ref')
    expect(run('validate', { RELEASE_TAG: 'main' }).status).not.toBe(0)
    git(checkout, 'checkout', '--detach', commit)
    git(checkout, 'tag', 'v0.2.0', commit)
    expect(run('validate', { RELEASE_TAG: 'v0.2.0' }).stderr).toContain('tag must match the package version')
  })
  it('refuses to publish when the remote tag has moved after validation', () => {
    const { source, git, run } = fixture(true)
    git(source, 'tag', '-f', tag)
    const result = run('verify')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('tag moved after validation')
  })
  it.each(artifacts)('requires the expected artifact %s before publishing', (missing) => {
    const { checkout, run } = fixture()
    rmSync(join(checkout, 'artifacts', missing))
    const result = run('verify')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Expected exactly six release artifacts')
  })
  it('rejects empty artifacts and additional unexpected filenames', () => {
    const { checkout, run } = fixture()
    const path = join(checkout, 'artifacts', artifacts[0])
    writeFileSync(path, '')
    expect(run('verify').stderr).toContain('nonempty regular file')
    writeFileSync(path, 'binary fixture')
    writeFileSync(join(checkout, 'artifacts', 'unexpected.zip'), 'extra')
    expect(run('verify').stderr).toContain('Expected exactly six release artifacts')
  })
})
