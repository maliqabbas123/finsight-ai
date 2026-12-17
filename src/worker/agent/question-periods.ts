import type { Period } from "../../shared/analytics";
import { AnalyticsInputError, parsePeriodText, resolvePeriod } from "../analytics/periods";

const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthWord = months.map((name) => name.length === 3 ? name : name.slice(0, 3) + "(?:" + name.slice(3) + ")?").join("|");
const day = "[0-9]{1,2}(?:st|nd|rd|th)?";
const year = "[12][0-9]{3}";
const month = "(?:" + monthWord + ")";
const shortMonth = "(?:" + day + "\\s+)?" + month;
const sharedYear = new RegExp("\\b(" + shortMonth + "|q[1-4])(\\s+(?:through|thru|until|to|and)\\s+)(" +
  shortMonth + "|q[1-4])\\s+(" + year + ")\\b", "gi");
const token = new RegExp([
  year + "-[0-9]{2}-[0-9]{2}", year + "-(?:q[1-4]|[0-9]{2})",
  "q[1-4](?:\\s+of)?\\s+" + year, year + "\\s+q[1-4]",
  day + "\\s+" + month + "\\s+" + year, month + "\\s+" + day + ",?\\s+" + year,
  month + "\\s+" + year, "last[- ][0-9]{1,2}[- ]months", "year[- ]to[- ]date|ytd|today",
  "(?:this|last)[- ](?:month|quarter|year)", year,
].map((pattern) => "\\b(?:" + pattern + ")\\b").join("|"), "gi");

type Mention = { period: Period; start: number; end: number };

function calendarText(raw: string) {
  const value = raw.toLowerCase();
  const quarter = /q([1-4])/.exec(value);
  if (quarter) return value.match(/[12][0-9]{3}/)![0] + "-Q" + quarter[1];
  const words = value.split(/[\s,]+/);
  const monthIndex = months.findIndex((name) => words.some((word) => word === name || word === name.slice(0, 3)));
  if (monthIndex >= 0) {
    const year = words.find((word) => /^\d{4}$/.test(word));
    const date = words.find((word) => /^\d{1,2}(?:st|nd|rd|th)?$/.test(word));
    const monthText = String(monthIndex + 1).padStart(2, "0");
    if (date) {
      const iso = year + "-" + monthText + "-" + String(parseInt(date, 10)).padStart(2, "0");
      return iso + ".." + iso;
    }
    return year + "-" + monthText;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value + ".." + value;
  return value === "ytd" ? "year-to-date" : value.replaceAll(" ", "-");
}

export function mentionedPeriods(text: string, reportingDate: string): { mentions: Mention[]; invalid: boolean } {
  try {
    text = text.replace(sharedYear, (full, first: string, connector: string, second: string, shared: string, index: number) =>
      /^and$/i.test(connector.trim()) && !/\bbetween\s*$/i.test(text.slice(0, index)) ? full
        : first + " " + shared + connector + second + " " + shared);
    const items = [...text.matchAll(token)].filter(({ 0: value, index }) => !/^\d{4}$/.test(value) ||
      (!/[£€$]\s*$/.test(text.slice(0, index)) && !/^\s*(?:GBP|pence|pounds)\b/i.test(text.slice(index + value.length))))
      .map((match) => ({
      period: resolvePeriod(parsePeriodText(calendarText(match[0])), reportingDate), start: match.index, end: match.index + match[0].length,
    }));
    const mentions: Mention[] = [];
    for (let i = 0; i < items.length; i++) {
      const first = items[i];
      const second = items[i + 1];
      const connector = second && text.slice(first.end, second.start).trim();
      const between = /\bbetween\s*$/i.test(text.slice(0, first.start));
      if (second && (/^(?:through|thru|to|until|–|—|-|\.\.)$/i.test(connector) || (between && /^and$/i.test(connector)))) {
        mentions.push({ start: first.start, end: second.end,
          period: resolvePeriod({ kind: "range", start: first.period.start, end: second.period.end }, reportingDate) });
        i++;
      } else mentions.push(first);
    }
    return { mentions, invalid: false };
  } catch (error) {
    if (!(error instanceof AnalyticsInputError)) throw error;
    return { mentions: [], invalid: true };
  }
}

export function sameDates(actual: Period | undefined, expected: Period) {
  return actual?.start === expected.start && actual.end === expected.end;
}
