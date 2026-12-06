const digitsOnly = (value: string) => String(value || '').replace(/\D/g, '');

const luhnValid = (digits: string) => {
  if (!/^\d{16}$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
};

export const cardNumberError = (value: string): string | null => {
  const digits = digitsOnly(value);
  if (!/^\d{16}$/.test(digits)) return 'יש להזין מספר כרטיס בן 16 ספרות.';
  if (/^(\d)\1{15}$/.test(digits) || digits === '1234567812345678' || digits === '1234567890123456') {
    return 'מספר הכרטיס אינו תקין.';
  }
  if (!luhnValid(digits)) return 'מספר הכרטיס לא עבר בדיקת תקינות.';
  return null;
};

export const expiryError = (value: string, now = new Date()): string | null => {
  const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(String(value || '').trim());
  if (!match) return 'יש להזין תוקף בפורמט MM/YY.';
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  const current = now.getFullYear() * 12 + now.getMonth();
  const card = year * 12 + (month - 1);
  if (card < current) return 'תוקף הכרטיס פג.';
  return null;
};

export const cvvError = (value: string): string | null => {
  const digits = digitsOnly(value);
  if (!/^\d{3,4}$/.test(digits)) return 'יש להזין CVV בן 3 או 4 ספרות.';
  if (/^0+$/.test(digits)) return 'קוד CVV אינו תקין.';
  return null;
};

export const israeliIdError = (value: string): string | null => {
  const digits = digitsOnly(value);
  if (digits.length !== 9) return 'יש להזין ת.ז או ח.פ בן 9 ספרות.';
  if (/^0{9}$/.test(digits)) return 'ת.ז או ח.פ אינם תקינים.';
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    let inc = Number(digits[i]) * ((i % 2) + 1);
    if (inc > 9) inc -= 9;
    sum += inc;
  }
  if (sum % 10 !== 0) return 'ספרת הביקורת של ת.ז או ח.פ אינה תקינה.';
  return null;
};

export const mobilePhoneError = (value: string): string | null => {
  const digits = digitsOnly(value);
  const local = digits.startsWith('972') ? `0${digits.slice(3)}` : digits;
  if (!/^05\d{8}$/.test(local)) return 'יש להזין מספר נייד ישראלי תקין (05XXXXXXXX).';
  return null;
};

export const emailError = (value: string, required = false): string | null => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return required ? 'יש להזין כתובת אימייל.' : null;
  if (trimmed.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
    return 'כתובת האימייל אינה תקינה.';
  }
  return null;
};

export const bankBranchError = (value: string, required = true): string | null => {
  const digits = digitsOnly(value);
  if (!digits) return required ? 'יש להזין מספר סניף.' : null;
  if (!/^\d{2,3}$/.test(digits) || /^0+$/.test(digits)) return 'יש להזין מספר סניף בן 2 או 3 ספרות.';
  return null;
};

export const bankAccountError = (value: string, required = true): string | null => {
  const digits = digitsOnly(value);
  if (!digits) return required ? 'יש להזין מספר חשבון.' : null;
  if (!/^\d{4,10}$/.test(digits) || /^0+$/.test(digits)) return 'יש להזין מספר חשבון בן 4 עד 10 ספרות.';
  return null;
};

export const checkNumberError = (value: string): string | null => {
  const digits = digitsOnly(value);
  if (!/^\d{2,10}$/.test(digits) || /^0+$/.test(digits)) return 'יש להזין מספר צ׳ק בן 2 עד 10 ספרות.';
  return null;
};
