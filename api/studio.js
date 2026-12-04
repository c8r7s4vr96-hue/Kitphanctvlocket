'use strict';
const { identity, checkOrigin } = require('../lib/secure-accounts');
const { jsonError, error } = require('../lib/shop-common');
const { callVpsAdmin } = require('../lib/locket-provider');

const GET_ROUTES = {
  'photobooth-list': '/api/admin/photobooth/frames',
  'ai-list': '/api/admin/ai-filters',
  'widget-list': '/api/admin/widget-frames',
  'captions-list': '/api/admin/captions',
};

const POST_ROUTES = {
  'photobooth-preview': '/api/admin/photobooth/preview-cut',
  'photobooth-add': '/api/admin/photobooth/add',
  'photobooth-delete': '/api/admin/photobooth/delete',
  'ai-add': '/api/admin/ai-filters/add',
  'ai-delete': '/api/admin/ai-filters/delete',
  'widget-add': '/api/admin/widget-frames/add',
  'widget-assign': '/api/admin/widget-frames/assign',
  'widget-delete': '/api/admin/widget-frames/delete',
  'captions-flags': '/api/admin/captions/flags',
  'captions-add': '/api/admin/captions/add',
  'captions-delete': '/api/admin/captions/delete',
};

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const action = String(req.query?.action || '').trim();

  try {
    if (req.method === 'GET') {
      await identity(req);
      const targetPath = GET_ROUTES[action];
      if (!targetPath) throw error('Action GET studio không hợp lệ.', 400);
      const data = await callVpsAdmin(targetPath, { method: 'GET', timeoutMs: 25000 });
      return res.status(200).json(data);
    }

    if (req.method === 'POST') {
      checkOrigin(req);
      await identity(req);
      const targetPath = POST_ROUTES[action];
      if (!targetPath) throw error('Action POST studio không hợp lệ.', 400);
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const data = await callVpsAdmin(targetPath, { method: 'POST', body, timeoutMs: 30000 });
      return res.status(200).json(data);
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (e) {
    return jsonError(res, e);
  }
};
