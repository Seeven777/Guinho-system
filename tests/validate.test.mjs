import { test } from 'node:test';
import assert from 'node:assert/strict';
import { intInRange, isUuid, readJson, validDueDate, validEmail } from '../lib/validate-core.ts';

test('validação: inteiro JSON de verdade, data real e e-mail', () => {
  assert.equal(intInRange(2, 1, 10), 2);
  assert.equal(intInRange('2', 1, 10), null);
  assert.equal(intInRange(true, 0, 10), null);
  assert.equal(intInRange(2.5, 1, 10), null);
  assert.equal(validDueDate('2026-12-24'), '2026-12-24');
  assert.equal(validDueDate('2026-02-31'), undefined);
  assert.equal(validDueDate(''), null);
  assert.ok(validEmail('guinho@exemplo.com'));
  assert.ok(!validEmail('sem-arroba'));
  assert.ok(isUuid('aaaaaaaa-1111-4111-8111-111111111111'));
  assert.ok(!isUuid('123'));
});

test('readJson: objeto pequeno sim; array, texto e payload grande não', async () => {
  const ok = new Request('http://local.test', {
    method: 'POST', body: JSON.stringify({ nome: 'Carlos' }),
    headers: { 'content-type': 'application/json' },
  });
  assert.deepEqual(await readJson(ok), { nome: 'Carlos' });

  const array = new Request('http://local.test', { method: 'POST', body: '[]' });
  assert.equal(await readJson(array), null);

  const broken = new Request('http://local.test', { method: 'POST', body: '{' });
  assert.equal(await readJson(broken), null);

  const huge = new Request('http://local.test', {
    method: 'POST', body: JSON.stringify({ texto: 'x'.repeat(70_000) }),
  });
  assert.equal(await readJson(huge), null);
});
