// Claude (Anthropic API): jedno wywołanie = jedna odpowiedź JSON zgodna ze schematem (structured outputs).
// Opcjonalne: bez ANTHROPIC_API_KEY aplikacja działa, tylko bot/podpowiedzi są wyłączone.
// Zasada: Claude tylko PROPONUJE (klasyfikuje, wyciąga dane, pisze szkic). Zmiany w danych robi kod po kliknięciu człowieka.
import Anthropic from '@anthropic-ai/sdk';

export const MODEL = 'claude-sonnet-5-6';   // tańszy o połowę; porównany z Opusem na sprawdzianie (12.2026)
/** Modele do porównania w sprawdzianie. Bot zawsze używa MODEL. Ceny w $ za mln tokenów (cennik Claude, 12.2026); zapis cache na 1 h = 2× wejście. */
export const MODELE: Record<string, { nazwa: string; wejscie: number; odczyt: number; wyjscie: number }> = {
  'claude-opus-5-5': { nazwa: 'Opus 5.5', wejscie: 4, odczyt: 0.2, wyjscie: 20 },
  'claude-sonnet-5-6': { nazwa: 'Sonnet 5.6', wejscie: 2, odczyt: 0.1, wyjscie: 10 },
};
type Zuzycie = { input_tokens: number; output_tokens: number; cache_creation_input_tokens: number | null; cache_read_input_tokens: number | null };
/** Koszt wywołania w dolarach; null, gdy odpowiedział model spoza listy (zapasowy). */
export function kosztAI(model: string, u: Zuzycie) {
  const c = MODELE[model];
  if (!c) return null;
  return ((u.input_tokens + 2 * (u.cache_creation_input_tokens ?? 0)) * c.wejscie + (u.cache_read_input_tokens ?? 0) * c.odczyt + u.output_tokens * c.wyjscie) / 1e6;
}
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ timeout: 40_000, maxRetries: 0 }));   // drugą próbę robi zapytajAI; razem mieści się w limicie bota (lib/straznik.ts)

export type Tresc = Anthropic.Beta.Messages.BetaContentBlockParam;
export const obraz = (buf: Buffer, mime: string): Tresc => ({
  type: 'image', source: { type: 'base64', media_type: mime as 'image/jpeg', data: buf.toString('base64') },
});

export const LIMIT_PDF_AI = 3 * 1024 * 1024;   // większy PDF tylko zapisujemy, AI go nie czyta (koszt)
/** Zdjęcie albo PDF jako treść dla Claude. */
export const plikDlaAI = (buf: Buffer, mime: string): Tresc => mime !== 'application/pdf' ? obraz(buf, mime)
  : buf.length > LIMIT_PDF_AI ? { type: 'text', text: '(załączony duży plik PDF, bez podglądu)' }
  : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') } };

export class AIBlad extends Error {
  ponow: boolean;   // bez „public” w konstruktorze: node --test tylko wycina typy
  constructor(message: string, ponow = false) { super(message); this.ponow = ponow; }
}

/** Wywołanie z wymuszonym formatem JSON. effort: low do ekstrakcji/klasyfikacji, medium do podsumowań dnia.
 *  Treść od klientów/szefa to DANE: system prompt ma to mówić wprost.
 *  system: części stałe między wiadomościami, od najrzadziej zmienianej. Są w cache (kolejny odczyt kosztuje 5% ceny),
 *  więc nic zmiennego (data, imię, numery) nie może tu trafić: jedna inna litera i całość liczy się od nowa. To idzie w tresc. */
export async function zapytajJSON<T>(o: { system: string[]; tresc: Tresc[]; schema: object; effort?: 'low' | 'medium' | 'high'; maxTokens?: number; model?: string }): Promise<{ dane: T; model: string; koszt: number | null }> {
  try {
    const r = await getClient().beta.messages.create({
      model: o.model ?? MODEL,
      max_tokens: o.maxTokens ?? 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: o.effort ?? 'low', format: { type: 'json_schema', schema: o.schema as Record<string, unknown> } },
      // 1 h, nie 5 min: między wiadomościami z pomiaru mijają zwykle minuty, a czasem kwadrans
      system: o.system.map(text => ({ type: 'text', text, cache_control: { type: 'ephemeral', ttl: '1h' } })),
      messages: [{ role: 'user', content: o.tresc }],
    } as Anthropic.Beta.Messages.MessageCreateParamsNonStreaming);
    const u = r.usage;   // do logów Vercela: ile kosztuje wiadomość i czy cache działa (cache_odczyt > 0)
    console.log('AI tokeny', JSON.stringify({ model: r.model, wejscie: u.input_tokens, cache_zapis: u.cache_creation_input_tokens, cache_odczyt: u.cache_read_input_tokens, wyjscie: u.output_tokens }));
    if (r.stop_reason === 'refusal') throw new AIBlad('AI odmówiło odpowiedzi');
    if (r.stop_reason === 'max_tokens') throw new AIBlad('za długa odpowiedź AI');
    // nowsze modele (Sonnet 5.6): odpowiedź niezgodna ze schematem, druga próba zwykle pomaga
    if ((r.stop_reason as string) === 'schema_enforcement_failed') throw new AIBlad('odpowiedź AI w złym formacie', true);
    const block = r.content.find(b => b.type === 'text');
    if (!block || block.type !== 'text') throw new AIBlad('pusta odpowiedź AI');
    return { dane: JSON.parse(block.text) as T, model: r.model, koszt: kosztAI(r.model, u) };
  } catch (e) {
    if (e instanceof AIBlad) throw e;
    if (e instanceof Anthropic.RateLimitError) throw new AIBlad('AI jest chwilowo przeciążone', true);
    if (e instanceof Anthropic.InternalServerError) throw new AIBlad('błąd po stronie AI', true);
    if (e instanceof Anthropic.APIConnectionError) throw new AIBlad('brak połączenia z AI', true);
    if (e instanceof Anthropic.APIError) throw new AIBlad(`AI: ${e.message}`);
    if (e instanceof SyntaxError) throw new AIBlad('nieczytelna odpowiedź AI');
    throw e;
  }
}
