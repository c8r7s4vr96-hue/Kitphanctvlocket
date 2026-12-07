'use strict';

const DEFAULT_BASE_URL = 'http://163.61.182.18:8080';
const DEFAULT_ADMIN_PASSWORD = process.env.LOCKET_API_KEY || process.env.LOCKET_ADMIN_PASSWORD || 'kitphan1011';

const getBaseUrl = () => (process.env.LOCKET_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
const getAdminPassword = () => process.env.LOCKET_API_KEY || process.env.LOCKET_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;

const LOCKET_PACKAGES = [
  {
    packageId: 'LKG_LIFETIME',
    code: 'LKG_LIFETIME',
    name: 'Locket Gold Vĩnh Viễn',
    durationDays: null,
    lifetime: true,
    creditCost: 3,
    videoMode: '30s',
    aiQuota: 'Không giới hạn',
    isTrial: false,
    available: true,
  },
  {
    packageId: 'LKG_1Y',
    code: 'LKG_1Y',
    name: 'Locket Gold 1 Năm',
    durationDays: 365,
    lifetime: false,
    creditCost: 2,
    videoMode: '30s',
    aiQuota: 'Không giới hạn',
    isTrial: false,
    available: true,
  },
  {
    packageId: 'LKG_6M',
    code: 'LKG_6M',
    name: 'Locket Gold 6 Tháng',
    durationDays: 180,
    lifetime: false,
    creditCost: 1,
    videoMode: '30s',
    aiQuota: 'Không giới hạn',
    isTrial: false,
    available: true,
  },
  {
    packageId: 'LKG_3M',
    code: 'LKG_3M',
    name: 'Locket Gold 3 Tháng',
    durationDays: 90,
    lifetime: false,
    creditCost: 1,
    videoMode: '30s',
    aiQuota: 'Không giới hạn',
    isTrial: false,
    available: true,
  },
  {
    packageId: 'LKG_1M',
    code: 'LKG_1M',
    name: 'Locket Gold 1 Tháng',
    durationDays: 30,
    lifetime: false,
    creditCost: 1,
    videoMode: '30s',
    aiQuota: 'Không giới hạn',
    isTrial: false,
    available: true,
  },
];

function authHeaders() {
  const password = getAdminPassword();
  if (!password) {
    const err = new Error('Missing LOCKET_API_KEY');
    err.status = 503;
    throw err;
  }
  return {
    'X-Admin-Password': password,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function callVpsAdmin(path, { method = 'GET', body = null, auth = true, timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getBaseUrl()}${path}`, {
      method,
      headers: auth ? authHeaders() : { Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: controller.signal,
    });
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      const err = new Error(`Invalid JSON (${res.status}): ${text.slice(0, 200)}`);
      err.status = res.status || 502;
      throw err;
    }
    if (!res.ok || json?.ok === false || json?.success === false) {
      const err = new Error(json?.error || json?.message || `HTTP ${res.status}`);
      err.status = res.status || 502;
      err.payload = json;
      throw err;
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLocketPackages() {
  return LOCKET_PACKAGES.map((p) => ({ ...p }));
}

function cleanLocketIdentifier(identifier) {
  let raw = String(identifier || '').trim();
  if (!raw) return '';
  if (/^(?:https?:\/\/)?(?:www\.)?locket\.cam\//i.test(raw)) {
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      const u = new URL(normalized);
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      raw = seg;
    } catch {
      raw = raw.replace(/^(?:https?:\/\/)?(?:www\.)?locket\.cam\//i, '').split(/[/?#]/)[0];
    }
  }
  return raw.trim().replace(/^@/, '');
}

async function fetchLocketCamAvatar(username, timeoutMs = 4000) {
  const clean = cleanLocketIdentifier(username);
  if (!clean) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`https://locket.cam/${encodeURIComponent(clean)}`, {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0 (compatible; KitPhanCTV/1.0)',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res || !res.ok) return '';
    const html = await res.text();
    if (typeof html !== 'string' || !html) return '';
    const cdnMatch =
      html.match(/https:\/\/(?:cdn\d*\.locketcamera\.com|firebasestorage\.googleapis\.com)\/v0\/b\/locket-img\/o\/users[^"'\s<>]+profile_pic[^"'\s<>]*/i) ||
      html.match(/https:\/\/cdn\d*\.locketcamera\.com\/[^"'\s<>]+profile_pic[^"'\s<>]*/i);
    if (cdnMatch && cdnMatch[0]) {
      return cdnMatch[0].replace(/&amp;/g, '&').trim();
    }
    const ogMatch =
      html.match(/<meta[^>]+(?:property|name)=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image["']/i);
    if (ogMatch && ogMatch[1]) {
      const candidate = ogMatch[1].replace(/&amp;/g, '&').trim();
      if (/^https?:\/\//i.test(candidate) && !/app_icon\.png|locket-public-assets|invites%2F|\/invites\//i.test(candidate)) {
        return candidate;
      }
    }
    return '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function resolveLocketUsername(identifier) {
  const clean = cleanLocketIdentifier(identifier);
  if (!clean) {
    const err = new Error('Username Locket is required');
    err.status = 422;
    throw err;
  }

  let user = {};
  try {
    const json = await callVpsAdmin('/api/admin/check-user', {
      method: 'POST',
      body: { target: clean },
    });
    user = json?.user || {};
  } catch (err) {
    if (err?.status && err.status !== 404) {
      throw err;
    }
  }

  let avatarUrl = typeof user.avatar === 'string' && /^https?:\/\//i.test(user.avatar) ? user.avatar : '';
  if (!avatarUrl) {
    avatarUrl = await fetchLocketCamAvatar(user.username || clean);
  }

  const baseUrl = getBaseUrl();
  return {
    uid: user.uid || clean,
    username: user.username || clean,
    avatarUrl,
    active: Boolean(user.is_gold),
    expiresAt: user.expires_date || null,
    packageName: user.package_name || (user.is_gold ? 'Locket Gold' : null),
    activationCode: user.uid || clean,
    installUrl: `${baseUrl}/install`,
  };
}

async function checkLocketUid(username) {
  const info = await resolveLocketUsername(username);
  return {
    avatarUrl: info.avatarUrl || '',
    active: info.active,
    expiresAt: info.expiresAt,
    package: info.packageName,
    packageName: info.packageName,
    tier: info.packageName,
    activationCode: info.activationCode,
    installUrl: info.installUrl,
  };
}

function resolvePackageMeta(packageId, packageCode) {
  const cleanId = String(packageId || '').trim();
  const cleanCode = String(packageCode || '').trim();
  return (
    LOCKET_PACKAGES.find(
      (p) => p.code === cleanCode || p.packageId === cleanId || p.code === cleanId
    ) || LOCKET_PACKAGES[0]
  );
}

async function createLocketOrder({
  username,
  packageId = null,
  packageCode = '',
  createdBy = 'ctv_portal',
  createdByName = 'CTV Portal',
  note = '',
}) {
  const cleanUser = cleanLocketIdentifier(username);
  if (!cleanUser) {
    const err = new Error('username is required');
    err.status = 422;
    throw err;
  }

  const pkg = resolvePackageMeta(packageId, packageCode);
  const days = pkg.lifetime ? 0 : (Number(pkg.durationDays) || 30);

  const json = await callVpsAdmin('/api/admin/upgrade-gold', {
    method: 'POST',
    body: {
      target: cleanUser,
      package: pkg.lifetime ? 'vv' : 'custom',
      days,
      package_id: pkg.packageId,
      package_name: pkg.name,
      created_by: createdBy,
      created_by_name: createdByName,
      note: note || `CTV kích hoạt gói ${pkg.name} (${pkg.creditCost} lượt)`,
    },
  });

  const user = json?.user || {};
  const baseUrl = getBaseUrl();
  const expiresAt = user.expires_at || user.expires_date || (pkg.lifetime ? '9999-09-09' : new Date(Date.now() + days * 86400000).toISOString());

  return {
    data: json,
    uid: user.uid || cleanUser,
    username: user.username || cleanUser,
    packageId: pkg.packageId,
    packageCode: pkg.code,
    packageName: pkg.name,
    activationCode: user.uid || cleanUser,
    expiresAt,
    dnsUrl: `${baseUrl}/install`,
    androidUrl: `${baseUrl}/android`,
    reused: false,
  };
}

module.exports = {
  LOCKET_PACKAGES,
  getBaseUrl,
  callVpsAdmin,
  fetchLocketPackages,
  resolveLocketUsername,
  checkLocketUid,
  createLocketOrder,
};
