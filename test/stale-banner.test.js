import { test } from 'node:test'; import assert from 'node:assert/strict';
import { saveError, banners, textOf, elements } from './stale-banner-harness.js';

const EN = 'Made-up stale copy. Open it again.';
const AR = 'نسخة قديمة وهمية. افتح السجل مرة أخرى.';
const stale = (message, errorAr) => Object.assign(new Error(message), { code: 'STALE_COPY', errorAr });
const all = (message) => Object.values(banners(message));
const rtl = (banner) => elements(banner).filter(e => e.node.props.dir === 'rtl');
const classes = (node) => String(node.props.className || '').split(/\s+/);

test('English once, Arabic in its own right-to-left block, in both banners', async () => {
  const { message, reloads } = await saveError(stale(EN, AR));
  assert.equal(reloads, 1);
  assert.equal(message.type, 'error');
  for (const banner of all(message)) {
    const [block, ...more] = rtl(banner);
    assert.equal(more.length, 0);
    assert.ok(['div', 'p'].includes(block.node.tag));
    assert.equal(textOf(block.node), AR);
    assert.equal(textOf(banner).split(EN).length, 2);
    assert.equal(textOf(banner).split(AR).length, 2);
    const parent = classes(block.parent);
    assert.ok(!parent.includes('flex') || parent.includes('flex-col'));
    assert.ok(textOf(banner).indexOf(EN) < textOf(banner).indexOf(AR));
  }
});

test('no Arabic text draws no Arabic block', async () => {
  for (const banner of all((await saveError(stale(EN))).message)) {
    assert.equal(rtl(banner).length, 0);
    assert.equal(textOf(banner).trim(), EN);
  }
});

test('an empty English text leaves only the Arabic block', async () => {
  for (const banner of all((await saveError(stale('', AR))).message)) {
    assert.equal(textOf(banner), AR);
    assert.equal(rtl(banner).length, 1);
    assert.ok(!elements(banner).some(e => e.node.tag === 'span'));
  }
});

test('other errors stay English only, and later messages carry no earlier Arabic text', async () => {
  const other = await saveError(Object.assign(new Error('Made-up other refusal.'), { errorAr: AR }));
  assert.equal(other.reloads, 0);
  for (const message of [other.message, { type: 'success', text: 'Saved.' }, { type: 'info', text: 'Note.' }]) {
    for (const banner of all(message)) {
      assert.equal(rtl(banner).length, 0);
      assert.ok(!textOf(banner).includes(AR));
    }
  }
});
