import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const pages = ['index.html', 'privacy.html', '404.html', 'admin/index.html', 'rooms/teller/teller.html'];

test('every page has a title and every local file it asks for exists', () => {
  for (const page of pages) {
    const html = read(page);
    assert.match(html, /<title>\s*[^<\s]/, page);
    for (const [, ref] of html.matchAll(/(?:src|href)=\s*"((?:\.\/|\/)[^"#?]*\.[a-z0-9]+)"/g)) {
      const base = ref.startsWith('/') ? root : new URL(page, root);
      assert.ok(existsSync(new URL(ref.startsWith('/') ? ref.slice(1) : ref, base)), page + ' -> ' + ref);
    }
  }
  for (const icon of JSON.parse(read('site.webmanifest')).icons) assert.ok(existsSync(new URL(icon.src.slice(1), root)), icon.src);
});

test('the guards that hide the API source stay in place', () => {
  for (const guard of ['functions/functions/[[path]].js', 'functions/migrations/[[path]].js']) assert.ok(existsSync(new URL(guard, root)), guard);
});
