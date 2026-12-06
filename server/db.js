/* ============================================================
   db.js · 数据层（本地 SQLite / 云端 Turso 双模式）
   有 TURSO_DATABASE_URL 就走云端 libSQL，没有就在本地落文件。
   对上层统一暴露异步的 get / all / run，业务代码不用关心在哪跑。

   本地：node:sqlite（Node 自带，零依赖）
   云端：@libsql/client（Turso，SQLite 语法兼容）
   ============================================================ */
'use strict';

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CLOUD_URL = process.env.TURSO_DATABASE_URL || '';
const CLOUD_TOKEN = process.env.TURSO_AUTH_TOKEN || '';

let mode;
let cloud = null;
let local = null;
const localStmts = new Map();

if (CLOUD_URL) {
  const { createClient } = require('@libsql/client');
  cloud = createClient({ url: CLOUD_URL, authToken: CLOUD_TOKEN || undefined });
  mode = 'turso';
} else {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const { DatabaseSync } = require('node:sqlite');
  local = new DatabaseSync(process.env.LOCAL_DB || path.join(DATA_DIR, 'app.db'));
  local.exec('PRAGMA journal_mode = WAL');
  local.exec('PRAGMA foreign_keys = ON');
  local.exec('PRAGMA busy_timeout = 4000');
  mode = 'sqlite';
}

/* 建表语句逐条执行：云端一次只接受一条 */
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    nickname      TEXT    NOT NULL DEFAULT '',
    pass_hash     TEXT    NOT NULL,
    pass_salt     TEXT    NOT NULL,
    created_at    INTEGER NOT NULL,
    last_login_at INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    sid        TEXT    PRIMARY KEY,
    uid        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    ua         TEXT    NOT NULL DEFAULT ''
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sessions_uid ON sessions(uid)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at)',
  `CREATE TABLE IF NOT EXISTS casts (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    uid       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    at        INTEGER NOT NULL,
    lines     TEXT    NOT NULL,
    gua_name  TEXT    NOT NULL DEFAULT '',
    bian_name TEXT    NOT NULL DEFAULT '',
    note      TEXT    NOT NULL DEFAULT ''
  )`,
  'CREATE INDEX IF NOT EXISTS idx_casts_uid_at ON casts(uid, at DESC)',
  /* 卦象图鉴：一人一卦只留一行，记次数与首末时间。
     不能靠 casts 算——卦历只留最近 60 条，而且允许手动删除。 */
  `CREATE TABLE IF NOT EXISTS collected (
    uid      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name     TEXT    NOT NULL,
    times    INTEGER NOT NULL DEFAULT 1,
    first_at INTEGER NOT NULL,
    last_at  INTEGER NOT NULL,
    PRIMARY KEY (uid, name)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_collected_uid ON collected(uid)'
];

/* 云端返回的行可能带 BigInt，统一转成普通值 */
function plain(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const k of Object.keys(row)) {
    const v = row[k];
    out[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  return out;
}

function stmtOf(sql) {
  let s = localStmts.get(sql);
  if (!s) { s = local.prepare(sql); localStmts.set(sql, s); }
  return s;
}

async function all(sql, args) {
  args = args || [];
  if (mode === 'turso') {
    const rs = await cloud.execute({ sql, args });
    return rs.rows.map(plain);
  }
  return stmtOf(sql).all(...args).map(plain);
}

async function get(sql, args) {
  const rows = await all(sql, args);
  return rows.length ? rows[0] : null;
}

async function run(sql, args) {
  args = args || [];
  if (mode === 'turso') {
    const rs = await cloud.execute({ sql, args });
    return {
      changes: Number(rs.rowsAffected || 0),
      lastInsertRowid: Number(rs.lastInsertRowid || 0)
    };
  }
  const info = stmtOf(sql).run(...args);
  return {
    changes: Number(info.changes || 0),
    lastInsertRowid: Number(info.lastInsertRowid || 0)
  };
}

let ready = null;

function init() {
  if (!ready) {
    ready = (async () => {
      for (const sql of SCHEMA) {
        if (mode === 'turso') await cloud.execute(sql);
        else local.exec(sql);
      }
      console.log('  [db] ' + (mode === 'turso'
        ? 'Turso 云端 ' + CLOUD_URL.replace(/\/\/[^@]*@/, '//')
        : '本地 SQLite data/app.db'));
    })();
  }
  return ready;
}

module.exports = { init, get, all, run, mode };
