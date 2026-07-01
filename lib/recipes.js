// lib/recipes.js
// Recipe data source. Tries the free TheMealDB API (no key required) first;
// if the network call fails or times out, transparently falls back to a
// bundled local dataset so the app still works offline / behind a firewall.

const fs = require('fs');
const path = require('path');

const LOCAL_PATH = path.join(__dirname, '..', 'data', 'local-recipes.json');
const API_BASE = 'https://www.themealdb.com/api/json/v1/1';
const FETCH_TIMEOUT_MS = 4000;

let localRecipes = null;
function loadLocal() {
  if (!localRecipes) {
    localRecipes = JSON.parse(fs.readFileSync(LOCAL_PATH, 'utf-8'));
  }
  return localRecipes;
}

async function fetchWithTimeout(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Upstream status ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Normalize TheMealDB's meal object (strIngredient1..20 / strMeasure1..20)
// into the same { ingredients: [{ingredient, measure}] } shape our local data uses.
function normalizeApiMeal(meal) {
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const ing = meal[`strIngredient${i}`];
    const measure = meal[`strMeasure${i}`];
    if (ing && ing.trim()) {
      ingredients.push({ ingredient: ing.trim(), measure: (measure || '').trim() });
    }
  }
  return {
    idMeal: meal.idMeal,
    strMeal: meal.strMeal,
    strCategory: meal.strCategory || 'Uncategorized',
    strArea: meal.strArea || '',
    strMealThumb: meal.strMealThumb || '',
    emoji: '',
    strInstructions: meal.strInstructions || '',
    ingredients,
  };
}

function searchLocal(query) {
  const q = (query || '').toLowerCase().trim();
  const all = loadLocal();
  if (!q) return all;
  return all.filter(
    (r) =>
      r.strMeal.toLowerCase().includes(q) ||
      r.strCategory.toLowerCase().includes(q) ||
      r.strArea.toLowerCase().includes(q)
  );
}

async function searchRecipes(query) {
  try {
    const data = await fetchWithTimeout(`${API_BASE}/search.php?s=${encodeURIComponent(query || '')}`);
    if (data.meals) {
      return { source: 'live', results: data.meals.map(normalizeApiMeal) };
    }
    // API reachable but no matches there — still worth checking local dataset.
    const local = searchLocal(query);
    return { source: local.length ? 'local' : 'live', results: local };
  } catch (err) {
    return { source: 'local', results: searchLocal(query), offline: true };
  }
}

async function getRecipeById(id) {
  if (String(id).startsWith('local-')) {
    return loadLocal().find((r) => r.idMeal === id) || null;
  }
  try {
    const data = await fetchWithTimeout(`${API_BASE}/lookup.php?i=${encodeURIComponent(id)}`);
    if (data.meals && data.meals[0]) return normalizeApiMeal(data.meals[0]);
    return null;
  } catch (err) {
    return null;
  }
}

async function getRandomRecipes(count = 8) {
  try {
    // TheMealDB's free tier only exposes one random meal per call; fire a few in parallel.
    const calls = Array.from({ length: count }, () => fetchWithTimeout(`${API_BASE}/random.php`));
    const results = await Promise.all(calls);
    const meals = results.map((r) => normalizeApiMeal(r.meals[0]));
    return { source: 'live', results: meals };
  } catch (err) {
    const local = loadLocal();
    const shuffled = [...local].sort(() => Math.random() - 0.5).slice(0, count);
    return { source: 'local', results: shuffled, offline: true };
  }
}

module.exports = { searchRecipes, getRecipeById, getRandomRecipes };
