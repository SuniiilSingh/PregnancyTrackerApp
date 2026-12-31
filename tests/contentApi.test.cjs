const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const source = fs.readFileSync('src/contentApi.ts', 'utf8');
const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const loaded = { exports: {} };
new Function('module', 'exports', compiled)(loaded, loaded.exports);

async function run() {
  const originalUrl = process.env.EXPO_PUBLIC_CONTENT_API_URL;
  const originalFetch = global.fetch;
  try {
    delete process.env.EXPO_PUBLIC_CONTENT_API_URL;
    assert.deepEqual(await loaded.exports.loadPublishedWeeks(), { status: 'not-configured' });

    process.env.EXPO_PUBLIC_CONTENT_API_URL = 'https://content.example.test/';
    let requestedUrl = '';
    global.fetch = async (url) => {
      requestedUrl = String(url);
      return { ok: true, json: async () => [{ week: 12, locale: 'en-US', title: 'Reviewed content' }] };
    };
    const result = await loaded.exports.loadPublishedWeeks();
    assert.equal(requestedUrl, 'https://content.example.test/api/v1/content/weeks?locale=en-US');
    assert.equal(result.status, 'loaded');
    assert.equal(result.weeks[0].week, 12);

    global.fetch = async (url) => {
      requestedUrl = String(url);
      return { ok: true, json: async () => ({ locales: ['en-US', 'en-GB', 3] }) };
    };
    assert.deepEqual(await loaded.exports.loadPublishedLocales(), ['en-US', 'en-GB']);
    assert.equal(requestedUrl, 'https://content.example.test/api/v1/content/meta');

    global.fetch = async () => ({ ok: true, json: async () => [] });
    const empty = await loaded.exports.loadPublishedWeeks();
    assert.equal(empty.status, 'loaded');
    assert.deepEqual(empty.weeks, []);
    console.log('Content API checks passed.');
  } finally {
    if (originalUrl === undefined) delete process.env.EXPO_PUBLIC_CONTENT_API_URL;
    else process.env.EXPO_PUBLIC_CONTENT_API_URL = originalUrl;
    global.fetch = originalFetch;
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
