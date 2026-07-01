// lib/db.js
// Minimal file-backed JSON "database". No external dependencies.
// Good enough for a portfolio project; swap for Postgres/Mongo in production.

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');

function filePath(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

function ensureFile(name) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const p = filePath(name);
  if (!fs.existsSync(p)) fs.writeFileSync(p, '[]', 'utf-8');
  return p;
}

// Very small write queue per file to avoid concurrent write corruption.
const writeQueues = {};

function readAll(name) {
  const p = ensureFile(name);
  const raw = fs.readFileSync(p, 'utf-8').trim();
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error(`Corrupt JSON in ${name}.json, resetting to []`, err);
    return [];
  }
}

function writeAll(name, records) {
  const p = ensureFile(name);
  const prev = writeQueues[name] || Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(() => fs.promises.writeFile(p, JSON.stringify(records, null, 2), 'utf-8'));
  writeQueues[name] = next;
  return next;
}

function nextId(records) {
  return records.reduce((max, r) => Math.max(max, r.id || 0), 0) + 1;
}

module.exports = { readAll, writeAll, nextId };
