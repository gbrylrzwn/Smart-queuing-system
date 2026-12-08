type ChatPart = { text?: string; inlineData?: { mimeType: string; data: string } };
type ChatTurn = { role: string; parts: ChatPart[] };

type AssistantImage = { mimeType: string; data: string };

type AssistantRequest = {
  systemInstruction: string;
  contents: ChatTurn[];
  question: string;
  image?: AssistantImage | null;
  /** לקוח מחובר: עוזר קביעת תורים בלבד, בלי תמונה גם אם נשלחה בבקשה. */
  bookingAssistant?: boolean;
};

export const CLIENT_DAILY_MESSAGE_LIMIT = 10;

export const CLIENT_DAILY_LIMIT_MESSAGE =
  'הגעת למכסת 10 ההודעות היומית של עוזר קביעת התורים. אפשר להמשיך לשאול שוב מחר.';

const clientDailyUsage = new Map<string, number>();

const clientUsageKey = (userId: number, dayKey: string) => `${userId}:${dayKey}`;

const pruneClientDailyUsage = (dayKey: string) => {
  const suffix = `:${dayKey}`;
  for (const key of clientDailyUsage.keys()) {
    if (!key.endsWith(suffix)) clientDailyUsage.delete(key);
  }
};

export const rememberClientDailyCount = (userId: number, dayKey: string, count: number) => {
  pruneClientDailyUsage(dayKey);
  clientDailyUsage.set(clientUsageKey(userId, dayKey), Math.max(0, Math.round(count)));
};

/** גיבוי בזיכרון כששמירת המונה בבסיס הנתונים אינה זמינה. */
export const consumeClientDailyMessageMemory = (
  userId: number,
  dayKey: string,
): { allowed: boolean; used: number; remaining: number } => {
  pruneClientDailyUsage(dayKey);
  const key = clientUsageKey(userId, dayKey);
  const used = clientDailyUsage.get(key) || 0;
  if (used >= CLIENT_DAILY_MESSAGE_LIMIT) {
    return { allowed: false, used, remaining: 0 };
  }
  const next = used + 1;
  clientDailyUsage.set(key, next);
  return { allowed: true, used: next, remaining: CLIENT_DAILY_MESSAGE_LIMIT - next };
};

const assistantImage = (input: AssistantRequest): AssistantImage | null =>
  input.bookingAssistant ? null : input.image || null;

type GeminiFailure = {
  ok: false;
  kind: 'auth' | 'unavailable';
  status: number;
  reason: string;
};

type GeminiSuccess = { ok: true; text: string };

const FLASH_TTL_MS = 6 * 60 * 60 * 1000;
const EXHAUSTED_TTL_MS = 60 * 60 * 1000;
const PRIORITY_FLASH = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
];
const AUTH_MESSAGE = 'שגיאת חיבור לשירות הבינה המלאכותית (יש לבדוק את מפתח ה-API בשרת)';
const UNAVAILABLE_MESSAGE = 'לא התקבלה תשובה חיה משירות הבינה המלאכותית. נסה שוב בעוד רגע.';

let cachedFlash: { names: string[]; at: number } | null = null;
const exhaustedUntil = new Map<string, number>();

const geminiHost = () => 'https://generativelanguage.googleapis.com/v1beta';

const readGeminiApiKeys = (): string[] => {
  const primary = String(process.env.GEMINI_API_KEY || '').trim();
  const backup = String(process.env.GEMINI_API_KEY_BACKUP || '').trim();
  return Array.from(new Set([primary, backup].filter((key) => key.length > 0)));
};

const cleanupAnswer = (value: string) =>
  value
    .replace(/\*\*/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();

const wantsCopy = (question: string) =>
  /(נסח|ניסוח|טיוט|העתק|וואטסאפ|מסרון|הודע)/.test(question);

const isGeminiFlashModel = (name: string): boolean =>
  /^gemini-/i.test(name) && /flash/i.test(name);

const isExperimentalFlash = (name: string): boolean =>
  /preview|experimental|-exp(?:-|$)|gemini-3(?:[.-]|$)/i.test(name);

const flashTier = (name: string): number => {
  const priority = PRIORITY_FLASH.indexOf(name);
  if (priority >= 0) return priority;
  if (isExperimentalFlash(name)) return 100;
  return 10;
};

const orderFlashModels = (names: string[]): string[] => {
  const unique = Array.from(new Set(names.filter((name) => isGeminiFlashModel(name))));
  for (const preferred of PRIORITY_FLASH) {
    if (!unique.includes(preferred)) unique.push(preferred);
  }
  unique.sort((left, right) => {
    const byTier = flashTier(left) - flashTier(right);
    if (byTier !== 0) return byTier;
    return left.localeCompare(right);
  });
  return unique;
};

const exhaustionKey = (apiKey: string, modelName: string) => `${apiKey}\0${modelName}`;

const isModelExhausted = (apiKey: string, modelName: string): boolean => {
  const key = exhaustionKey(apiKey, modelName);
  const until = exhaustedUntil.get(key);
  if (!until) return false;
  if (Date.now() >= until) {
    exhaustedUntil.delete(key);
    return false;
  }
  return true;
};

const markModelExhausted = (apiKey: string, modelName: string) => {
  const now = Date.now();
  for (const [key, until] of exhaustedUntil) {
    if (until <= now) exhaustedUntil.delete(key);
  }
  exhaustedUntil.set(exhaustionKey(apiKey, modelName), now + EXHAUSTED_TTL_MS);
};

const readErrorReason = (data: any): string => {
  const status = typeof data?.error?.status === 'string' ? data.error.status : '';
  const message = typeof data?.error?.message === 'string' ? data.error.message : '';
  const block = typeof data?.promptFeedback?.blockReason === 'string' ? data.promptFeedback.blockReason : '';
  return [status, message, block].filter(Boolean).join(' — ') || 'unknown';
};

const isQuotaExhausted = (status: number, reason: string): boolean => {
  if (status === 429) return true;
  return /resource_exhausted|\bquota\b|rate[- ]limit|exceeded your/i.test(reason);
};

const isRetiredModel = (status: number, reason: string): boolean =>
  status === 404 || /not found|deprecated|no longer available|is not supported|unknown model/i.test(reason);

const isAuthFailure = (status: number, reason: string): boolean => {
  if (isQuotaExhausted(status, reason) || isRetiredModel(status, reason)) return false;
  if (status === 401 || status === 403) return true;
  return /api[ _-]?key|unauthenticated|permission denied|billing|expired/i.test(reason);
};

const extractAnswerText = (data: any): string => {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((part: any) => part && part.thought !== true && typeof part.text === 'string')
    .map((part: any) => String(part.text).trim())
    .filter(Boolean)
    .join('\n')
    .trim();
};

const discoverGeminiFlashModels = async (
  apiKey: string
): Promise<{ ok: true; models: string[] } | GeminiFailure> => {
  if (cachedFlash && Date.now() - cachedFlash.at < FLASH_TTL_MS) {
    return { ok: true, models: orderFlashModels(cachedFlash.names) };
  }

  try {
    const discovered: string[] = [];
    let pageToken = '';

    for (let page = 0; page < 3; page += 1) {
      const url = new URL(`${geminiHost()}/models`);
      url.searchParams.set('key', apiKey);
      if (pageToken) url.searchParams.set('pageToken', pageToken);

      const response = await fetch(url, {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const reason = readErrorReason(data);
        console.error(`[Gemini] ListModels failed status=${response.status} reason=${reason}`);
        if (isAuthFailure(response.status, reason)) {
          return { ok: false, kind: 'auth', status: response.status, reason };
        }
        break;
      }

      const pageNames = (Array.isArray(data?.models) ? data.models : [])
        .filter(
          (model: any) =>
            Array.isArray(model?.supportedGenerationMethods) &&
            model.supportedGenerationMethods.includes('generateContent')
        )
        .map((model: any) => String(model?.name || '').replace(/^models\//, ''))
        .filter((name: string) => isGeminiFlashModel(name));
      discovered.push(...pageNames);

      pageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : '';
      if (!pageToken) break;
    }

    const models = orderFlashModels(discovered);
    if (discovered.length > 0) {
      cachedFlash = { names: models, at: Date.now() };
    }
    return { ok: true, models };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown';
    console.error(`[Gemini] ListModels failed status=0 reason=${reason}`);
    return { ok: true, models: orderFlashModels(PRIORITY_FLASH) };
  }
};

const postGenerateContent = async (
  apiKey: string,
  modelName: string,
  systemInstruction: string,
  contents: ChatTurn[],
  disableThinking: boolean
): Promise<{ response: Response; data: any }> => {
  const response = await fetch(
    `${geminiHost()}/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 4096,
          ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    }
  );
  const data = await response.json().catch(() => ({}));
  return { response, data };
};

const generateWithGemini = async (
  apiKeys: string[],
  systemInstruction: string,
  contents: ChatTurn[]
): Promise<GeminiSuccess | GeminiFailure> => {
  const deadKeys = new Set<string>();
  let models: string[] | null = null;
  let lastAuth: GeminiFailure | null = null;

  for (const apiKey of apiKeys) {
    const discovered = await discoverGeminiFlashModels(apiKey);
    if (discovered.ok) {
      models = discovered.models;
      break;
    }
    deadKeys.add(apiKey);
    lastAuth = discovered;
  }

  if (!models) {
    return (
      lastAuth ?? {
        ok: false,
        kind: 'auth',
        status: 0,
        reason: 'API key not configured',
      }
    );
  }

  let refreshed = false;
  let lastSoft: GeminiFailure | null = null;

  for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex += 1) {
    const apiKey = apiKeys[keyIndex];
    if (deadKeys.has(apiKey)) continue;
    if (keyIndex > 0) {
      console.error('[Gemini] trying backup API key after the previous key did not return a live answer');
    }

    let attempted = false;
    for (let index = 0; index < models.length; index += 1) {
      const modelName = models[index];
      if (isModelExhausted(apiKey, modelName)) continue;
      attempted = true;

      try {
        const textOnly = !contents.some((turn) => turn.parts.some((part) => Boolean(part.inlineData)));
        let { response, data } = await postGenerateContent(apiKey, modelName, systemInstruction, contents, textOnly);
        let reason = readErrorReason(data);

        if (!response.ok && textOnly && /thinking/i.test(reason)) {
          const retry = await postGenerateContent(apiKey, modelName, systemInstruction, contents, false);
          response = retry.response;
          data = retry.data;
          reason = readErrorReason(retry.data);
        }

        if (!textOnly && response.ok && !extractAnswerText(data)) {
          const retry = await postGenerateContent(apiKey, modelName, systemInstruction, contents, true);
          if (retry.response.ok && extractAnswerText(retry.data)) {
            response = retry.response;
            data = retry.data;
          } else if (!retry.response.ok) {
            response = retry.response;
            data = retry.data;
            reason = readErrorReason(retry.data);
          }
        }

        if (response.ok) {
          const text = extractAnswerText(data);
          if (text) return { ok: true, text };
          lastSoft = { ok: false, kind: 'unavailable', status: response.status, reason: 'empty generateContent text' };
          console.error(`[Gemini] generateContent empty status=${response.status} model=${modelName} reason=${lastSoft.reason}`);
          continue;
        }

        reason = readErrorReason(data);
        const retired = isRetiredModel(response.status, reason);
        const quota = isQuotaExhausted(response.status, reason);

        if (retired || quota) {
          if (retired) {
            for (const key of apiKeys) markModelExhausted(key, modelName);
          } else {
            markModelExhausted(apiKey, modelName);
          }
          lastSoft = { ok: false, kind: 'unavailable', status: response.status, reason };
          console.error(
            `[Gemini] generateContent failed status=${response.status} model=${modelName} reason=${reason}; trying next candidate`
          );

          if (retired && !refreshed) {
            cachedFlash = null;
            refreshed = true;
            const again = await discoverGeminiFlashModels(apiKey);
            if (again.ok) {
              for (const name of again.models) {
                if (!models.includes(name)) models.push(name);
              }
            }
          }
          continue;
        }

        console.error(`[Gemini] generateContent failed status=${response.status} model=${modelName} reason=${reason}`);

        if (isAuthFailure(response.status, reason)) {
          deadKeys.add(apiKey);
          lastAuth = { ok: false, kind: 'auth', status: response.status, reason };
          break;
        }

        lastSoft = { ok: false, kind: 'unavailable', status: response.status, reason };
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown';
        console.error(`[Gemini] generateContent failed status=0 model=${modelName} reason=${reason}`);
        lastSoft = { ok: false, kind: 'unavailable', status: 0, reason };
      }
    }

    if (!attempted) {
      lastSoft = {
        ok: false,
        kind: 'unavailable',
        status: 429,
        reason: 'all candidate models temporarily exhausted',
      };
    }
  }

  return (
    lastSoft ??
    lastAuth ?? {
      ok: false,
      kind: 'unavailable',
      status: 0,
      reason: 'no live Gemini response',
    }
  );
};

const buildContents = (contents: ChatTurn[], question: string, image?: AssistantImage | null): ChatTurn[] => {
  const turns: ChatTurn[] = contents
    .map((turn) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: turn.parts.map((part) => part.text || '').join('\n').trim() }],
    }))
    .filter((turn) => (turn.parts[0]?.text || '').length > 0)
    .slice(-8);

  const last = turns.at(-1);
  if (!last || last.role !== 'user' || last.parts[0]?.text !== question) {
    turns.push({ role: 'user', parts: [{ text: question }] });
  }
  if (image) {
    const target = [...turns].reverse().find((turn) => turn.role === 'user');
    if (target) target.parts.push({ inlineData: image });
  }
  return turns;
};

/** אותו הרכב הודעות למצב JSON ולזרם SSE, כולל לקוח מחובר בלי תמונה. */
const preparedContents = (input: AssistantRequest): ChatTurn[] =>
  buildContents(input.contents, input.question, assistantImage(input));

const postStreamContent = async (
  apiKey: string,
  modelName: string,
  systemInstruction: string,
  contents: ChatTurn[],
  disableThinking: boolean
): Promise<{ response: Response; data: any }> => {
  const response = await fetch(
    `${geminiHost()}/models/${modelName}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 4096,
          ...(disableThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    }
  );
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    return { response, data };
  }
  return { response, data: null };
};

const readGeminiStream = async (response: Response, onDelta: (delta: string) => void): Promise<string> => {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  const consume = (block: string) => {
    for (const line of block.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const text = extractAnswerText(JSON.parse(payload));
        if (!text) continue;
        const delta = full && text.startsWith(full) ? text.slice(full.length) : text;
        full = full && text.startsWith(full) ? text : `${full}${text}`;
        if (delta) onDelta(delta);
      } catch {
        // קטע חלקי לא שובר את הזרם
      }
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';
    for (const part of parts) consume(part);
  }
  if (buffer.trim()) consume(buffer);
  return full;
};

const streamWithGemini = async (
  apiKeys: string[],
  systemInstruction: string,
  contents: ChatTurn[],
  onDelta: (delta: string) => void
): Promise<GeminiSuccess | GeminiFailure> => {
  const deadKeys = new Set<string>();
  const cached = cachedFlash && Date.now() - cachedFlash.at < FLASH_TTL_MS ? orderFlashModels(cachedFlash.names) : null;
  let models = cached && cached.length > 0 ? [...cached] : orderFlashModels(PRIORITY_FLASH);
  let refreshed = false;
  let lastAuth: GeminiFailure | null = null;
  let lastSoft: GeminiFailure | null = null;
  let emittedText = '';
  const emit = (delta: string) => {
    emittedText += delta;
    onDelta(delta);
  };

  for (let keyIndex = 0; keyIndex < apiKeys.length; keyIndex += 1) {
    const apiKey = apiKeys[keyIndex];
    if (deadKeys.has(apiKey)) continue;
    let attempted = false;

    for (let index = 0; index < models.length; index += 1) {
      const modelName = models[index];
      if (isModelExhausted(apiKey, modelName)) continue;
      attempted = true;
      try {
        const textOnly = !contents.some((turn) => turn.parts.some((part) => Boolean(part.inlineData)));
        let { response, data } = await postStreamContent(apiKey, modelName, systemInstruction, contents, textOnly);
        let reason = data ? readErrorReason(data) : '';

        if (!response.ok && textOnly && /thinking/i.test(reason)) {
          const retry = await postStreamContent(apiKey, modelName, systemInstruction, contents, false);
          response = retry.response;
          data = retry.data;
          reason = data ? readErrorReason(data) : '';
        }

        if (response.ok) {
          const text = await readGeminiStream(response, emit);
          if (text.trim() || emittedText.trim()) return { ok: true, text: text || emittedText };
          lastSoft = { ok: false, kind: 'unavailable', status: response.status, reason: 'empty stream text' };
          continue;
        }

        reason = readErrorReason(data);
        const retired = isRetiredModel(response.status, reason);
        const quota = isQuotaExhausted(response.status, reason);
        if (retired || quota) {
          if (retired) {
            for (const key of apiKeys) markModelExhausted(key, modelName);
          } else {
            markModelExhausted(apiKey, modelName);
          }
          lastSoft = { ok: false, kind: 'unavailable', status: response.status, reason };
          if (retired && !refreshed) {
            cachedFlash = null;
            refreshed = true;
            const again = await discoverGeminiFlashModels(apiKey);
            if (again.ok) {
              for (const name of again.models) {
                if (!models.includes(name)) models.push(name);
              }
            }
          }
          continue;
        }

        if (isAuthFailure(response.status, reason)) {
          deadKeys.add(apiKey);
          lastAuth = { ok: false, kind: 'auth', status: response.status, reason };
          break;
        }
        lastSoft = { ok: false, kind: 'unavailable', status: response.status, reason };
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown';
        console.error(`[Gemini] streamGenerateContent failed status=0 model=${modelName} reason=${reason}`);
        if (emittedText.trim()) return { ok: true, text: emittedText };
        lastSoft = { ok: false, kind: 'unavailable', status: 0, reason };
      }
    }

    if (!attempted) {
      lastSoft = { ok: false, kind: 'unavailable', status: 429, reason: 'all candidate models temporarily exhausted' };
    }
  }

  return lastSoft ?? lastAuth ?? { ok: false, kind: 'unavailable', status: 0, reason: 'no live Gemini stream' };
};

export class AiService {
  public static async generateAssistantAnswer(
    input: AssistantRequest
  ): Promise<{ answer: string; offerCopy: boolean }> {
    const offerCopy = wantsCopy(input.question);
    const apiKeys = readGeminiApiKeys();

    if (apiKeys.length === 0) {
      console.error('[Gemini] GEMINI_API_KEY is missing on the server. status=0 reason=API key not configured');
      return { answer: AUTH_MESSAGE, offerCopy: false };
    }

    const result = await generateWithGemini(
      apiKeys,
      input.systemInstruction,
      preparedContents(input)
    );
    if (result.ok) {
      return { answer: cleanupAnswer(result.text), offerCopy };
    }

    if (result.kind === 'auth') {
      console.error(`[Gemini] auth rejected status=${result.status} reason=${result.reason}`);
      return { answer: AUTH_MESSAGE, offerCopy: false };
    }

    console.error(`[Gemini] live answer unavailable status=${result.status} reason=${result.reason}`);
    return { answer: UNAVAILABLE_MESSAGE, offerCopy: false };
  }

  /** זורם טוקנים ברגע שהם מגיעים. אם הזרם נכשל לפני הטקסט הראשון, נופל לתשובה המלאה הקיימת. */
  public static async streamAssistantAnswer(
    input: AssistantRequest,
    onDelta: (delta: string) => void,
  ): Promise<{ answer: string; offerCopy: boolean }> {
    const offerCopy = wantsCopy(input.question);
    const apiKeys = readGeminiApiKeys();
    const contents = preparedContents(input);

    if (apiKeys.length === 0) {
      console.error('[Gemini] GEMINI_API_KEY is missing on the server. status=0 reason=API key not configured');
      return { answer: AUTH_MESSAGE, offerCopy: false };
    }

    let emitted = false;
    const streamed = await streamWithGemini(apiKeys, input.systemInstruction, contents, (delta) => {
      emitted = true;
      onDelta(delta);
    });
    if (streamed.ok) {
      return { answer: cleanupAnswer(streamed.text), offerCopy };
    }

    if (!emitted) {
      const fallback = await generateWithGemini(apiKeys, input.systemInstruction, contents);
      if (fallback.ok) {
        const answer = cleanupAnswer(fallback.text);
        if (answer) onDelta(answer);
        return { answer, offerCopy };
      }
      if (fallback.kind === 'auth') return { answer: AUTH_MESSAGE, offerCopy: false };
    }

    console.error(`[Gemini] stream unavailable status=${streamed.status} reason=${streamed.reason}`);
    return { answer: streamed.kind === 'auth' ? AUTH_MESSAGE : UNAVAILABLE_MESSAGE, offerCopy: false };
  }
}
