'use strict';

const { fetchLocketPackages } = require('./locket-provider');

function publicPackages(rows) {
  const result = new Map();
  for (const row of rows || []) {
    if (!row || typeof row.code !== 'string' || typeof row.name !== 'string') continue;
    const code = row.code.trim();
    const name = row.name.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(code)) continue;
    if (!name || name.length > 256 || /[\x00-\x1f\x7f<>]/.test(name)) continue;
    if (result.has(code)) continue;
    const creditCost = Number.isSafeInteger(Number(row.creditCost)) && Number(row.creditCost) > 0
      ? Number(row.creditCost)
      : 1;
    result.set(code, {
      packageId: row.packageId ?? row.code,
      code,
      name,
      creditCost,
      durationDays: row.durationDays ?? null,
      lifetime: Boolean(row.lifetime),
      videoMode: row.videoMode ?? '30s',
      aiQuota: row.aiQuota ?? 'Không giới hạn',
      isTrial: Boolean(row.isTrial),
      available: row.available !== false,
    });
  }
  return [...result.values()];
}

async function fetchLocketCatalogPackages() {
  const rows = await fetchLocketPackages();
  return publicPackages(rows);
}

async function locketCatalog(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  try {
    const packages = await fetchLocketCatalogPackages();
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60');
    return res.status(200).json({ ok: true, packages });
  } catch {
    return res.status(502).json({ ok: false, error: 'LOCKET_CATALOG_UNAVAILABLE' });
  }
}

locketCatalog.publicPackages = publicPackages;
locketCatalog.fetchLocketCatalogPackages = fetchLocketCatalogPackages;
locketCatalog.isLocketPackageCode = (code) => /^LKG/i.test(String(code || '').trim());

module.exports = locketCatalog;
