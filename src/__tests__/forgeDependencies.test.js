import fs from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';

const projectRoot = path.resolve(__dirname, '../..');

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(projectRoot, relativePath), 'utf8'));
}

const FORGE_RUNTIME_PACKAGES = new Set([
  '@forge/api',
  '@forge/bridge',
  '@forge/kvs',
  '@forge/llm',
  '@forge/react',
  '@forge/resolver'
]);

const FORBIDDEN_PACKAGES = [
  'openai',
  'express',
  'next',
  'supabase',
  'firebase',
  '@supabase/supabase-js'
];

const FORBIDDEN_HOST_PATTERNS = [
  'api.openai.com',
  'supabase.co',
  'firebaseio.com',
  'vercel.app'
];

describe('Feature: productflow-ai, Property 21: Forge-native dependency tree', () => {
  test('runtime dependencies are Forge-native and contain no external AI or hosting packages', () => {
    const packageJson = readJson('package.json');
    const dependencies = Object.keys(packageJson.dependencies || {});

    fc.assert(
      fc.property(fc.shuffledSubarray(dependencies, { minLength: 0 }), () => {
        const allowed = dependencies.every((name) =>
          FORGE_RUNTIME_PACKAGES.has(name) || name === 'ajv'
        );
        const forbidden = dependencies.some((name) =>
          FORBIDDEN_PACKAGES.includes(name)
        );
        expect(allowed).toBe(true);
        expect(forbidden).toBe(false);
      }),
      { numRuns: 100 }
    );
  });

  test('workspace source and manifest contain no external AI/hosting hosts', () => {
    const manifest = fs.readFileSync(path.join(projectRoot, 'manifest.yml'), 'utf8');
    const sourceFiles = [];

    const visit = (directory) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const absolutePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__') visit(absolutePath);
        }
        if (entry.isFile() && /\.(js|jsx|json|yml|yaml)$/.test(entry.name)) {
          sourceFiles.push(fs.readFileSync(absolutePath, 'utf8'));
        }
      }
    };

    visit(path.join(projectRoot, 'src'));

    const text = [manifest, ...sourceFiles].join('\n');
    for (const forbidden of FORBIDDEN_HOST_PATTERNS) {
      expect(text.toLowerCase()).not.toContain(forbidden);
    }
  });
});
