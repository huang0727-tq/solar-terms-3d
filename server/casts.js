/* ============================================================
   casts.js · 起卦记录
   每个人只能读写自己的记录；uid 一律从会话里取，绝不信任前端传的 uid。
   ============================================================ */
'use strict';

const { all, run } = require('./db');

const RE_LINES = /^[6-9](,[6-9]){5}$/;

async function list(uid, limit) {
  const n = Math.min(100, Math.max(1, Number(limit) || 30));
  const rows = await all(`SELECT id, at, lines, gua_name, bian_name, note
                          FROM casts WHERE uid = ? ORDER BY at DESC, id DESC LIMIT ?`, [uid, n]);
  return rows.map(r => ({
    id: r.id,
    at: r.at,
    lines: String(r.lines).split(',').map(Number),
    guaName: r.gua_name,
    bianName: r.bian_name,
    note: r.note
  }));
}

async function add(uid, body) {
  const raw = String(body.lines == null ? '' : body.lines).replace(/\s+/g, '');
  if (!RE_LINES.test(raw)) return { code: 400, data: { error: '爻值需为 6–9 的六位，如 7,8,9,6,7,8' } };

  const guaName = String(body.guaName || '').slice(0, 16);
  const bianName = String(body.bianName || '').slice(0, 16);
  const note = String(body.note || '').slice(0, 200);

  const info = await run(`INSERT INTO casts (uid, at, lines, gua_name, bian_name, note)
                          VALUES (?, ?, ?, ?, ?, ?)`,
    [uid, Date.now(), raw, guaName, bianName, note]);

  return { code: 201, data: { id: info.lastInsertRowid } };
}

async function remove(uid, id) {
  const info = await run('DELETE FROM casts WHERE uid = ? AND id = ?', [uid, Number(id)]);
  if (!info.changes) return { code: 404, data: { error: '没有这条记录' } };
  return { code: 200, data: { ok: true } };
}

module.exports = { list, add, remove };
