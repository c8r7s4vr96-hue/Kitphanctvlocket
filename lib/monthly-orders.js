'use strict';

const VN_TIMEZONE = 'Asia/Ho_Chi_Minh';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const MONTH_KEY_RE = /^\d{4}-\d{2}$/;
const STRICT_MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const vnMonthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: VN_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
});

function toMonthKeyVN(ts = Date.now()) {
  const ms = Number(ts);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  try {
    const parts = vnMonthFormatter.formatToParts(new Date(ms));
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    if (year && month && /^\d{4}$/.test(year) && /^\d{2}$/.test(month)) {
      return `${year}-${month}`;
    }
  } catch {
    // Fallback to UTC+7 arithmetic (Vietnam has no DST)
  }
  const vnDate = new Date(ms + VN_OFFSET_MS);
  const year = String(vnDate.getUTCFullYear()).padStart(4, '0');
  const month = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function toMonthLabel(monthKey) {
  const s = String(monthKey || '').trim();
  if (!MONTH_KEY_RE.test(s)) return s;
  const [year, month] = s.split('-');
  return `${month}/${year}`;
}

function isValidMonthKey(val) {
  return typeof val === 'string' && STRICT_MONTH_KEY_RE.test(val.trim());
}

function isActivatedOrder(o) {
  return Boolean(o && typeof o === 'object' && (!o.status || o.status === 'delivered'));
}

function orderMonthKey(o) {
  if (!o || typeof o !== 'object') return null;
  if (typeof o.monthKey === 'string') {
    const trimmed = o.monthKey.trim();
    if (MONTH_KEY_RE.test(trimmed)) return trimmed;
  }
  const created = Number(o.createdAt);
  if (Number.isFinite(created) && created > 0) {
    return toMonthKeyVN(created);
  }
  return null;
}

function orderAmountVnd(o) {
  if (!o || typeof o !== 'object') return 0;
  const raw = o.price ?? o.amountVnd ?? o.total ?? 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function buildOrderStats(ordersList, nowMs = Date.now()) {
  const effectiveNow = Number.isFinite(Number(nowMs)) && Number(nowMs) > 0 ? Number(nowMs) : Date.now();
  const currentMonth = toMonthKeyVN(effectiveNow);
  const currentMonthLabel = toMonthLabel(currentMonth);

  const monthMap = new Map();
  monthMap.set(currentMonth, {
    month: currentMonth,
    label: currentMonthLabel,
    count: 0,
    amountVnd: 0,
  });

  let totalCount = 0;
  let totalAmountVnd = 0;

  const items = Array.isArray(ordersList)
    ? ordersList
    : ordersList && typeof ordersList === 'object'
      ? Object.values(ordersList)
      : [];

  for (const o of items) {
    if (!isActivatedOrder(o)) continue;
    const price = orderAmountVnd(o);
    totalCount += 1;
    totalAmountVnd += price;

    const mk = orderMonthKey(o);
    if (!mk) continue;

    let bucket = monthMap.get(mk);
    if (!bucket) {
      bucket = {
        month: mk,
        label: toMonthLabel(mk),
        count: 0,
        amountVnd: 0,
      };
      monthMap.set(mk, bucket);
    }
    bucket.count += 1;
    bucket.amountVnd += price;
  }

  const monthly = Array.from(monthMap.values()).sort((a, b) => b.month.localeCompare(a.month));
  const currentBucket = monthMap.get(currentMonth) || { count: 0, amountVnd: 0 };

  return {
    currentMonth,
    currentMonthLabel,
    currentMonthCount: currentBucket.count,
    currentMonthAmountVnd: currentBucket.amountVnd,
    totalCount,
    totalAmountVnd,
    monthly,
  };
}

module.exports = {
  VN_TIMEZONE,
  toMonthKeyVN,
  toMonthLabel,
  isValidMonthKey,
  isActivatedOrder,
  orderMonthKey,
  orderAmountVnd,
  buildOrderStats,
};
