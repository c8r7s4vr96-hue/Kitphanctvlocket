'use strict';

const CREDIT_RATE_VND = 1000; // 50.000đ = 50 lượt -> 1.000đ = 1 lượt

const DEPOSIT_COMBOS = [
  {
    id: 'combo_1',
    name: 'Combo Lẻ 1 Lần',
    badge: 'Dùng Thử',
    priceVnd: 8000,
    originalPriceVnd: null,
    credits: 1,
    perCreditVnd: 8000,
    desc: 'Nạp dùng ngay 1 lượt nâng Locket Gold cho khách lẻ',
    highlight: false,
  },
  {
    id: 'combo_10',
    name: 'Combo 10 Lần',
    badge: 'Phổ Biến',
    priceVnd: 75000,
    originalPriceVnd: 80000,
    credits: 10,
    perCreditVnd: 7500,
    desc: 'Gói bán chạy, chỉ 8k/lượt (tiết kiệm 5.000đ)',
    highlight: true,
  },
  {
    id: 'combo_50',
    name: 'Combo 50 Lần',
    badge: 'Bán Chạy',
    priceVnd: 250000,
    originalPriceVnd: 400000,
    credits: 50,
    perCreditVnd: 5000,
    desc: 'Ưu đãi cực sâu chỉ 5.000đ/lượt (tiết kiệm 150.000đ)',
    highlight: true,
  },
  {
    id: 'combo_70',
    name: 'Combo 70 Lần',
    badge: 'Đại Lý VIP',
    priceVnd: 455000,
    originalPriceVnd: 560000,
    credits: 70,
    perCreditVnd: 6500,
    desc: 'Giá đại lý siêu hời chỉ 6.500đ/lượt (tiết kiệm 105.000đ)',
    highlight: false,
  },
  {
    id: 'combo_100',
    name: 'Combo 100 Lần',
    badge: 'Siêu Ưu Đãi',
    priceVnd: 550000,
    originalPriceVnd: 800000,
    credits: 100,
    perCreditVnd: 5500,
    desc: 'Giá chạm đáy chỉ 5.500đ/lượt (Tiết kiệm 250.000đ - Giảm 31%)',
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

module.exports = {
  CREDIT_RATE_VND,
  DEPOSIT_COMBOS,
  calculateCreditsFromVnd,
};
