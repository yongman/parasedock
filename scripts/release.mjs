import { execFileSync } from 'node:child_process'
import { appendFileSync, lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const tag = process.env.RELEASE_TAG
if (!/^v\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(tag ?? '')) {
  throw new Error('Use a version tag such as v0.1.0.')
}
const tagRef = `refs/tags/${tag}`
const command = process.argv[2]
if (command === 'verify') {
  git('fetch', '--no-tags', '--force', 'origin', `${tagRef}:${tagRef}`)
} else if (command !== 'validate') {
  throw new Error('Expected validate or verify.')
}
const commit = git('rev-parse', '--verify', `${tagRef}^{commit}`)
if (command === 'validate' && git('rev-parse', 'HEAD') !== commit) throw new Error('Checkout must point to the full release tag ref.')
if (command === 'verify' && commit !== process.env.RELEASE_COMMIT) throw new Error('The release tag moved after validation. Refusing to publish.')
const { version } = JSON.parse(git('show', `${commit}:package.json`))
if (tag !== `v${version}`) throw new Error('The tag must match the package version.')

if (command === 'validate') {
  appendFileSync(process.env.GITHUB_OUTPUT, `tag=${tag}\ncommit=${commit}\n`)
} else {
  const artifacts = process.argv[3] ?? 'artifacts'
  const expected = [
    `ParaseDock-${version}-win-x64.exe`,
    `ParaseDock-${version}-win-x64.zip`,
    ...['x64', 'arm64'].flatMap((arch) => ['dmg', 'zip'].map((ext) => `ParaseDock-${version}-mac-${arch}.${ext}`)),
  ].sort()
  const actual = readdirSync(artifacts).sort()
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected exactly six release artifacts: ${expected.join(', ')}. Found: ${actual.join(', ')}`)
  }
  for (const filename of expected) {
    const metadata = lstatSync(join(artifacts, filename))
    if (!metadata.isFile() || !metadata.size) throw new Error(`Release artifact must be a nonempty regular file: ${filename}`)
  }
  console.log(`Verified ${tag} at ${commit} and all six release artifacts.`)
}
