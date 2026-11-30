// Build only the public learning guide and retain the existing report at root.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve('docs/ai-guide');
const output = resolve('_site');
if (existsSync(output)) throw new Error('_site already exists; package into a fresh directory');
const commit = process.env.GITHUB_SHA;
if (!/^[a-f0-9]{40}$/.test(commit || '')) throw new Error('GITHUB_SHA must be a full commit SHA');
const publicFiles = [
  'index.html', 'guide.css', 'content.js', 'guide.js',
  'full-flow.html', 'full-flow.svg', 'full-flow.png'
];
const readPublic = path => {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Expected a regular public file: ${path}`);
  return readFileSync(path);
};
const assets = publicFiles.map(name => ({ name, body: readPublic(resolve(source, name)) }));
const report = readPublic(resolve('docs/submission/MINH_CHUNG_20_CA.html'));
const manifest = JSON.parse(readPublic(resolve(source, 'version.json')));
manifest.sourceCommit = commit;
manifest.sha256 = Object.fromEntries(assets.map(({ name, body }) => [name, createHash('sha256').update(body).digest('hex')]));
manifest.bytes = Object.fromEntries(assets.map(({ name, body }) => [name, body.length]));
manifest.rootReportSha256 = createHash('sha256').update(report).digest('hex');
mkdirSync(resolve(output, 'ai-guide'), { recursive: true });
writeFileSync(resolve(output, 'index.html'), report);
for (const { name } of assets) copyFileSync(resolve(source, name), resolve(output, 'ai-guide', name));
writeFileSync(resolve(output, 'ai-guide/version.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(resolve(output, '.nojekyll'), '');
console.log(`Packaged root report and ${publicFiles.length} guide assets; source ${commit.slice(0, 7)}`);
