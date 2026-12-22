// Koszt wywołania AI pokazywany w sprawdzianie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kosztAI, MODEL, MODELE } from './ai.ts';

test('koszt AI: zapis cache 2×, odczyt osobną stawką, Sonnet za połowę Opusa', () => {
  const u = { input_tokens: 1_000, output_tokens: 500, cache_creation_input_tokens: 20_000, cache_read_input_tokens: 10_000 };
  assert.ok(MODELE[MODEL]);   // bot używa modelu, którego koszt znamy
  assert.equal(kosztAI('claude-opus-5-5', u)!.toFixed(4), '0.1760');
  assert.equal(kosztAI('claude-sonnet-5-6', u)!.toFixed(4), '0.0880');
  assert.equal(kosztAI('inny-model', u), null);
});
