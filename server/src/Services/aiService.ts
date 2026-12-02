type ChatPart = { text: string };
type ChatTurn = { role: string; parts: ChatPart[] };

type AssistantRequest = {
  systemInstruction: string;
  contents: ChatTurn[];
  question: string;
};

type GeminiFailure = {
  ok: false;
  kind: 'auth' | 'unavailable';
  status: number;
  reason: string;
};

type GeminiSuccess = { ok: true; text: string };

const FLASH_TTL_MS = 6 * 60 * 60 * 1000;
const PREFERRED_FLASH = ['gemini-2.5-flash', 'gemini-2.0-flash'];
const AUTH_MESSAGE = 'שגיאת חיבור לשירות הבינה המלאכותית (יש לבדוק את מפתח ה-API בשרת)';
const UNAVAILABLE_MESSAGE = 'לא התקבלה תשובה חיה משירות הבינה המלאכותית. נסה שוב בעוד רגע.';

let cachedFlash: { names: string[]; at: number } | null = null;

const geminiHost = () => 'https://generativelanguage.googleapis.com/v1beta';

const cleanupAnswer = (value: string) =>
  value
    .replace(/\*\*/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();

const wantsCopy = (question: string) =>
  /(נסח|ניסוח|טיוט|העתק|וואטסאפ|מסרון|הודע)/.test(question);

const flashRank = (name: string): number => {
  const match = name.match(/^gemini-(\d+)(?:\.(\d+))?(?:\.(\d+))?-flash$/i);
  if (!match) return -1;
  return Number(match[1]) * 1_000_000 + Number(match[2] || 0) * 1_000 + Number(match[3] || 0);
};

const readErrorReason = (data: any): string => {
  const status = typeof data?.error?.status === 'string' ? data.error.status : '';
  const message = typeof data?.error?.message === 'string' ? data.error.message : '';
  const block = typeof data?.promptFeedback?.blockReason === 'string' ? data.promptFeedback.blockReason : '';
  return [status, message, block].filter(Boolean).join(' — ') || 'unknown';
};

const isAuthOrQuota = (status: number, reason: string): boolean => {
  if (status === 401 || status === 403 || status === 429) return true;
  return /api[ _-]?key|unauthenticated|permission denied|quota|resource_exhausted|billing|exceeded your|expired/i.test(reason);
};

const isRetiredModel = (status: number, reason: string): boolean =>
  status === 404 || /not found|deprecated|no longer available|is not supported|unknown model/i.test(reason);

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

const orderFlashModels = (names: string[]): string[] => {
  const unique = Array.from(new Set(names.filter((name) => flashRank(name) >= 0)));
  unique.sort((left, right) => flashRank(right) - flashRank(left));
  for (const preferred of PREFERRED_FLASH) {
    if (!unique.includes(preferred)) unique.push(preferred);
  }
  return unique.slice(0, 4);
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
        if (isAuthOrQuota(response.status, reason)) {
          return { ok: false, kind: 'auth', status: response.status, reason };
        }
        return { ok: true, models: orderFlashModels(PREFERRED_FLASH) };
      }

      const pageNames = (Array.isArray(data?.models) ? data.models : [])
        .filter(
          (model: any) =>
            Array.isArray(model?.supportedGenerationMethods) &&
            model.supportedGenerationMethods.includes('generateContent')
        )
        .map((model: any) => String(model?.name || '').replace(/^models\//, ''))
        .filter((name: string) => flashRank(name) >= 0);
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
    return { ok: true, models: orderFlashModels(PREFERRED_FLASH) };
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
  apiKey: string,
  systemInstruction: string,
  contents: ChatTurn[]
): Promise<GeminiSuccess | GeminiFailure> => {
  const discovered = await discoverGeminiFlashModels(apiKey);
  if (!discovered.ok) return discovered;

  let models = discovered.models;
  let refreshed = false;
  let lastFailure: GeminiFailure = {
    ok: false,
    kind: 'unavailable',
    status: 0,
    reason: 'no live Gemini response',
  };

  for (let index = 0; index < models.length; index += 1) {
    const modelName = models[index];
    try {
      let { response, data } = await postGenerateContent(apiKey, modelName, systemInstruction, contents, false);
      let reason = readErrorReason(data);

      if (response.ok && !extractAnswerText(data)) {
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
        lastFailure = { ok: false, kind: 'unavailable', status: response.status, reason: 'empty generateContent text' };
        console.error(`[Gemini] generateContent empty status=${response.status} model=${modelName} reason=${lastFailure.reason}`);
        continue;
      }

      reason = readErrorReason(data);
      console.error(`[Gemini] generateContent failed status=${response.status} model=${modelName} reason=${reason}`);

      if (isAuthOrQuota(response.status, reason)) {
        return { ok: false, kind: 'auth', status: response.status, reason };
      }

      lastFailure = { ok: false, kind: 'unavailable', status: response.status, reason };

      if (isRetiredModel(response.status, reason) && !refreshed) {
        cachedFlash = null;
        refreshed = true;
        const again = await discoverGeminiFlashModels(apiKey);
        if (!again.ok) return again;
        models = again.models;
        index = -1;
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown';
      console.error(`[Gemini] generateContent failed status=0 model=${modelName} reason=${reason}`);
      lastFailure = { ok: false, kind: 'unavailable', status: 0, reason };
    }
  }

  return lastFailure;
};

const buildContents = (contents: ChatTurn[], question: string): ChatTurn[] => {
  const turns = contents
    .map((turn) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: turn.parts.map((part) => part.text).join('\n').trim() }],
    }))
    .filter((turn) => turn.parts[0].text.length > 0)
    .slice(-12);

  const last = turns.at(-1);
  if (!last || last.role !== 'user' || last.parts[0].text !== question) {
    turns.push({ role: 'user', parts: [{ text: question }] });
  }
  return turns;
};

export class AiService {
  public static async generateAssistantAnswer(
    input: AssistantRequest
  ): Promise<{ answer: string; offerCopy: boolean }> {
    const offerCopy = wantsCopy(input.question);
    const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();

    if (!geminiKey) {
      console.error('[Gemini] GEMINI_API_KEY is missing on the server. status=0 reason=API key not configured');
      return { answer: AUTH_MESSAGE, offerCopy: false };
    }

    const result = await generateWithGemini(geminiKey, input.systemInstruction, buildContents(input.contents, input.question));
    if (result.ok) {
      return { answer: cleanupAnswer(result.text), offerCopy };
    }

    if (result.kind === 'auth') {
      console.error(`[Gemini] auth/quota rejected status=${result.status} reason=${result.reason}`);
      return { answer: AUTH_MESSAGE, offerCopy: false };
    }

    console.error(`[Gemini] live answer unavailable status=${result.status} reason=${result.reason}`);
    return { answer: UNAVAILABLE_MESSAGE, offerCopy: false };
  }
}
