type ChatPart = { text: string };
type ChatTurn = { role: string; parts: ChatPart[] };

type AssistantRequest = {
  systemInstruction: string;
  contents: ChatTurn[];
  question: string;
  role: string;
  facts: Record<string, unknown>;
};

const FLASH_TTL_MS = 6 * 60 * 60 * 1000;
const FALLBACK_FLASH = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];

let cachedFlash: { name: string; at: number } | null = null;

const geminiHost = () => {
  const domain = ['generativelanguage', 'googleapis', 'com'].join('.');
  return `https://${domain}/v1beta`;
};

const cleanupAnswer = (value: string) => value.replace(/\*\*/g, '').trim();

const flashVersion = (name: string): number[] => {
  const match = name.match(/gemini-(\d+)(?:\.(\d+))?(?:\.(\d+))?-flash$/i);
  if (!match) return [0, 0, 0];
  return [Number(match[1] || 0), Number(match[2] || 0), Number(match[3] || 0)];
};

const wantsCopy = (question: string) =>
  /(נסח|ניסוח|טיוט|העתק|וואטסאפ|מסרון|הודע)/.test(question);

const discoverGeminiFlashModels = async (apiKey: string): Promise<string[]> => {
  if (cachedFlash && Date.now() - cachedFlash.at < FLASH_TTL_MS) {
    return [cachedFlash.name, ...FALLBACK_FLASH.filter((name) => name !== cachedFlash?.name)];
  }

  try {
    const response = await fetch(`${geminiHost()}/models?key=${encodeURIComponent(apiKey)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return FALLBACK_FLASH;

    const data = await response.json().catch(() => ({}));
    const names = (Array.isArray(data?.models) ? data.models : [])
      .filter((model: any) => Array.isArray(model?.supportedGenerationMethods) && model.supportedGenerationMethods.includes('generateContent'))
      .map((model: any) => String(model?.name || '').replace(/^models\//, ''))
      .filter((name: string) => /^gemini-\d+(?:\.\d+)*-flash$/.test(name));

    names.sort((left: string, right: string) => {
      const a = flashVersion(left);
      const b = flashVersion(right);
      for (let index = 0; index < 3; index += 1) {
        if (a[index] !== b[index]) return b[index] - a[index];
      }
      return 0;
    });

    if (names[0]) {
      cachedFlash = { name: names[0], at: Date.now() };
      return names.slice(0, 3);
    }
  } catch (error) {
    console.error('Gemini ListModels failed:', error instanceof Error ? error.message : 'unknown');
  }

  return FALLBACK_FLASH;
};

const generateWithGemini = async (apiKey: string, systemInstruction: string, contents: ChatTurn[]): Promise<string | null> => {
  let models = await discoverGeminiFlashModels(apiKey);
  let refreshed = false;

  for (let index = 0; index < models.length; index += 1) {
    const modelName = models[index];
    try {
      const response = await fetch(
        `${geminiHost()}/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemInstruction }] },
            contents,
            generationConfig: { temperature: 0.55, maxOutputTokens: 550 },
          }),
        }
      );
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        const text = data?.candidates?.at(0)?.content?.parts?.at(0)?.text;
        if (typeof text === 'string' && text.trim()) return text;
        continue;
      }

      const message = String(data?.error?.message || '');
      const retired = response.status === 404 || /not found|deprecated|no longer available|is not supported/i.test(message);
      if (retired && !refreshed) {
        cachedFlash = null;
        refreshed = true;
        models = await discoverGeminiFlashModels(apiKey);
        index = -1;
      }
    } catch (error) {
      console.error('Gemini generate failed:', error instanceof Error ? error.message : 'unknown');
    }
  }

  return null;
};

const generateWithChatProvider = async (
  url: string,
  apiKey: string,
  model: string,
  systemInstruction: string,
  contents: ChatTurn[]
): Promise<string | null> => {
  try {
    const messages = [
      { role: 'system', content: systemInstruction },
      ...contents.map((turn) => ({
        role: turn.role === 'model' ? 'assistant' : 'user',
        content: turn.parts.map((part) => part.text).join('\n'),
      })),
    ];
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.55,
        max_tokens: 550,
      }),
    });
    if (!response.ok) return null;
    const data = await response.json().catch(() => ({}));
    const text = data?.choices?.at(0)?.message?.content;
    return typeof text === 'string' && text.trim() ? text : null;
  } catch (error) {
    console.error('Backup assistant provider failed:', error instanceof Error ? error.message : 'unknown');
    return null;
  }
};

const localHebrewReply = (role: string, question: string, facts: Record<string, unknown>): string => {
  const businessName = String(facts.businessName || 'העסק');

  if (role === 'BUSINESS_OWNER') {
    if (/(נסח|ניסוח|טיוט|הודע|וואטסאפ|מסרון)/.test(question)) {
      if (/חג|שעות|סגור/.test(question)) {
        return `שלום,\n${businessName} מעדכן על שינוי בשעות הפעילות. נשמח לראות אתכם במועד הקרוב, ואפשר לקבוע תור ישירות מהקישור הקבוע של העסק.\nתודה, ${businessName}`;
      }
      return `היי!\nיש לנו מקום אצל ${businessName} ונשמח לשמור לכם תור. אפשר לקבוע בקליק מהקישור של העסק, ואם אין שעה פנויה אפשר להיכנס לרשימת ההמתנה.\nמחכים לכם, ${businessName}`;
    }
    if (/הכנס|תור|יומן|תפוס|שעה/.test(question)) {
      return [
        `מצב ${businessName} לפי הנתונים של העסק הזה בלבד:`,
        `תורים קרובים פעילים: ${Number(facts.upcomingAppointmentsCount || 0)}.`,
        `תורים ששולמו החודש: ${Number(facts.paidAppointmentsThisMonth || 0)}.`,
        `הכנסות ששולמו החודש: ₪${Number(facts.monthlyRevenueILS || 0)}.`,
        'כדי למלא שעות פנויות כדאי לפנות ללקוחות קבועים, להפעיל רשימת המתנה ולשלוח תזכורת קצרה.',
      ].join('\n');
    }
    return `אני היועץ של ${businessName}. אפשר לבקש ניסוח הודעה ללקוחות, או לשאול על התורים וההכנסות של העסק הזה בלבד.`;
  }

  if (role === 'SUPER_ADMIN') {
    return [
      'סיכום פלטפורמה לפי נתונים מצרפיים בלבד, בלי פרטים אישיים של עסקים או לקוחות:',
      `עסקים רשומים: ${Number(facts.totalBusinesses || 0)}.`,
      `מנויים פעילים: ${Number(facts.activeSubs || 0)}.`,
      `בתקופת ניסיון: ${Number(facts.trialSubs || 0)}.`,
      `מושעים: ${Number(facts.suspendedSubs || 0)}.`,
      `סה"כ תורים במערכת: ${Number(facts.totalAppointments || 0)}.`,
      'אני מסייע רק בתפעול SmartQueue ולא חושף טלפונים, הכנסות פרטיות או רשימות לקוחות.',
    ].join('\n');
  }

  const appointments = Array.isArray(facts.myAppointments) ? facts.myAppointments : [];
  if (/תור|ביטול|המתנה/.test(question)) {
    if (appointments.length === 0) {
      return 'אין לך כרגע תורים פעילים. בדף הבית בוחרים עסק, אחר כך שירות ותאריך. אם היום מלא, אפשר להיכנס לרשימת ההמתנה מתוך מסך הקביעה.';
    }
    const lines = appointments.slice(0, 5).map((item: any) =>
      `• ${item.business || 'עסק'} — ${item.service || 'טיפול'} בתאריך ${item.date || ''} בשעה ${item.time || ''}`
    );
    return `התורים הפעילים שלך:\n${lines.join('\n')}\nביטול תור זמין ממסך "התורים שלי", לפי מדיניות הביטול של העסק.`;
  }

  const businesses = Array.isArray(facts.businesses) ? facts.businesses : [];
  if (businesses.length > 0 && /עסק|מחיר|פתוח|טיפול|שירות/.test(question)) {
    const lines = businesses.slice(0, 8).map((item: any) => {
      const services = Array.isArray(item.services)
        ? item.services.slice(0, 3).map((service: any) => `${service.name} (₪${service.price})`).join(', ')
        : '';
      return `• ${item.name || 'עסק'}${item.address ? ` — ${item.address}` : ''}${services ? `: ${services}` : ''}`;
    });
    return `עסקים פעילים שאפשר לקבוע אצלם:\n${lines.join('\n')}`;
  }

  return 'אפשר לשאול אותי על עסקים, מחירים, התורים שלך, ביטול תור או רשימת המתנה. אני מציג רק את הנתונים של החשבון שלך ומידע ציבורי על עסקים פעילים.';
};

export class AiService {
  public static async generateAssistantAnswer(input: AssistantRequest): Promise<{ answer: string; offerCopy: boolean }> {
    const offerCopy = wantsCopy(input.question);
    const geminiKey = String(process.env.GEMINI_API_KEY || '').trim();
    const openaiKey = String(process.env.OPENAI_API_KEY || '').trim();
    const groqKey = String(process.env.GROQ_API_KEY || '').trim();

    if (geminiKey) {
      const geminiText = await generateWithGemini(geminiKey, input.systemInstruction, input.contents);
      if (geminiText) return { answer: cleanupAnswer(geminiText), offerCopy };
    }

    if (openaiKey) {
      const openaiText = await generateWithChatProvider(
        'https://api.openai.com/v1/chat/completions',
        openaiKey,
        'gpt-4o-mini',
        input.systemInstruction,
        input.contents
      );
      if (openaiText) return { answer: cleanupAnswer(openaiText), offerCopy };
    }

    if (groqKey) {
      const groqText = await generateWithChatProvider(
        'https://api.groq.com/openai/v1/chat/completions',
        groqKey,
        'llama-3.3-70b-versatile',
        input.systemInstruction,
        input.contents
      );
      if (groqText) return { answer: cleanupAnswer(groqText), offerCopy };
    }

    return {
      answer: localHebrewReply(input.role, input.question, input.facts),
      offerCopy,
    };
  }
}
