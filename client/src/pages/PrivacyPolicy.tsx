import React, { useMemo, useState } from 'react';
import Navbar from '../components/layout/Navbar';
import { SmartQueueLogo } from '../components/common/SmartQueueLogo';
import { useAuth } from '../context/AuthContext';

type PolicyAudience = 'CLIENTS' | 'BUSINESSES' | 'STAFF' | 'ADMIN';

const PUBLIC_TABS = ['CLIENTS', 'BUSINESSES', 'STAFF'] as const;

const DOCUMENT_TITLE: Record<PolicyAudience, string> = {
  CLIENTS: 'מדיניות פרטיות, אבטחת מידע ותנאי שימוש ללקוחות קצה',
  BUSINESSES: 'מדיניות פרטיות, אבטחת מידע ותנאי שימוש לבעלי עסקים',
  STAFF: 'מדיניות פרטיות, אבטחת מידע ותנאי שימוש לאנשי צוות',
  ADMIN: 'מדיניות אבטחת מידע, תפעול ופרטיות למנהלי מערכת (Admin)',
};

const AUDIENCE_LABEL: Record<PolicyAudience, string> = {
  CLIENTS: 'לקוחות קצה',
  BUSINESSES: 'בעלי עסקים',
  STAFF: 'אנשי צוות',
  ADMIN: 'מנהל מערכת',
};

const TAB_LABEL: Record<Exclude<PolicyAudience, 'ADMIN'>, string> = {
  CLIENTS: 'מדיניות פרטיות ללקוחות קצה',
  BUSINESSES: 'מדיניות פרטיות ואבטחה לבעלי עסקים',
  STAFF: 'מדיניות פרטיות לאנשי צוות',
};

const TAB_ACTIVE_CLASS: Record<Exclude<PolicyAudience, 'ADMIN'>, string> = {
  CLIENTS: 'bg-blue-600 text-white shadow-sm',
  BUSINESSES: 'bg-indigo-600 text-white shadow-sm',
  STAFF: 'bg-emerald-600 text-white shadow-sm',
};

function roleToAudience(role: unknown): PolicyAudience | null {
  const normalized = String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (!normalized) return null;
  if (normalized === 'CLIENT' || normalized === 'CUSTOMER' || normalized === 'USER') return 'CLIENTS';
  if (normalized === 'BUSINESS_OWNER' || normalized === 'OWNER' || normalized === 'BUSINESS') return 'BUSINESSES';
  if (normalized === 'STAFF') return 'STAFF';
  if (normalized === 'SUPER_ADMIN' || normalized === 'ADMIN' || normalized === 'SUPERADMIN') return 'ADMIN';
  return null;
}

function readStoredAudience(): PolicyAudience | null {
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem('token');
    const raw = window.localStorage.getItem('user');
    if (!token || !raw) return null;
    const parsed = JSON.parse(raw) as { role?: string };
    return roleToAudience(parsed?.role);
  } catch {
    return null;
  }
}

const ClientsPolicy: React.FC = () => (
  <>
    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">1. איזה מידע נאסף מלקוחות קצה?</h2>
      <p>
        בעת הרשמה או קביעת תור אנו אוספים אך ורק את הפרטים ההכרחיים למתן השירות: שם מלא, מספר טלפון נייד (לצורך אימות ושליחת תזכורות תורים) וכתובת אימייל אופציונלית. סטטיסטיקת תנועת מבקרים פועלת בכל כניסה וצפייה באתר, כולל גולשים שלא נרשמו, ושומרת בדפדפן מזהה קבוע לצורך נתוני גלישה כלליים. לפי המזהה נספרים ביקורים וצפיות בתיעוד ביקורים מצטבר, נשמר מיקום משוער ברמת עיר ומדינה בלי כתובת IP, ואם המשתמש מתחבר מאותו דפדפן הרשומה מקושרת לחשבון לצורך תצוגת מנהל המערכת. המידע אינו נמכר לצדדים שלישיים.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">2. שימוש בחיפוש קולי ובשירותי מיקום (GPS)</h2>
      <p>
        החיפוש הקולי בדף הבית מתבצע ישירות בדפדפן שלך בזמן אמת — קבצי שמע אינם מוקלטים ואינם נשמרים בשרתים שלנו. איתור מיקום GPS מתבצע רק לאחר אישורך המפורש לצורך הצגת עסקים קרובים ואינו נשמר בתיעוד ביקורים מצטבר.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">3. למי נמסר המידע?</h2>
      <p>
        פרטי התור שלך (שם, טלפון, שירות ומועד) משותפים אך ורק עם בית העסק שאצלו קבעת תור. איננו מוכרים, משכירים או מעבירים מידע אישי לצדדים שלישיים למטרות פרסום.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">4. זכות עיון ומחיקת חשבון לצמיתות</h2>
      <p>
        כל לקוח רשאי לעדכן את פרטיו או למחוק את חשבונו לצמיתות מתוך תפריט ההגדרות באפליקציה לאחר אימות קוד חד-פעמי.
      </p>
    </section>
  </>
);

const BusinessesPolicy: React.FC = () => (
  <>
    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">1. הפרדת נתונים מוחלטת (Tenant Isolation)</h2>
      <p>
        כל עסק הרשום ב-SmartQueue פועל בסביבה מבודדת ומאובטחת. יומן התורים, רשימת הלקוחות, הנתונים הפיננסיים והחשבוניות של העסק נגישים אך ורק לבעל העסק המורשה.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">2. אבטחת חשבוניות ומסמכים פיננסיים</h2>
      <p>
        הפקת חשבוניות וקבלות דיגיטליות מתבצעת תחת אימות זהות מלא (JWT + בקרת בעלות בצד השרת), עם מספור רץ ייחודי לכל עסק והגנה מפני גישה חיצונית או בין-עסקית.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">3. סנכרון יומן חיצוני והצפנה</h2>
      <p>
        כל הסיסמאות מוצפנות בתקן תעשייתי (bcrypt), כל התקשורת מוצפנת בפרוטוקול HTTPS/TLS מאובטח, והחיבור ליומן Google מתבצע בהרשאת OAuth2 רשמית הניתנת לניתוק בכל עת.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">4. אחריות בעל העסק</h2>
      <p>
        בעל העסק מתחייב להזין פרטי עסק ושירותים מדויקים, לכבד תורים שאושרו במערכת ולשמור על סודיות פרטי הגישה לחשבונו.
      </p>
    </section>
  </>
);

const StaffPolicy: React.FC = () => (
  <>
    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">1. גישה מוגבלת לנתונים</h2>
      <p>
        איש הצוות רשאי לצפות אך ורק בתורים, בפרטי הלקוחות ובמשמרות המשויכים אליו. אין גישה לנתוני עסקים אחרים, למידע פיננסי של העסק או לחשבונות שאינם משויכים אליו.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">2. שמירה על סודיות ואבטחת מידע</h2>
      <p>
        איש הצוות מתחייב לשמור על פרטיות הלקוחות, ולא להעביר שמות, מספרי טלפון, פרטי תורים או כל מידע אישי אחר לצד שלישי שאינו נדרש למתן השירות.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">3. סנכרון יומן אישי</h2>
      <p>
        חיבור יומן Google מתבצע בהרשאת OAuth2 רשמית, אל היומן האישי של איש הצוות בלבד, לצורך שיקוף התורים המשויכים אליו. ההרשאה ניתנת לניתוק בכל עת מחשבון Google, ואינה משמשת לפרסום או להעברת נתוני היומן לצד שלישי.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">4. אחריות שימוש בחשבון</h2>
      <p>
        איש הצוות אחראי לשמירה על סיסמתו האישית, לאי-העברתה לאחרים, ולעדכון סטטוס התורים המשויכים אליו באופן מדויק.
      </p>
    </section>
  </>
);

const AdminPolicy: React.FC = () => (
  <>
    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">1. עקרון ההרשאה המינימלית</h2>
      <p>
        מנהל המערכת ניגש לנתוני המערכת לצורכי תמיכה טכנית, תחזוקה ובקרת תקינות בלבד. אין לעשות במידע שימוש אישי, מסחרי או שאינו נדרש לתפעול הפלטפורמה.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">2. הפרדת נתונים ואבטחת תשתית</h2>
      <p>
        יש לשמור על בידוד מלא בין עסקים (Tenant Isolation). התקשורת מוצפנת, והגישה למערכות מתבצעת תחת בקרת הרשאות, כך שנתונים של עסק אחד אינם נחשפים בפני עסק אחר.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">3. תיעוד פעולות ובקרה</h2>
      <p>
        מנהל המערכת אחראי לשמירה על שלמות המידע, למניעת שינויים לא מורשים ולטיפול בתקלות, ולתיעוד פעולות התפעול הנדרשות לבקרה ולשחזור תקין של השירות.
      </p>
    </section>

    <section className="space-y-2">
      <h2 className="text-base font-black text-slate-900">4. סודיות ואחריות ניהולית</h2>
      <p>
        חלה חובת סודיות מוחלטת על כל מידע עסקי ואישי של משתמשי הפלטפורמה. אין להעתיק, להעביר או לחשוף מידע זה מחוץ לצורך התפעולי המוגדר.
      </p>
    </section>
  </>
);

const POLICY_BODY: Record<PolicyAudience, React.FC> = {
  CLIENTS: ClientsPolicy,
  BUSINESSES: BusinessesPolicy,
  STAFF: StaffPolicy,
  ADMIN: AdminPolicy,
};

const PrivacyPolicy: React.FC = () => {
  const { user, loading } = useAuth();
  const [publicSection, setPublicSection] = useState<Exclude<PolicyAudience, 'ADMIN'>>('CLIENTS');

  const lockedAudience = useMemo<PolicyAudience | null>(() => {
    if (loading) return readStoredAudience();
    if (!user) return null;
    return roleToAudience(user.role) ?? 'CLIENTS';
  }, [loading, user]);

  const showPublicTabs = lockedAudience === null;
  const activeSection: PolicyAudience = lockedAudience ?? publicSection;
  const PolicyBody = POLICY_BODY[activeSection];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-6">
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-xs text-right space-y-4">
          <SmartQueueLogo size="md" />
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 pt-2">
            {DOCUMENT_TITLE[activeSection]}
          </h1>
          <p className="inline-flex text-sm font-bold text-blue-800 bg-blue-50 border border-blue-100 rounded-xl px-4 py-2.5">
            מסמך זה מותאם עבור: {AUDIENCE_LABEL[activeSection]}
          </p>
          <p className="text-xs text-slate-500">
            עודכן לאחרונה: דצמבר 2026 • SmartQueue (תור חכם) מחויבת להגנה מלאה על פרטיות המשתמשים והעסקים בפלטפורמה.
          </p>

          {showPublicTabs && (
            <p className="text-xs text-slate-500 leading-relaxed">
              דף זה פומבי ונגיש ללא התחברות. ניתן לעיין במדיניות ללקוחות קצה, לבעלי עסקים ולאנשי צוות.
              חיבור ליומן Google מתבצע בהרשאת OAuth2 רשמית אל היומן האישי של המשתמש, לצורך שיקוף תורים בלבד, וניתן לניתוק בכל עת מחשבון Google.
              איננו מוכרים מידע אישי לצדדים שלישיים.
            </p>
          )}

          {showPublicTabs && (
            <div className="flex flex-wrap gap-2 pt-2" role="tablist" aria-label="בחירת מסמך מדיניות">
              {PUBLIC_TABS.map((section) => (
                <button
                  key={section}
                  type="button"
                  role="tab"
                  aria-selected={activeSection === section}
                  onClick={() => setPublicSection(section)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    activeSection === section
                      ? TAB_ACTIVE_CLASS[section]
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {TAB_LABEL[section]}
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          className="bg-white p-8 rounded-3xl border border-slate-100 shadow-xs space-y-6 text-right leading-relaxed text-sm text-slate-700"
          role={showPublicTabs ? 'tabpanel' : undefined}
        >
          <PolicyBody />
        </div>
      </main>
    </div>
  );
};

export default PrivacyPolicy;
