function todayDatePartsInTz(now: Date, timezone?: string) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return {
      year: Number(values.year),
      month: Number(values.month),
      day: Number(values.day),
    };
  } catch {
    return {
      year: now.getFullYear(),
      month: now.getMonth() + 1,
      day: now.getDate(),
    };
  }
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export type ChildAgeBreakdown = {
  totalDays: number;
  years: number;
  months: number;
  days: number;
};

export function computeChildAge(
  dateOfBirth: string,
  timezone?: string,
  now: Date = new Date(),
): ChildAgeBreakdown | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth.trim());
  if (!match) return null;
  const birthYear = Number(match[1]);
  const birthMonth = Number(match[2]);
  const birthDay = Number(match[3]);

  const today = todayDatePartsInTz(now, timezone);
  const birthUtc = Date.UTC(birthYear, birthMonth - 1, birthDay);
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
  const totalDays = Math.max(0, Math.floor((todayUtc - birthUtc) / 86_400_000));

  let years = today.year - birthYear;
  let months = today.month - birthMonth;
  let days = today.day - birthDay;

  if (days < 0) {
    months -= 1;
    const prevMonth = today.month - 1 === 0 ? 12 : today.month - 1;
    const prevYear = today.month - 1 === 0 ? today.year - 1 : today.year;
    days += daysInMonth(prevYear, prevMonth);
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) {
    return { totalDays: 0, years: 0, months: 0, days: 0 };
  }
  return { totalDays, years, months, days };
}

export function formatChildLiveAge(
  dateOfBirth: string,
  language: string = "id",
  timezone?: string,
  now: Date = new Date(),
  compact = false,
): string {
  const age = computeChildAge(dateOfBirth, timezone, now);
  if (!age) return "";
  const isEn = language.startsWith("en");

  if (age.totalDays < 30) {
    if (isEn) {
      return age.totalDays === 1 ? "1 day" : `${age.totalDays} days`;
    }
    return `${age.totalDays} hari`;
  }

  if (age.years === 0) {
    if (age.days === 0) {
      return isEn
        ? age.months === 1
          ? "1 mo"
          : `${age.months} mos`
        : `${age.months} bulan`;
    }
    if (compact) {
      return isEn
        ? `${age.months}m ${age.days}d`
        : `${age.months} bln ${age.days} hr`;
    }
    return isEn
      ? `${age.months} mo ${age.days}d`
      : `${age.months} bln ${age.days} hr`;
  }

  if (age.months === 0) {
    return isEn
      ? age.years === 1
        ? "1 yr"
        : `${age.years} yrs`
      : `${age.years} tahun`;
  }
  return isEn
    ? `${age.years}y ${age.months}m`
    : `${age.years} thn ${age.months} bln`;
}
