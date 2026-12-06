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

  const at = Date.now();
  const info = await run(`INSERT INTO casts (uid, at, lines, gua_name, bian_name, note)
                          VALUES (?, ?, ?, ?, ?, ?)`,
    [uid, at, raw, guaName, bianName, note]);

  /* 同步点亮图鉴：同一卦多次起只累加次数，不新增行。
     卦历可以被删，图鉴不受影响——所以另立一张表，不从 casts 反算。 */
  if (guaName) {
    try {
      await run(`INSERT INTO collected (uid, name, times, first_at, last_at)
                  VALUES (?, ?, 1, ?, ?)
                  ON CONFLICT(uid, name) DO UPDATE SET
                    times = collected.times + 1,
                    last_at = excluded.last_at`,
        [uid, guaName, at, at]);
    } catch (e) {
      console.error('[casts] 图鉴同步失败:', e.message);
    }
  }

  return { code: 201, data: { id: info.lastInsertRowid } };
}

async function remove(uid, id) {
  const info = await run('DELETE FROM casts WHERE uid = ? AND id = ?', [uid, Number(id)]);
  if (!info.changes) return { code: 404, data: { error: '没有这条记录' } };
  return { code: 200, data: { ok: true } };
}

/* 图鉴：已起过哪些卦、各几次 */
async function collection(uid) {
  const rows = await all(`SELECT name, times, first_at, last_at
                           FROM collected WHERE uid = ? ORDER BY first_at ASC`, [uid]);
  const list = rows.map(r => ({
    name: r.name,
    times: r.times,
    firstAt: r.first_at,
    lastAt: r.last_at
  }));
  return { list, total: list.length, of: 64 };
}

module.exports = { list, add, remove, collection };
