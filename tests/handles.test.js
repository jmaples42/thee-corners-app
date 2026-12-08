// Run with: npm run test:handles
const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { execSync } = require('child_process');

const out = path.join(__dirname, '.build-handles');
execSync(
  `npx tsc src/utils/handleGenerator.ts --outDir ${out} --module commonjs --target es2020 --skipLibCheck`,
  { cwd: path.join(__dirname, '..'), stdio: 'pipe' },
);
const { generateHandle, HANDLE_THEMES } = require(path.join(out, 'utils/handleGenerator.js'));
const { HANDLE_WORDS, BLOCKED_HANDLE_PAIRS } = require(path.join(out, 'data/handleWords.js'));

test('each theme has at least 1000 clean, unique words', () => {
  for (const [theme, words] of Object.entries(HANDLE_WORDS)) {
    assert.ok(words.length >= 1000, `${theme} has ${words.length}`);
    assert.strictEqual(new Set(words).size, words.length, `${theme} has duplicates`);
    words.forEach((w) => assert.match(w, /^[a-z]{3,12}$/, `${theme}: bad word "${w}"`));
  }
});

test('generated handles satisfy the username rule, use one theme, and avoid blocked pairs', () => {
  const blocked = new Set(BLOCKED_HANDLE_PAIRS);
  const seen = new Set();
  for (let i = 0; i < 20000; i++) {
    const h = generateHandle();
    assert.match(h, /^[a-z0-9_]{3,20}$/);
    const [a, b, ...rest] = h.split('_');
    assert.strictEqual(rest.length, 0);
    assert.notStrictEqual(a, b);
    assert.ok(!blocked.has(`${a}|${b}`) && !blocked.has(`${b}|${a}`), h);
    assert.ok(
      HANDLE_THEMES.some((t) => HANDLE_WORDS[t].includes(a) && HANDLE_WORDS[t].includes(b)),
      `${h} mixes themes`,
    );
    seen.add(h);
  }
  assert.ok(seen.size > 19000, `only ${seen.size} distinct in 20000`);
});

test('a requested theme is honoured and an unknown one falls back', () => {
  for (let i = 0; i < 500; i++) {
    const [a, b] = generateHandle({ theme: 'metal' }).split('_');
    assert.ok(HANDLE_WORDS.metal.includes(a) && HANDLE_WORDS.metal.includes(b));
  }
  assert.match(generateHandle({ theme: 'nope' }), /^[a-z]+_[a-z]+$/);
});
