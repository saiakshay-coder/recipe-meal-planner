// server.js
// Recipe & Meal Planner — a dependency-free Node.js server.
// Uses only Node's built-in modules (http, fs, crypto) so `npm install`
// has nothing to fetch and the app runs anywhere Node runs.

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const db = require('./lib/db');
const auth = require('./lib/auth');
const recipes = require('./lib/recipes');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ---------- small helpers ----------

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) req.destroy(); // 1MB safety cap
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (err) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

async function getCurrentUser(req) {
  const cookies = auth.parseCookies(req);
  const session = auth.getSession(cookies[auth.SESSION_COOKIE]);
  if (!session) return null;
  const users = await db.readAll('users');
  const user = users.find((u) => u.id === session.userId);
  return user || null;
}

function requireAuth(handler) {
  return async (req, res, params) => {
    const user = await getCurrentUser(req);
    if (!user) return sendJson(res, 401, { error: 'Not authenticated' });
    return handler(req, res, params, user);
  };
}

// ---------- static file serving ----------

function serveStatic(req, res, pathname) {
  let filePath = pathname === '/' ? '/index.html' : pathname;
  filePath = path.join(PUBLIC_DIR, filePath);

  // Prevent path traversal outside the public dir.
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        return res.end('Not found');
      }
      res.writeHead(500);
      return res.end('Server error');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

// ---------- API handlers ----------

const api = {};

api['POST /api/register'] = async (req, res) => {
  const body = await readBody(req);
  const { username, email, password } = body;
  if (!username || !email || !password) {
    return sendJson(res, 400, { error: 'username, email, and password are required' });
  }
  if (password.length < 6) {
    return sendJson(res, 400, { error: 'Password must be at least 6 characters' });
  }
  const users = await db.readAll('users');
  if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
    return sendJson(res, 409, { error: 'An account with that email already exists' });
  }
  const { salt, hash } = auth.hashPassword(password);
  const newUser = {
    id: db.nextId(users),
    username,
    email,
    salt,
    passwordHash: hash,
    createdAt: new Date().toISOString(),
  };
  users.push(newUser);
  await db.writeAll('users', users);

  const token = auth.createSession(newUser.id);
  auth.setSessionCookie(res, token);
  sendJson(res, 201, { id: newUser.id, username: newUser.username, email: newUser.email });
};

api['POST /api/login'] = async (req, res) => {
  const body = await readBody(req);
  const { email, password } = body;
  if (!email || !password) return sendJson(res, 400, { error: 'email and password are required' });

  const users = await db.readAll('users');
  const user = users.find((u) => u.email.toLowerCase() === (email || '').toLowerCase());
  if (!user || !auth.verifyPassword(password, user.salt, user.passwordHash)) {
    return sendJson(res, 401, { error: 'Invalid email or password' });
  }
  const token = auth.createSession(user.id);
  auth.setSessionCookie(res, token);
  sendJson(res, 200, { id: user.id, username: user.username, email: user.email });
};

api['POST /api/logout'] = async (req, res) => {
  const cookies = auth.parseCookies(req);
  auth.destroySession(cookies[auth.SESSION_COOKIE]);
  auth.clearSessionCookie(res);
  sendJson(res, 200, { ok: true });
};

api['GET /api/me'] = async (req, res) => {
  const user = await getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Not authenticated' });
  sendJson(res, 200, { id: user.id, username: user.username, email: user.email });
};

api['GET /api/recipes/search'] = async (req, res, params) => {
  const q = params.get('q') || '';
  const result = await recipes.searchRecipes(q);
  sendJson(res, 200, result);
};

api['GET /api/recipes/random'] = async (req, res, params) => {
  const count = Math.min(parseInt(params.get('count') || '8', 10) || 8, 12);
  const result = await recipes.getRandomRecipes(count);
  sendJson(res, 200, result);
};

api['GET /api/recipes/:id'] = async (req, res, params, routeParams) => {
  const recipe = await recipes.getRecipeById(routeParams.id);
  if (!recipe) return sendJson(res, 404, { error: 'Recipe not found' });
  sendJson(res, 200, recipe);
};

api['GET /api/favorites'] = requireAuth(async (req, res, params, user) => {
  const favorites = await db.readAll('favorites');
  sendJson(res, 200, favorites.filter((f) => f.userId === user.id));
});

api['POST /api/favorites'] = requireAuth(async (req, res, params, user) => {
  const body = await readBody(req);
  const { recipeId, recipeName, recipeImage } = body;
  if (!recipeId || !recipeName) return sendJson(res, 400, { error: 'recipeId and recipeName are required' });

  const favorites = await db.readAll('favorites');
  if (favorites.some((f) => f.userId === user.id && f.recipeId === recipeId)) {
    return sendJson(res, 200, { ok: true, alreadyExists: true });
  }
  favorites.push({
    id: db.nextId(favorites),
    userId: user.id,
    recipeId,
    recipeName,
    recipeImage: recipeImage || '',
    addedAt: new Date().toISOString(),
  });
  await db.writeAll('favorites', favorites);
  sendJson(res, 201, { ok: true });
});

api['DELETE /api/favorites/:id'] = requireAuth(async (req, res, params, user, routeParams) => {
  let favorites = await db.readAll('favorites');
  const before = favorites.length;
  favorites = favorites.filter((f) => !(f.userId === user.id && f.recipeId === routeParams.id));
  await db.writeAll('favorites', favorites);
  sendJson(res, 200, { ok: true, removed: before - favorites.length });
});

const VALID_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VALID_MEALS = ['Breakfast', 'Lunch', 'Dinner'];

api['GET /api/mealplan'] = requireAuth(async (req, res, params, user) => {
  const plans = await db.readAll('mealplans');
  sendJson(res, 200, plans.filter((p) => p.userId === user.id));
});

api['POST /api/mealplan'] = requireAuth(async (req, res, params, user) => {
  const body = await readBody(req);
  const { day, mealType, recipeId, recipeName, recipeImage } = body;
  if (!VALID_DAYS.includes(day) || !VALID_MEALS.includes(mealType) || !recipeId || !recipeName) {
    return sendJson(res, 400, { error: 'day, mealType, recipeId, and recipeName are required and must be valid' });
  }
  let plans = await db.readAll('mealplans');
  // one recipe per day/mealType slot per user — replace if it already exists
  plans = plans.filter((p) => !(p.userId === user.id && p.day === day && p.mealType === mealType));
  plans.push({
    id: db.nextId(plans),
    userId: user.id,
    day,
    mealType,
    recipeId,
    recipeName,
    recipeImage: recipeImage || '',
  });
  await db.writeAll('mealplans', plans);
  sendJson(res, 201, { ok: true });
});

api['DELETE /api/mealplan/:id'] = requireAuth(async (req, res, params, user, routeParams) => {
  let plans = await db.readAll('mealplans');
  plans = plans.filter((p) => !(p.userId === user.id && String(p.id) === routeParams.id));
  await db.writeAll('mealplans', plans);
  sendJson(res, 200, { ok: true });
});

// Aggregate ingredients across the user's current meal plan into a shopping list.
api['GET /api/shoppinglist'] = requireAuth(async (req, res, params, user) => {
  const plans = await db.readAll('mealplans');
  const userPlans = plans.filter((p) => p.userId === user.id);

  const uniqueRecipeIds = [...new Set(userPlans.map((p) => p.recipeId))];
  const recipeDetails = await Promise.all(uniqueRecipeIds.map((id) => recipes.getRecipeById(id)));

  const list = {}; // ingredientName -> [{ measure, recipeName }]
  recipeDetails.forEach((recipe) => {
    if (!recipe) return;
    recipe.ingredients.forEach(({ ingredient, measure }) => {
      const key = ingredient.trim().toLowerCase();
      if (!list[key]) list[key] = { ingredient: ingredient.trim(), uses: [] };
      list[key].uses.push({ measure, recipe: recipe.strMeal });
    });
  });

  sendJson(res, 200, { items: Object.values(list).sort((a, b) => a.ingredient.localeCompare(b.ingredient)) });
});

// ---------- router ----------

function matchRoute(method, pathname) {
  const exactKey = `${method} ${pathname}`;
  if (api[exactKey]) return { handler: api[exactKey], routeParams: {} };

  // support one dynamic segment like /api/recipes/:id
  const segments = pathname.split('/');
  for (const key of Object.keys(api)) {
    const [routeMethod, routePath] = key.split(' ');
    if (routeMethod !== method) continue;
    const routeSegments = routePath.split('/');
    if (routeSegments.length !== segments.length) continue;
    const routeParams = {};
    let matched = true;
    for (let i = 0; i < routeSegments.length; i++) {
      if (routeSegments[i].startsWith(':')) {
        routeParams[routeSegments[i].slice(1)] = decodeURIComponent(segments[i]);
      } else if (routeSegments[i] !== segments[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return { handler: api[key], routeParams };
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = decodeURIComponent(parsed.pathname);
  const searchParams = new url.URLSearchParams(parsed.query);

  if (pathname.startsWith('/api/')) {
    const match = matchRoute(req.method, pathname);
    if (!match) return sendJson(res, 404, { error: 'Not found' });
    try {
      await match.handler(req, res, searchParams, match.routeParams);
    } catch (err) {
      console.error(err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`Recipe & Meal Planner running at http://localhost:${PORT}`);
});
