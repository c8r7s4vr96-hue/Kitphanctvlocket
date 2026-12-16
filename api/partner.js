'use strict';
const crypto = require('crypto');
const { identity, checkOrigin } = require('../lib/secure-accounts');
const { firebase, jsonError, error } = require('../lib/shop-common');
const { fetchLocketCatalogPackages } = require('../lib/locket-catalog');
const { resolveLocketUsername, checkLocketUid, createLocketOrder } = require('../lib/locket-provider');
const { toMonthKeyVN, orderMonthKey, buildOrderStats } = require('../lib/monthly-orders');
const { CREDIT_RATE_VND, applyMilestoneDiscount } = require('../deposit-bonus');

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

function extractPartnerKey(req) {
  const hKey = String(req.headers['x-api-key'] || '').trim();
  if (hKey) return hKey;
  const auth = String(req.headers.authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ctv_live_')) {
    return auth.slice(7).trim();
  }
  return '';
}

async function authenticatePartnerKey(req) {
  const rawKey = extractPartnerKey(req);
  if (!rawKey || !rawKey.startsWith('ctv_live_') || rawKey.length < 32) {
    throw error('Thiếu hoặc sai X-API-Key hợp lệ (định dạng ctv_live_...).', 401);
  }
  const keyHash = hashApiKey(rawKey);
  const db = firebase().database();
  const snap = await db.ref(`ctv_api_keys/${keyHash}`).once('value');
  const rec = snap.val();
  if (!rec || !rec.active || !rec.uid || !rec.username) {
    throw error('API Key không tồn tại hoặc đã bị thu hồi.', 401);
  }
  // Cập nhật thời gian dùng gần nhất (không chặn luồng chính)
  const nowTs = Date.now();
  db.ref(`ctv_api_key_meta/${rec.uid}`).transaction((cur) => {
    if (!cur || cur.keyHash !== keyHash) return cur;
    return {
      ...cur,
      lastUsedAt: nowTs,
      totalRequests: Number(cur.totalRequests || 0) + 1,
    };
  }).catch(() => {});

  return { db, uid: rec.uid, username: rec.username, keyHash };
}

async function readWalletCredits(db, uid) {
  const snap = await db.ref(`live_deposits_v1/accounts/${uid}`).once('value');
  const w = snap.val() || {};
  const availableVnd = Number(w.availableVnd || 0);
  const availableCredits = Number.isSafeInteger(w.availableCredits)
    ? w.availableCredits
    : Math.floor(Math.max(0, availableVnd) / CREDIT_RATE_VND);
  const heldCredits = Number(w.heldCredits || 0);
  return { exists: snap.exists(), availableCredits, availableVnd, heldCredits };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const action = String(req.query?.action || '').trim();

  try {
    // =========================================================================
    // 1. QUẢN LÝ API KEY TRÊN TRANG CTV (Xác thực bằng phiên đăng nhập Firebase)
    // =========================================================================
    if (action === 'key-info' && req.method === 'GET') {
      const ctx = await identity(req);
      const meta = (await ctx.db.ref(`ctv_api_key_meta/${ctx.uid}`).once('value')).val();
      if (!meta || !meta.active) {
        return res.status(200).json({ ok: true, hasKey: false });
      }
      return res.status(200).json({
        ok: true,
        hasKey: true,
        prefix: meta.prefix || 'ctv_live_',
        last4: meta.last4 || '****',
        createdAt: meta.createdAt || null,
        lastUsedAt: meta.lastUsedAt || null,
        totalRequests: Number(meta.totalRequests || 0),
      });
    }

    if (action === 'key-create' && req.method === 'POST') {
      checkOrigin(req);
      const ctx = await identity(req);
      const oldMeta = (await ctx.db.ref(`ctv_api_key_meta/${ctx.uid}`).once('value')).val();
      if (oldMeta && oldMeta.keyHash) {
        await ctx.db.ref(`ctv_api_keys/${oldMeta.keyHash}`).remove().catch(() => {});
      }
      const rawKey = `ctv_live_${crypto.randomBytes(24).toString('hex')}`;
      const keyHash = hashApiKey(rawKey);
      const createdAt = Date.now();
      await ctx.db.ref(`ctv_api_keys/${keyHash}`).set({
        uid: ctx.uid,
        username: ctx.username,
        active: true,
        createdAt,
      });
      await ctx.db.ref(`ctv_api_key_meta/${ctx.uid}`).set({
        keyHash,
        prefix: rawKey.slice(0, 15),
        last4: rawKey.slice(-4),
        active: true,
        createdAt,
        lastUsedAt: null,
        totalRequests: 0,
      });
      return res.status(200).json({
        ok: true,
        apiKey: rawKey,
        prefix: rawKey.slice(0, 15),
        last4: rawKey.slice(-4),
        createdAt,
        message: 'Đã tạo API Key mới! Hãy sao chép và lưu lại ngay.',
      });
    }

    if (action === 'key-revoke' && req.method === 'POST') {
      checkOrigin(req);
      const ctx = await identity(req);
      const oldMeta = (await ctx.db.ref(`ctv_api_key_meta/${ctx.uid}`).once('value')).val();
      if (oldMeta && oldMeta.keyHash) {
        await ctx.db.ref(`ctv_api_keys/${oldMeta.keyHash}`).remove().catch(() => {});
      }
      await ctx.db.ref(`ctv_api_key_meta/${ctx.uid}`).remove().catch(() => {});
      return res.status(200).json({ ok: true, message: 'Đã thu hồi API Key.' });
    }

    // =========================================================================
    // 2. PARTNER API CHO WEB CỘNG TÁC VIÊN (Xác thực bằng X-API-Key)
    // =========================================================================
    const partner = await authenticatePartnerKey(req);

    if (req.method === 'GET' && action === 'me') {
      const w = await readWalletCredits(partner.db, partner.uid);
      return res.status(200).json({
        ok: true,
        ctv: {
          username: partner.username,
          availableCredits: w.availableCredits,
          availableVnd: w.availableVnd,
          heldCredits: w.heldCredits,
          creditRateVnd: CREDIT_RATE_VND,
        },
      });
    }

    if (req.method === 'GET' && action === 'packages') {
      const packages = await fetchLocketCatalogPackages();
      return res.status(200).json({
        ok: true,
        packages: packages.map((p) => ({
          productId: p.packageId || p.code,
          code: p.code,
          name: p.name,
          creditCost: p.creditCost,
          vndPrice: p.creditCost * CREDIT_RATE_VND,
          available: Boolean(p.available),
        })),
      });
    }

    if (req.method === 'GET' && action === 'orders') {
      const limit = Math.max(1, Math.min(200, parseInt(String(req.query?.limit || '50'), 10) || 50));
      const snap = await partner.db.ref(`ctv_orders/${partner.uid}`).once('value');
      const allOrders = Object.values(snap.val() || {})
        .filter((o) => o && typeof o === 'object')
        .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0))
        .slice(0, limit);
      return res.status(200).json({ ok: true, total: allOrders.length, orders: allOrders });
    }

    if (req.method !== 'POST') {
      throw error('Method hoặc action không hợp lệ.', 400);
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (action === 'lookup') {
      const identifier = String(body.username || body.locketUsername || body.identifier || '').trim().replace(/^@/, '');
      if (!identifier) throw error('Vui lòng truyền username Locket.', 422);
      const resolved = await resolveLocketUsername(identifier);
      let check = null;
      if (resolved && typeof resolved.active === 'boolean') {
        check = {
          avatarUrl: resolved.avatarUrl || '',
          active: resolved.active,
          expiresAt: resolved.expiresAt || null,
          packageName: resolved.packageName || null,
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

    if (action === 'order') {
      const locketUsername = String(body.locketUsername || body.username || '').trim().replace(/^@/, '');
      const productId = String(body.productId || body.packageId || body.code || '').trim();
      const rawReqId = String(body.requestId || `api_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`).trim();
      const requestId = rawReqId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);

      if (!locketUsername) throw error('Thiếu locketUsername.', 422);
      if (!productId) throw error('Thiếu productId (lấy từ GET /api/partner?action=packages).', 422);
      if (!requestId || requestId.length < 6) throw error('requestId phải từ 6 ký tự trở lên.', 422);

      // Chống trùng đơn (Idempotency)
      const existingSnap = await partner.db.ref(`ctv_orders/${partner.uid}/${requestId}`).once('value');
      if (existingSnap.exists()) {
        const existing = existingSnap.val();
        if (existing.status === 'delivered') {
          const wAfter = await readWalletCredits(partner.db, partner.uid);
          return res.status(200).json({
            ok: true,
            idempotent: true,
            remainingCredits: wAfter.availableCredits,
            ...existing,
          });
        }
        throw error(existing.error || 'Đơn hàng này đang xử lý hoặc đã thất bại.', 409);
      }

      const packages = await fetchLocketCatalogPackages();
      const pkg = packages.find(
        (p) => (p.packageId && String(p.packageId) === productId) || p.code === productId
      );
      if (!pkg || !pkg.available || !Number.isSafeInteger(pkg.creditCost) || pkg.creditCost <= 0) {
        throw error(`Gói '${productId}' không tồn tại hoặc tạm ngưng.`, 422);
      }

      const monthSnap = await partner.db.ref(`ctv_orders/${partner.uid}`).once('value');
      const monthOrders = Object.values(monthSnap.val() || {}).filter((o) => o && typeof o === 'object');
      const monthStats = buildOrderStats(monthOrders);
      const pricing = applyMilestoneDiscount(pkg.creditCost, monthStats.currentMonthCount);
      const creditCost = pricing.finalCredits;
      const vndEquivalent = creditCost * CREDIT_RATE_VND;
      const walletRef = partner.db.ref(`live_deposits_v1/accounts/${partner.uid}`);
      const preW = await readWalletCredits(partner.db, partner.uid);

      if (!preW.exists || preW.availableCredits < creditCost) {
        throw error(
          `Số dư coin ví CTV không đủ (cần ${creditCost} coin, hiện còn ${preW.availableCredits} coin). Vui lòng nạp thêm!`,
          402
        );
      }

      // Transaction giữ & trừ lượt an toàn chống âm ví khi nhiều khách mua cùng lúc
      const holdTx = await walletRef.transaction((cur) => {
        if (cur === null) {
          return { uid: partner.uid, username: partner.username, _probe: Date.now() };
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
          createdBy: partner.uid,
          createdByName: `${partner.username} (API)`,
        });

        await walletRef.transaction((cur) => ({
          ...cur,
          heldCredits: Math.max(0, Number(cur?.heldCredits || 0) - creditCost),
          heldVnd: Math.max(0, Number(cur?.heldVnd || 0) - vndEquivalent),
          updatedAt: Date.now(),
        }));
        await partner.db
          .ref(`users/${partner.username}/balance`)
          .transaction((cur) => Math.max(0, Number(cur || 0) - vndEquivalent));

        const createdAt = Date.now();
        const orderRecord = {
          id: requestId,
          orderId: requestId,
          source: 'api',
          ctvUsername: partner.username,
          service: 'locket',
          productName: pkg.name,
          creditCost,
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

        await partner.db.ref(`ctv_orders/${partner.uid}/${requestId}`).set(orderRecord);
        const wAfter = await readWalletCredits(partner.db, partner.uid);
        return res.status(200).json({
          ok: true,
          remainingCredits: wAfter.availableCredits,
          ...orderRecord,
        });
      } catch (providerErr) {
        // Tự động hoàn 100% lượt nếu kích hoạt VPS lỗi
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
