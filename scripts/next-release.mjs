import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const manifest = readFileSync('package.json', 'utf8')
const { version } = JSON.parse(manifest)
const tags = execFileSync('git', ['tag', '--sort=-version:refname'], { encoding: 'utf8' })
const latest = tags.split(/\r?\n/).find(tag => /^v\d+\.\d+\.\d+$/.test(tag))
if (latest !== 'v' + version) {
  throw Error('Expected the latest release tag to be v' + version + '. Fetch tags and check for a pending release.')
}
const [major, minor, patch] = version.split('.')
const next = [major, minor, Number(patch) + 1].join('.')
const updates = ['README.md', 'LMS-Guide.md', 'RELEASE_NOTES.md'].map(path => {
  const text = readFileSync(path, 'utf8')
  if (!text.split('\n')[0].includes('v' + version)) throw Error('Check version in ' + path)
  return [path, text.replace('v' + version, 'v' + next)
    .replace('LMS-v' + version + '-Windows-Setup.msi', 'LMS-v' + next + '-Windows-Setup.msi')]
})
updates.push(['package.json', manifest.replace('"version": "' + version + '"', '"version": "' + next + '"')])
for (const [path, text] of updates) writeFileSync(path, text)
console.log('Prepared v' + next + '. Update RELEASE_NOTES.md before tagging. GitHub generates and attaches the Word copy.')
