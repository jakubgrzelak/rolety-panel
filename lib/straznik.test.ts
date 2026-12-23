import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dwaRazy, pilnuj, sprawdzCzas } from './straznik.ts';

const czekaj = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

test('udana praca: bez dodatkowej odpowiedzi', async () => {
  let klopoty = 0;
  await pilnuj(async () => {}, async () => { klopoty++; }, 50);
  await czekaj(80);
  assert.equal(klopoty, 0);
});

test('błąd: jedna odpowiedź, od razu', async () => {
  const k: [string, boolean][] = [];
  await pilnuj(async () => { throw new Error('bum'); }, async (e, po) => { k.push([(e as Error).message, po]); }, 50);
  await czekaj(80);
  assert.deepEqual(k, [['bum', false]]);
});

test('za długo: odpowiedź po limicie, a spóźniona praca nic już nie zapisuje', async () => {
  let klopoty = 0, zapisane = false;
  await pilnuj(async s => { await czekaj(60); sprawdzCzas(s); zapisane = true; }, async (_, po) => { assert.equal(po, true); klopoty++; }, 20);
  assert.equal(klopoty, 1);
  await czekaj(80);
  assert.equal(klopoty, 1);
  assert.equal(zapisane, false);
});

test('dwaRazy: druga próba po błędzie', async () => {
  let n = 0;
  assert.equal(await dwaRazy(async () => { if (++n === 1) throw new Error('sieć'); return 'ok'; }, 1), 'ok');
});
