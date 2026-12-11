// Mowa na tekst (głosówki z Telegrama). OpenAI przyjmuje .ogg (Telegram nazywa je .oga, to ten sam format).
// Model z TRANSKRYPCJA_MODEL; domyślnie gpt-4o-mini-transcribe (jak w asystencie pośrednika). Koszt rzędu groszy za minutę.
export const transkrypcjaDostepna = () => !!process.env.OPENAI_API_KEY;

export async function transkrybuj(audio: Buffer, slownik = ''): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Brak OPENAI_API_KEY');
  const f = new FormData();
  f.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/ogg' }), 'notatka.ogg');
  f.append('model', process.env.TRANSKRYPCJA_MODEL || 'gpt-4o-mini-transcribe');
  f.append('language', 'pl');
  // podpowiedź słownictwa poprawia nazwy branżowe (np. „roleta dzień-noc, plisa, moskitiera, kaseta”)
  if (slownik) f.append('prompt', slownik);
  const r = await fetch(`${process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/audio/transcriptions`, {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: f,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Transkrypcja: ${d.error?.message ?? r.status}`);
  return String(d.text ?? '').trim();
}
