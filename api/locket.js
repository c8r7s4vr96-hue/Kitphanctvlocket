'use strict';
const { identity, checkOrigin } = require('../lib/secure-accounts');
const { jsonError, error } = require('../lib/shop-common');
const locketCatalog = require('../lib/locket-catalog');
const { fetchLocketCatalogPackages } = locketCatalog;
const { resolveLocketUsername, checkLocketUid, createLocketOrder } = require('../lib/locket-provider');
const { toMonthKeyVN, orderMonthKey, buildOrderStats } = require('../lib/monthly-orders');
const { CREDIT_RATE_VND, applyMilestoneDiscount } = require('../deposit-bonus');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const action = String(req.query?.action || (req.method === 'GET' ? 'catalog' : '')).trim();

  try {
    if (req.method === 'GET' && action === 'catalog') {
      return await locketCatalog(req, res);
    }

    if (req.method === 'GET' && action === 'orders') {
      const ctx = await identity(req);
      const snap = await ctx.db.ref(`ctv_orders/${ctx.uid}`).once('value');
      const allOrders = Object.values(snap.val() || {}).filter((o) => o && typeof o === 'object');
      const sorted = allOrders
        .map((o) => {
          const mk = orderMonthKey(o);
          return mk ? { ...o, monthKey: mk } : { ...o };
        })
        .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
      const orderStats = buildOrderStats(sorted);
      return res.status(200).json({ ok: true, orders: sorted.slice(0, 200), orderStats });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method not allowed' });
    }

    checkOrigin(req);
    const ctx = await identity(req);

    if (action === 'lookup') {
      const identifier = String(req.body?.identifier || '').trim().replace(/^@/, '');
      if (!identifier) throw error('Vui lòng nhập username Locket.', 422);
      const resolved = await resolveLocketUsername(identifier);
      let check = null;
      if (resolved && typeof resolved.active === 'boolean') {
        check = {
          avatarUrl: resolved.avatarUrl || '',
          active: resolved.active,
          expiresAt: resolved.expiresAt || null,
          package: resolved.packageName || null,
          packageName: resolved.packageName || null,
          tier: resolved.packageName || null,
          activationCode: resolved.activationCode || null,
          installUrl: resolved.installUrl || null,
        };
      } else {
        try {
          check = await checkLocketUid(resolved?.username || identifier);
        } catch {
          check = null;
        }
      }
      return res.status(200).json({
        ok: true,
        data: { ...resolved, avatarUrl: resolved?.avatarUrl || check?.avatarUrl || '', check },
      });
    }

    if (action === 'export') {
      const locketUsername = String(req.body?.locketUsername || '').trim().replace(/^@/, '');
      const productId = String(req.body?.productId || '').trim();
      const requestId = String(req.body?.requestId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');

      if (!locketUsername) throw error('Vui lòng nhập username Locket của khách.', 422);
      if (!productId) throw error('Vui lòng chọn gói Locket Gold.', 422);
      if (!requestId || requestId.length < 6) throw error('Thiếu mã requestId hợp lệ.', 422);

      const existingSnap = await ctx.db.ref(`ctv_orders/${ctx.uid}/${requestId}`).once('value');
      if (existingSnap.exists()) {
        const existing = existingSnap.val();
        if (existing.status === 'delivered') {
          const mk = orderMonthKey(existing);
          return res.status(200).json({ ok: true, ...existing, ...(mk ? { monthKey: mk } : {}), idempotent: true });
        }
        throw error(existing.error || 'Đơn hàng này đang được xử lý hoặc đã thất bại.', 409);
      }

      const packages = await fetchLocketCatalogPackages();
      const pkg = packages.find(
        (p) => (p.packageId && String(p.packageId) === productId) || p.code === productId
      );
      if (!pkg || !pkg.available || !Number.isSafeInteger(pkg.creditCost) || pkg.creditCost <= 0) {
        throw error('Gói Locket Gold không khả dụng.', 422);
      }

      const monthSnap = await ctx.db.ref(`ctv_orders/${ctx.uid}`).once('value');
      const monthOrders = Object.values(monthSnap.val() || {}).filter((o) => o && typeof o === 'object');
      const monthStats = buildOrderStats(monthOrders);
      const pricing = applyMilestoneDiscount(pkg.creditCost, monthStats.currentMonthCount);
      const creditCost = pricing.finalCredits;
      const vndEquivalent = creditCost * CREDIT_RATE_VND;
      const walletRef = ctx.db.ref(`live_deposits_v1/accounts/${ctx.uid}`);
      const preSnap = await walletRef.once('value');
      const preWallet = preSnap.val();
      const preVnd = Number(preWallet?.availableVnd || 0);
      const preCredits = Number.isSafeInteger(preWallet?.availableCredits)
        ? preWallet.availableCredits
        : Math.floor(Math.max(0, preVnd) / CREDIT_RATE_VND);

      if (!preSnap.exists() || preCredits < creditCost) {
        throw error(`Số dư coin ví CTV không đủ (cần ${creditCost} coin, hiện có ${preCredits} coin). Vui lòng nạp thêm!`, 402);
      }

      const holdTx = await walletRef.transaction((cur) => {
        if (cur === null) {
          return { uid: ctx.uid, username: ctx.username, _probe: Date.now() };
        }
        const curVnd = Number(cur.availableVnd || 0);
        const curCredits = Number.isSafeInteger(cur.availableCredits)
          ? cur.availableCredits
          : Math.floor(Math.max(0, curVnd) / CREDIT_RATE_VND);
        if (curCredits < creditCost) return undefined;
        return {
          ...cur,
          availableCredits: curCredits - creditCost,
          heldCredits: Number(cur.heldCredits || 0) + creditCost,
          availableVnd: Math.max(0, curVnd - vndEquivalent),
          heldVnd: Number(cur.heldVnd || 0) + vndEquivalent,
          updatedAt: Date.now(),
        };
      });

      if (!holdTx.committed) {
        throw error(`Số dư coin ví CTV không đủ (cần ${creditCost} coin). Vui lòng nạp thêm!`, 402);
      }

      try {
        const exported = await createLocketOrder({
          username: locketUsername,
          packageId: pkg.packageId,
          packageCode: pkg.code,
          createdBy: ctx.uid,
          createdByName: ctx.username,
        });

        await walletRef.transaction((cur) => ({
          ...cur,
          heldCredits: Math.max(0, Number(cur?.heldCredits || 0) - creditCost),
          heldVnd: Math.max(0, Number(cur?.heldVnd || 0) - vndEquivalent),
          updatedAt: Date.now(),
        }));
        await ctx.db.ref(`users/${ctx.username}/balance`).transaction((cur) => Math.max(0, Number(cur || 0) - vndEquivalent));

        const createdAt = Date.now();
        const orderRecord = {
          id: requestId,
          orderId: requestId,
          ctvUsername: ctx.username,
          service: 'locket',
          productName: pkg.name,
          creditCost,
          baseCreditCost: pricing.baseCredits,
          discountPercent: pricing.discountPercent,
          price: vndEquivalent,
          status: 'delivered',
          createdAt,
          monthKey: toMonthKeyVN(createdAt),
          locket: {
            uid: exported.uid || null,
            username: exported.username || locketUsername,
            packageId: exported.packageId || pkg.packageId,
            packageCode: exported.packageCode || pkg.code,
            packageName: exported.packageName || pkg.name,
            activationCode: exported.activationCode || null,
            expiresAt: exported.expiresAt || null,
            dnsUrl: exported.dnsUrl || null,
            androidUrl: exported.androidUrl || null,
            reused: Boolean(exported.reused),
          },
        };

        await ctx.db.ref(`ctv_orders/${ctx.uid}/${requestId}`).set(orderRecord);
        return res.status(200).json({ ok: true, ...orderRecord });
      } catch (providerErr) {
        await walletRef.transaction((cur) => {
          const curVnd = Number(cur?.availableVnd || 0);
          const curCredits = Number.isSafeInteger(cur?.availableCredits)
            ? cur.availableCredits
            : Math.floor(Math.max(0, curVnd) / CREDIT_RATE_VND);
          return {
            ...cur,
            availableCredits: curCredits + creditCost,
            heldCredits: Math.max(0, Number(cur?.heldCredits || 0) - creditCost),
            availableVnd: curVnd + vndEquivalent,
            heldVnd: Math.max(0, Number(cur?.heldVnd || 0) - vndEquivalent),
            updatedAt: Date.now(),
          };
        });

        const errMsg = providerErr?.message || 'Bot Locket từ chối kích hoạt.';
        return res.status(providerErr?.status >= 400 && providerErr?.status < 500 ? providerErr.status : 502).json({
          ok: false,
          status: 'refunded',
          error: `${errMsg} (Đã hoàn lại ${creditCost} coin vào ví CTV)`,
        });
      }
    }

    throw error('Action không hợp lệ.', 400);
  } catch (e) {
    return jsonError(res, e);
  }
};
