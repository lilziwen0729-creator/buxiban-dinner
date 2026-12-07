const pad = (value: number) => String(value).padStart(2, "0");
const dateKey = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
const asDate = (value: string) => new Date(`${value}T00:00:00Z`);

export const validQuickTaskDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = asDate(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const validQuickTaskTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const addDays = (value: string, days: number) => {
  const date = asDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const weekdays = "日一二三四五六";
const numbers = "零一二三四五六七八九";
const numberWord = (value: string): number => {
  if (/^\d+$/.test(value)) return Number(value);
  value = value.replace("兩", "二").replace("〇", "零");
  if (value.includes("十")) {
    const [tens, ones] = value.split("十");
    return (tens ? numbers.indexOf(tens) : 1) * 10 + (ones ? numbers.indexOf(ones) : 0);
  }
  return numbers.indexOf(value);
};

// Normalize only the characters used by a date or time; retain the original task wording.
const normalized = (text: string) => text.replace(/[０-９：．／－]/g, (character) => character.normalize("NFKC"));
const trimSeparator = (value: string) => value.replace(/^[\s,，、:：.．。;；–—-]+/u, "");
const trimTrailingSeparator = (value: string) => value.replace(/[\s,，、:：;；]+$/u, "");
const hourWord = "(?:\\d{1,2}(?!\\d)|[零〇一二兩三四五六七八九]?十[一二三四五六七八九]?|[零〇一二兩三四五六七八九])";
const spokenTime = new RegExp(`^(${hourWord})\\s*(?:點鐘?|時)(?:\\s*(半)|\\s*(${hourWord})\\s*分)?`);
const partHour = new RegExp(`^(${hourWord})(?=$|[\\s:.。．,，、;；-])`);
const dayParts = "凌晨|早上|上午|中午|下午|傍晚|晚上";
const dayPartPrefix = new RegExp(`^(${dayParts})\\s*`);
const timeStarts = new RegExp(`${dayParts}|[\\s,，、;；]+(?=${hourWord})`, "g");

function readDate(text: string, today: string): { date: string; length: number } | null {
  const relative = /^(今天|今日|明天|明日|後天)(?!的)/.exec(text);
  if (relative) {
    const offset = relative[0] === "後天" ? 2 : relative[0].startsWith("明") ? 1 : 0;
    return { date: addDays(today, offset), length: relative[0].length };
  }

  const weekday = /^(本|這|下)?(?:星期|週|周|禮拜)([日天一二三四五六])/.exec(text);
  if (weekday) {
    const current = (asDate(today).getUTCDay() + 6) % 7;
    const target = (weekdays.indexOf(weekday[2].replace("天", "日")) + 6) % 7;
    const offset = target - current;
    return { date: addDays(today, weekday[1] === "下" ? offset + 7 : weekday[1] ? offset : (offset + 7) % 7), length: weekday[0].length };
  }

  const exact = /^(?:(\d{4})[-/年])?(\d{1,2})(?:[-/](\d{1,2})(?!\d)|月(\d{1,2})(?!\d)[日號]?)/.exec(text);
  if (!exact) return null;
  const [, explicitYear, month, slashDay, namedDay] = exact;
  const year = Number(explicitYear || today.slice(0, 4));
  let date = dateKey(year, Number(month), Number(slashDay || namedDay));
  if (!explicitYear && validQuickTaskDate(date) && date < today) {
    date = dateKey(year + 1, Number(month), Number(slashDay || namedDay));
  }
  return { date: validQuickTaskDate(date) ? date : "", length: exact[0].length };
}

function readTime(text: string): { time: string; length: number } | null {
  const dayPart = dayPartPrefix.exec(text);
  const clockText = text.slice(dayPart?.[0].length || 0);
  const clock = (dayPart ? /^(\d{1,2})\s*[:.]\s*(\d{1,2})(?!\d)/ : /^(\d{1,2})\s*:\s*(\d{1,2})(?!\d)/).exec(clockText);
  const spoken = !clock && spokenTime.exec(clockText);
  const match = clock || spoken || (dayPart && partHour.exec(clockText));
  if (!match) return null;

  let hour = numberWord(match[1]);
  const minute = match[2] === "半" ? 30 : (match[2] || match[3]) ? numberWord(match[2] || match[3]) : 0;
  if (dayPart && hour >= 1 && hour <= 12) {
    const isPM = /下午|傍晚|晚上/.test(dayPart[1]) || (dayPart[1] === "中午" && (hour <= 2 || hour === 12));
    hour = hour % 12 + (isPM ? 12 : 0);
  } else if (dayPart && !/下午|傍晚|晚上/.test(dayPart[1]) && hour > 12) {
    hour = -1;
  }

  const time = `${pad(hour)}:${pad(minute)}`;
  return { time: validQuickTaskTime(time) ? time : "", length: (dayPart?.[0].length || 0) + match[0].length };
}

export function parseQuickAdminTask(input: string, today: string, currentTime: string) {
  let title = input.trim();
  let date = today;
  let time = currentTime;
  let hasDate = false;
  let hasTime = false;
  const reminder = /^(?:記得|提醒我|幫我)\s*/.exec(title);
  // Allow date and time in either order at the start of the entry.
  let start = reminder ? title.slice(reminder[0].length) : title;
  for (let part = 0; part < 2; part += 1) {
    const text = normalized(start);
    const dateMatch = hasDate ? null : readDate(text, today);
    const timeMatch = dateMatch || hasTime ? null : readTime(text);
    const match = dateMatch ?? timeMatch;
    if (!match) break;
    if ("date" in match) { date = match.date; hasDate = true; }
    else { time = match.time; hasTime = true; }
    start = trimSeparator(start.slice(match.length));
    title = start;
  }

  if (!hasTime) {
    const text = normalized(title);
    for (const candidate of text.matchAll(timeStarts)) {
      const offset = candidate.index + (trimSeparator(candidate[0]) ? 0 : candidate[0].length);
      const tail = text.slice(offset);
      const match = readTime(tail);
      if (!offset || !match || trimSeparator(tail.slice(match.length))) continue;
      const subject = trimTrailingSeparator(title.slice(0, offset));
      if (!subject) continue;
      title = subject;
      time = match.time;
      break;
    }
  }
  return { title: title.trim(), date, time };
}
