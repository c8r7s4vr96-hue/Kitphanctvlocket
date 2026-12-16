'use strict';

const CREDIT_RATE_VND = 1000; // 1 coin = 1.000đ (3 tháng = 30 coin, 1 năm = 40 coin, Vĩnh viễn = 50 coin)
const MIN_DEPOSIT_VND = 50000; // Nạp tối thiểu 50.000đ, dưới 50.000đ không cộng tiền

const CTV_MONTHLY_MILESTONE = {
  targetOrders: 15,
  discountPercent: 15,
};

const DEPOSIT_COMBOS = [
  {
    id: 'combo_50k',
    name: 'Gói Nạp 50K',
    badge: 'Tối Thiểu',
    priceVnd: 50000,
    originalPriceVnd: null,
    credits: 50,
    perCreditVnd: 1000,
    desc: '50 coin · Mức nạp tối thiểu, đủ kích hoạt gói Vĩnh Viễn',
    highlight: true,
  },
  {
    id: 'combo_100k',
    name: 'Gói Nạp 100K',
    badge: 'Phổ Biến',
    priceVnd: 100000,
    originalPriceVnd: null,
    credits: 100,
    perCreditVnd: 1000,
    desc: '100 coin · Kích hoạt nhanh nhiều đơn 3 Tháng / 1 Năm / Vĩnh Viễn',
    highlight: false,
  },
  {
    id: 'combo_200k',
    name: 'Combo CTV 200K',
    badge: 'Bán Chạy',
    priceVnd: 200000,
    originalPriceVnd: null,
    credits: 200,
    perCreditVnd: 1000,
    desc: '200 coin · Phù hợp CTV chạy đơn đều hằng ngày',
    highlight: true,
  },
  {
    id: 'combo_500k',
    name: 'Combo Đại Lý 500K',
    badge: 'Đại Lý',
    priceVnd: 500000,
    originalPriceVnd: null,
    credits: 500,
    perCreditVnd: 1000,
    desc: '500 coin · Đủ chạy mốc 15 đơn/tháng nhận giảm giá 15%',
    highlight: false,
  },
  {
    id: 'combo_1m',
    name: 'Combo Đại Lý VIP 1TR',
    badge: 'Mốc -15%',
    priceVnd: 1000000,
    originalPriceVnd: null,
    credits: 1000,
    perCreditVnd: 1000,
    desc: '1.000 coin · Nạp 1 lần chạy xuyên tháng, đạt 15 đơn tự giảm 15%',
    highlight: false,
  },
];

function calculateCreditsFromVnd(amountVnd) {
  const amount = Math.round(Number(amountVnd) || 0);
  if (!Number.isSafeInteger(amount) || amount < MIN_DEPOSIT_VND) {
    return { amount: 0, credits: 0, creditedAmount: 0 };
  }
  const credits = Math.max(1, Math.floor(amount / CREDIT_RATE_VND));
  return {
    amount,
    credits,
    creditedAmount: amount,
  };
}

function applyMilestoneDiscount(baseCredits, currentMonthOrders) {
  const base = Math.max(1, Math.round(Number(baseCredits) || 0));
  const done = Math.max(0, Math.floor(Number(currentMonthOrders) || 0));
  const unlocked = done >= CTV_MONTHLY_MILESTONE.targetOrders;
  if (!unlocked) {
    return {
      baseCredits: base,
      finalCredits: base,
      discountPercent: 0,
      unlocked: false,
    };
  }
  const discounted = Math.max(1, Math.round(base * (100 - CTV_MONTHLY_MILESTONE.discountPercent) / 100));
  return {
    baseCredits: base,
    finalCredits: discounted,
    discountPercent: CTV_MONTHLY_MILESTONE.discountPercent,
    unlocked: true,
  };
}

module.exports = {
  CREDIT_RATE_VND,
  MIN_DEPOSIT_VND,
  CTV_MONTHLY_MILESTONE,
  DEPOSIT_COMBOS,
  calculateCreditsFromVnd,
  applyMilestoneDiscount,
};
