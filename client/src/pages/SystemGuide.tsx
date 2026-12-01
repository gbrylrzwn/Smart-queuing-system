import React from 'react';
import { useNavigate } from 'react-router-dom';
import Navbar from '../components/layout/Navbar';
import { SmartQueueLogo } from '../components/common/SmartQueueLogo';
import { useAuth } from '../context/AuthContext';

const SystemGuide: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN';
  const isStaff = user?.role === 'STAFF';
  const isOwner = user?.role === 'BUSINESS_OWNER';

  const adminSteps = [
    {
      title: '1. ניהול עסקים, מנויים ותקופות ניסיון',
      desc: 'עקבו אחר כל העסקים הרשומים בפלטפורמה, בדקו כמה ימים נותרו לתקופת הניסיון או למנוי הפעיל, והאריכו או השעו גישה בלחיצה אחת.',
    },
    {
      title: '2. שליטה במכסות SMS, תמחור ומדיניות הצטרפות',
      desc: 'קבעו את תעריף המנוי החודשי, הגדירו את מכסת הודעות ה-SMS החודשית לכל עסק ובחרו אם עסקים חדשים מקבלים ניסיון חינמי או נחסמים עד אישור.',
    },
    {
      title: '3. בקרת תקינות פלטפורמה ומצב תחזוקה יזום',
      desc: 'הפעילו או כבו מצב תחזוקה מערכתי בעת שדרוגים, נטרו את תקינות השרת ומסד הנתונים, ונהלו הודעות מערכת רוחביות.',
    },
    {
      title: '4. עוזר AI ניהולי מאובטח ושמירה על פרטיות',
      desc: 'היעזרו בעוזר ה-AI של מנהל המערכת לקבלת סיכומים מצרפיים ותמיכה בתפעול הפלטפורמה — תחת הפרדת נתונים מלאה והגנה על פרטיות העסקים והלקוחות.',
    },
  ];

  const clientSteps = [
    {
      title: '1. מציאת עסק',
      desc: 'אפשר לחפש לפי שם העסק, סוג השירות או הכתובת, גם בהקלדה וגם בדיבור. אם אישרתם מיקום, עסקים קרובים מוצגים לפי מרחק. כשיש עסק אחד במערכת הוא מוצג מיד.',
    },
    {
      title: '2. בחירת תור',
      desc: 'בוחרים איש צוות, שירות, תאריך ושעה פנויה. אם העובד לא עובד באותו יום מופיעה על כך הודעה. השעה נבדקת שוב מול שעות הפעילות לפני האישור.',
    },
    {
      title: '3. התורים שלי',
      desc: 'תורים שעוד לא התקיימו נמצאים ב"התורים שלי". אפשר לבטל תור פעיל, ולמחוק את היסטוריית התורים שעברו בלחיצה אחת.',
    },
    {
      title: '4. תזכורת לפני התור',
      desc: 'לפני המועד מתקבלת תזכורת בהתראות. צליל ההתראה נשמע פעם אחת. תזכורת לתור שכבר עבר יורדת מהרשימה.',
    },
  ];

  const staffSteps = [
    {
      title: '1. היומן האישי',
      desc: 'במסך היומן מופיעים רק התורים ששובצו אליך. בוחרים יום בלוח ורואים את השעה, את שם הלקוח ואת סוג הטיפול של אותו יום.',
    },
    {
      title: '2. פרטי הלקוח לתור',
      desc: 'לחיצה על תור פותחת את פרטי הלקוח של התור הזה: שם, טלפון ומשך הטיפול. התור מסומן כהושלם אוטומטית כשזמן התור עובר, אלא אם בעל העסק או הלקוח ביטלו אותו.',
    },
    {
      title: '3. המשמרות וההפסקות שלך',
      desc: 'בתחתית היומן מעדכנים ימי עבודה, שעות משמרת והפסקות. השעות נשארות בתוך שעות הפתיחה של העסק, ושמירה מעדכנת מיד את השעות שהלקוחות יכולים לקבוע.',
    },
  ];

  const ownerSteps = [
    {
      title: '1. היומן',
      desc: 'בלוח הבקרה רואים את התורים לפי יום, שבוע או חודש, בלוח לועזי או עברי. תור שהשעה שלו עברה מסומן כשהסתיים, בלי צורך בסימון ידני.',
    },
    {
      title: '2. תור שנקבע מהעסק',
      desc: 'תור שמזינים ידנית ללקוח נכנס ליומן, להתראות ולתזכורת האוטומטית כמו תור שהלקוח קבע בעצמו.',
    },
    {
      title: '3. תזכורת לפני התור',
      desc: 'התזכורת נשלחת לבד. בהגדרות היומן בוחרים אם זה שעה, שעתיים, 3 שעות או 24 שעות לפני המועד.',
    },
    {
      title: '4. לא הגיע, ובוצע ושולם',
      desc: 'שני הכפתורים נעולים עד שעת התור. מרגע שהשעה הגיעה אפשר לסמן אי-הגעה או שהטיפול בוצע ושולם.',
    },
    {
      title: '5. רשימת המתנה',
      desc: 'כשיום מלא, לקוח יכול להיכנס לרשימה ומופיע אצלך ביומן. אם מתפנה מקום, הלקוח הבא משובץ ומקבל הודעה. אם היום עובר בלי מקום פנוי, הרשימה מתנקה והלקוח מקבל הודעה.',
    },
    {
      title: '6. שליחת פרטי התור ללקוח',
      desc: 'מכרטיס התור שולחים את הפרטים במסרון, בוואטסאפ, או בדואר אלקטרוני אם יש ללקוח כתובת במערכת.',
    },
    {
      title: '7. צוות, שעות וסגירות',
      desc: 'מוסיפים אנשי צוות ומשמרות, קובעים שעות פעילות, ומסמנים ימי סגירה ביומן. איש צוות שנכנס לחשבון שלו רואה רק את התורים ששובצו אליו.',
    },
  ];

  const stepsToShow = isAdmin ? adminSteps : isStaff ? staffSteps : isOwner ? ownerSteps : clientSteps;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-xs text-center space-y-4">
          <div className="flex justify-center">
            <SmartQueueLogo size="lg" showTagline />
          </div>
          <h1 className="text-2xl sm:text-4xl font-black text-slate-900 pt-2">
            {isAdmin ? 'מדריך ניהול ותפעול הפלטפורמה — מנהל מערכת' : isStaff ? 'היומן של איש הצוות' : isOwner ? 'היכרות עם ניהול העסק' : 'איך קובעים תור'}
          </h1>
          <p className="max-w-2xl mx-auto text-xs sm:text-sm text-slate-500 leading-relaxed">
            {isAdmin
              ? 'סקירה של כלי השליטה, ניהול המנויים, מכסות ההודעות ואבטחת המידע במרכז השליטה.'
              : isStaff
                ? 'הסבר קצר על מה שיש במסך שלך: התורים ששובצו אליך, פרטי הלקוח של כל תור, והמשמרות וההפסקות שאתה מעדכן.'
                : isOwner
                  ? 'הסבר קצר על מה שיש בלוח הבקרה: יומן, תזכורות, רשימת המתנה וסימון תורים.'
                  : 'הסבר קצר על מה שאפשר לעשות כלקוח: למצוא עסק, לקבוע תור, לראות אותו ולבטל אם צריך.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {stepsToShow.map((step) => (
            <div
              key={step.title}
              className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs text-right space-y-2 hover:border-blue-200 transition-colors"
            >
              <h3 className="text-base font-black text-slate-900">{step.title}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>

        <div className="bg-slate-900 p-8 rounded-3xl text-white flex flex-col sm:flex-row items-center justify-between gap-4 shadow-lg">
          <div className="text-right">
            <h2 className="text-lg font-black">
              {isAdmin ? 'חזרה למרכז השליטה הראשי' : isStaff ? 'חזרה ליומן שלך' : isOwner ? 'חזרה ללוח הבקרה' : 'אפשר להתחיל'}
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              {isAdmin
                ? 'ניהול העסקים, המנויים ומכסות ה-SMS נשאר בלוח הבקרה.'
                : isStaff
                  ? 'התורים, פרטי הלקוחות והמשמרות נמצאים ביומן האישי.'
                  : isOwner
                    ? 'היומן, הצוות וההגדרות נמצאים בלוח הבקרה.'
                    : 'חיפוש העסקים נמצא בדף הבית.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate(isAdmin ? '/admin' : isStaff ? '/staff-dashboard' : isOwner ? '/dashboard' : '/')}
            className="px-6 py-3 bg-white text-slate-900 hover:bg-slate-100 text-xs font-black rounded-xl shadow-md transition-all cursor-pointer shrink-0"
          >
            {isAdmin ? 'מעבר ללוח בקרת מנהל' : isStaff ? 'מעבר ליומן שלי' : isOwner ? 'מעבר ללוח הבקרה' : 'מעבר לחיפוש עסקים'}
          </button>
        </div>
      </main>
    </div>
  );
};

export default SystemGuide;
