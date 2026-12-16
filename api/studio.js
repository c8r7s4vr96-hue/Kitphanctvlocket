'use strict';
const { identity, checkOrigin } = require('../lib/secure-accounts');
const { jsonError, error } = require('../lib/shop-common');
const { callVpsAdmin, getBaseUrl } = require('../lib/locket-provider');

const GET_ROUTES = {
  'photobooth-list': '/api/admin/photobooth/frames',
  'ai-list': '/api/admin/ai-filters',
  'widget-list': '/api/admin/widget-frames',
  'captions-list': '/api/admin/captions',
};

const POST_ROUTES = {
  'photobooth-preview': '/api/admin/photobooth/preview-cut',
  'photobooth-add': '/api/admin/photobooth/add',
  'photobooth-update': '/api/admin/photobooth/update',
  'photobooth-reorder': '/api/admin/photobooth/reorder',
  'photobooth-delete': '/api/admin/photobooth/delete',
  'ai-add': '/api/admin/ai-filters/add',
  'ai-update': '/api/admin/ai-filters/update',
  'ai-rename-category': '/api/admin/ai-filters/rename-category',
  'ai-reorder-categories': '/api/admin/ai-filters/reorder-categories',
  'ai-preview': '/api/admin/ai-filters/preview',
  'ai-delete': '/api/admin/ai-filters/delete',
  'widget-add': '/api/admin/widget-frames/add',
  'widget-assign': '/api/admin/widget-frames/assign',
  'widget-delete': '/api/admin/widget-frames/delete',
  'captions-flags': '/api/admin/captions/flags',
  'captions-add': '/api/admin/captions/add',
  'captions-delete': '/api/admin/captions/delete',
};

function toProxiedAssetUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  const baseUrl = getBaseUrl();
  if (raw.startsWith('/')) {
    return `/api/studio?action=asset&path=${encodeURIComponent(raw)}`;
  }
  if (raw.startsWith(baseUrl)) {
    const rel = raw.slice(baseUrl.length) || '/';
    return `/api/studio?action=asset&path=${encodeURIComponent(rel.startsWith('/') ? rel : '/' + rel)}`;
  }
  // Proxy mọi URL trỏ về VPS IP (kể cả HTTPS self-signed) hoặc domain spoof Locket
  try {
    const parsed = new URL(raw);
    const vpsHost = new URL(baseUrl).hostname;
    const isInternalHost =
      parsed.hostname === vpsHost ||
      parsed.hostname === '163.61.182.18' ||
      parsed.hostname === '103.211.207.109' ||
      parsed.hostname === 'us-central1-locket-4252a.cloudfunctions.net' ||
      parsed.hostname === 'firebaseremoteconfig.googleapis.com';
    if (isInternalHost && parsed.pathname.startsWith('/assets/')) {
      return `/api/studio?action=asset&path=${encodeURIComponent(parsed.pathname)}`;
    }
  } catch {}
  return raw;
}

function normalizeStudioListResponse(action, data) {
  if (!data || typeof data !== 'object') return data;
  if (action === 'photobooth-list' && Array.isArray(data.frames)) {
    return {
      ...data,
      frames: data.frames.map((f) => {
        const raw = f?.exists ? `/assets/frames/${encodeURIComponent(f.id)}.png` : (f?.imageUrl || f?.thumbnail || f?.url || '');
        return { ...f, proxiedImageUrl: toProxiedAssetUrl(raw) };
      }),
    };
  }
  if (action === 'widget-list' && Array.isArray(data.frames)) {
    return {
      ...data,
      frames: data.frames.map((f) => {
        const raw = f?.imageUrl || (f?.file ? `/assets/frames/${encodeURIComponent(f.file)}` : '');
        return { ...f, proxiedImageUrl: toProxiedAssetUrl(raw) };
      }),
    };
  }
  if (action === 'ai-list' && Array.isArray(data.filters)) {
    return {
      ...data,
      filters: data.filters.map((f) => {
        const iconObj = (f && typeof f.icon === 'object' && f.icon) ? f.icon.url : f?.icon;
        const raw = f?.iconUrl || f?.icon_url || iconObj || f?.overlayImageUrl || '';
        return { ...f, proxiedIconUrl: toProxiedAssetUrl(raw) };
      }),
    };
  }
  if (action === 'captions-list' && Array.isArray(data.captions)) {
    return {
      ...data,
      captions: data.captions.map((c) => ({
        ...c,
        proxiedBannerUrl: c?.banner_url ? toProxiedAssetUrl(c.banner_url) : '',
      })),
    };
  }
  return data;
}

module.exports = async function handler(req, res) {
  const action = String(req.query?.action || '').trim();

  if (req.method === 'GET' && action === 'asset') {
    const relPath = String(req.query?.path || '').trim();
    if (!/^\/(?:assets|photobooth|static)\/[A-Za-z0-9._~!$&'()*+,;=:@\/%-]+$/.test(relPath) || relPath.includes('..')) {
      return res.status(400).json({ ok: false, error: 'Invalid asset path' });
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const upstream = await fetch(`${getBaseUrl()}${relPath}`, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
      });
      if (!upstream.ok) {
        return res.status(upstream.status).end();
      }
      const contentType = upstream.headers.get('content-type') || 'image/png';
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(buf);
    } catch {
      return res.status(502).end();
    } finally {
      clearTimeout(timer);
    }
  }

  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  try {
    if (req.method === 'GET') {
      await identity(req);
      const targetPath = GET_ROUTES[action];
      if (!targetPath) throw error('Action GET studio không hợp lệ.', 400);
      const data = await callVpsAdmin(targetPath, { method: 'GET', timeoutMs: 25000 });
      return res.status(200).json(normalizeStudioListResponse(action, data));
    }

    if (req.method === 'POST') {
      checkOrigin(req);
      await identity(req);
      const targetPath = POST_ROUTES[action];
      if (!targetPath) throw error('Action POST studio không hợp lệ.', 400);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const timeoutMs = action === 'ai-preview' ? 55000 : 30000;
      const data = await callVpsAdmin(targetPath, { method: 'POST', body, timeoutMs });
      return res.status(200).json(data);
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (e) {
    return jsonError(res, e);
  }
};
