'use strict';

const CREDIT_RATE_VND = 1000; // 1 coin = 1.000đ (3 tháng = 30 coin, 1 năm = 40 coin, Vĩnh viễn = 50 coin)

const CTV_MONTHLY_MILESTONE = {
  targetOrders: 15,
  discountPercent: 5,
};

const DEPOSIT_COMBOS = [
  {
    id: 'combo_3m',
    name: 'Gói Nạp 3 Tháng',
    badge: '3 Tháng',
    priceVnd: 30000,
    originalPriceVnd: null,
    credits: 30,
    perCreditVnd: 1000,
    desc: 'Đủ kích hoạt 1 gói Locket Gold 3 Tháng (30 coin)',
    highlight: false,
  },
  {
    id: 'combo_1y',
    name: 'Gói Nạp 1 Năm',
    badge: 'Phổ Biến',
    priceVnd: 40000,
    originalPriceVnd: null,
    credits: 40,
    perCreditVnd: 1000,
    desc: 'Đủ kích hoạt 1 gói Locket Gold 1 Năm (40 coin)',
    highlight: true,
  },
  {
    id: 'combo_vv',
    name: 'Gói Nạp Vĩnh Viễn',
    badge: 'Bán Chạy',
    priceVnd: 50000,
    originalPriceVnd: null,
    credits: 50,
    perCreditVnd: 1000,
    desc: 'Đủ kích hoạt 1 gói Locket Gold Vĩnh Viễn (50 coin)',
    highlight: true,
  },
  {
    id: 'combo_200',
    name: 'Combo CTV 200 Coin',
    badge: 'Đại Lý',
    priceVnd: 200000,
    originalPriceVnd: null,
    credits: 200,
    perCreditVnd: 1000,
    desc: 'Nạp sẵn 200 coin kích hoạt nhanh nhiều đơn CTV',
    highlight: false,
  },
  {
    id: 'combo_500',
    name: 'Combo Đại Lý VIP',
    badge: 'Siêu Nhanh',
    priceVnd: 500000,
    originalPriceVnd: null,
    credits: 500,
    perCreditVnd: 1000,
    desc: 'Nạp sẵn 500 coin, đủ chạy mốc 15 đơn/tháng nhận giảm 5%',
    highlight: false,
  },
];

function calculateCreditsFromVnd(amountVnd) {
  const amount = Math.round(Number(amountVnd) || 0);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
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
  CTV_MONTHLY_MILESTONE,
  DEPOSIT_COMBOS,
  calculateCreditsFromVnd,
  applyMilestoneDiscount,
};
