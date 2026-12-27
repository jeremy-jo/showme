import fs from 'node:fs';
import path from 'node:path';

const nextVersion = process.argv[2]?.replace(/^v/, '').trim();
if (!nextVersion || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(nextVersion)) {
  console.error('Usage: npm run release:bump <semver>  (e.g. 0.2.3)');
  process.exit(1);
}

const root = path.resolve(import.meta.dirname, '..');

function updateJson(relPath, mutate) {
  const full = path.join(root, relPath);
  const data = JSON.parse(fs.readFileSync(full, 'utf8'));
  mutate(data);
  fs.writeFileSync(full, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  console.log(`Updated ${relPath} -> ${nextVersion}`);
}

function updateText(relPath, regex, replacement) {
  const full = path.join(root, relPath);
  const prev = fs.readFileSync(full, 'utf8');
  const next = prev.replace(regex, replacement);
  if (prev === next) {
    throw new Error(`No version match found in ${relPath}`);
  }
  fs.writeFileSync(full, next, 'utf8');
  console.log(`Updated ${relPath} -> ${nextVersion}`);
}

updateJson('package.json', (pkg) => {
  pkg.version = nextVersion;
});
updateJson('plugin.json', (plugin) => {
  plugin.version = nextVersion;
});
updateJson('server.json', (srv) => {
  srv.version = nextVersion;
  if (Array.isArray(srv.packages)) {
    for (const pkg of srv.packages) {
      pkg.version = nextVersion;
    }
  }
});
updateText(
  'src/server.ts',
  /(name:\s*'showme',\s*\n\s*version:\s*')[^']+(')/,
  `$1${nextVersion}$2`,
);
updateText(
  'src/ui/main.ts',
  /(new App\(\{\s*name:\s*'ShowMe Canvas',\s*version:\s*')[^']+(')/,
  `$1${nextVersion}$2`,
);

console.log(`\nNext steps:\n  git add -A && git commit -m "v${nextVersion}"\n  git tag v${nextVersion}\n  git push origin main --tags`);
