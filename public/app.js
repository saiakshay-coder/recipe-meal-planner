// public/app.js
// Vanilla JS single-page app. No framework, no build step —
// keeps this project runnable by just opening `npm start`.

const state = {
  user: null,
  favorites: [],        // [{recipeId, recipeName, recipeImage}]
  mealplan: [],          // [{id, day, mealType, recipeId, recipeName, recipeImage}]
  activeRecipe: null,    // currently open in the recipe modal
};

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MEALS = ['Breakfast', 'Lunch', 'Dinner'];

// ---------- tiny API client ----------
async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* no body */ }
  if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
  return data;
}

// ---------- toast ----------
let toastTimer;
function showToast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

// ---------- view switching ----------
function switchView(viewName) {
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
  document.querySelector(`.tab[data-view="${viewName}"]`).classList.add('active');

  if (viewName === 'planner') loadPlanner();
  if (viewName === 'favorites') loadFavorites();
  if (viewName === 'shopping') loadShoppingList();
}

document.getElementById('tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('.tab');
  if (!tab) return;
  const view = tab.dataset.view;
  if ((view === 'planner' || view === 'favorites' || view === 'shopping') && !state.user) {
    openAuthModal('login');
    showToast('Log in to use this feature');
    return;
  }
  switchView(view);
});

// ---------- auth ----------
async function checkAuth() {
  try {
    const user = await api('/api/me');
    state.user = user;
  } catch (_) {
    state.user = null;
  }
  renderAuthArea();
}

function renderAuthArea() {
  const area = document.getElementById('authArea');
  if (state.user) {
    area.innerHTML = `
      <span class="user-chip">Hi, ${escapeHtml(state.user.username)}</span>
      <button class="btn btn-ghost" id="logoutBtn">Log out</button>
    `;
    document.getElementById('logoutBtn').addEventListener('click', logout);
  } else {
    area.innerHTML = `
      <button class="btn btn-ghost" id="loginBtn">Log in</button>
      <button class="btn btn-primary" id="registerBtn">Sign up</button>
    `;
    document.getElementById('loginBtn').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('registerBtn').addEventListener('click', () => openAuthModal('register'));
  }
}

async function logout() {
  await api('/api/logout', { method: 'POST' });
  state.user = null;
  state.favorites = [];
  state.mealplan = [];
  renderAuthArea();
  switchView('search');
  showToast('Logged out');
}

function openAuthModal(tab) {
  document.getElementById('authModalBackdrop').hidden = false;
  setAuthTab(tab);
}
function closeAuthModal() {
  document.getElementById('authModalBackdrop').hidden = true;
  document.getElementById('loginError').textContent = '';
  document.getElementById('registerError').textContent = '';
}
function setAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.authtab === tab));
  document.getElementById('loginForm').classList.toggle('active', tab === 'login');
  document.getElementById('registerForm').classList.toggle('active', tab === 'register');
}
document.querySelectorAll('.auth-tab').forEach((t) => t.addEventListener('click', () => setAuthTab(t.dataset.authtab)));
document.getElementById('closeAuthModal').addEventListener('click', closeAuthModal);

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  try {
    state.user = await api('/api/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    renderAuthArea();
    closeAuthModal();
    showToast(`Welcome back, ${state.user.username}!`);
  } catch (err) {
    document.getElementById('loginError').textContent = err.message;
  }
});

document.getElementById('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const username = document.getElementById('registerUsername').value.trim();
  const email = document.getElementById('registerEmail').value.trim();
  const password = document.getElementById('registerPassword').value;
  try {
    state.user = await api('/api/register', { method: 'POST', body: JSON.stringify({ username, email, password }) });
    renderAuthArea();
    closeAuthModal();
    showToast(`Welcome, ${state.user.username}!`);
  } catch (err) {
    document.getElementById('registerError').textContent = err.message;
  }
});

// ---------- search ----------
document.getElementById('searchForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const q = document.getElementById('searchInput').value.trim();
  await runSearch(q);
});
document.getElementById('surpriseBtn').addEventListener('click', async () => {
  setResultsLoading('searchResults');
  try {
    const { results, offline } = await api('/api/recipes/random?count=8');
    renderRecipeGrid('searchResults', results);
    setSourceBadge(offline);
  } catch (err) {
    showToast(err.message);
  }
});

async function runSearch(query) {
  setResultsLoading('searchResults');
  try {
    const { results, offline } = await api(`/api/recipes/search?q=${encodeURIComponent(query)}`);
    renderRecipeGrid('searchResults', results);
    setSourceBadge(offline);
  } catch (err) {
    showToast(err.message);
  }
}

function setSourceBadge(offline) {
  const badge = document.getElementById('sourceBadge');
  if (offline) {
    badge.hidden = false;
    badge.textContent = 'Offline dataset';
  } else {
    badge.hidden = true;
  }
}

function setResultsLoading(containerId) {
  document.getElementById(containerId).innerHTML = `<div class="empty-state">Loading recipes...</div>`;
}

function renderRecipeGrid(containerId, recipes) {
  const container = document.getElementById(containerId);
  if (!recipes || recipes.length === 0) {
    container.innerHTML = `<div class="empty-state">No recipes found. Try a different search.</div>`;
    return;
  }
  container.innerHTML = recipes.map(recipeCardHtml).join('');
  container.querySelectorAll('.recipe-card').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.fav-toggle')) return; // handled separately
      openRecipeModal(card.dataset.id, recipes);
    });
  });
  container.querySelectorAll('.fav-toggle').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const card = e.target.closest('.recipe-card');
      const recipe = recipes.find((r) => r.idMeal === card.dataset.id);
      toggleFavorite(recipe, btn);
    });
  });
}

function recipeCardHtml(r) {
  const isFav = state.favorites.some((f) => f.recipeId === r.idMeal);
  const thumb = r.strMealThumb
    ? `<img src="${escapeAttr(r.strMealThumb)}" alt="${escapeAttr(r.strMeal)}">`
    : (r.emoji || '🍽️');
  return `
    <div class="recipe-card" data-id="${escapeAttr(r.idMeal)}">
      <div class="recipe-thumb">${thumb}</div>
      <div class="recipe-card-body">
        <h3>${escapeHtml(r.strMeal)}</h3>
        <div class="recipe-meta">${escapeHtml(r.strCategory || '')}${r.strArea ? ' · ' + escapeHtml(r.strArea) : ''}</div>
        <div class="recipe-card-actions">
          <button class="btn btn-ghost">View</button>
          <button class="btn ${isFav ? 'btn-accent' : 'btn-ghost'} fav-toggle">${isFav ? '♥ Saved' : '♡ Save'}</button>
        </div>
      </div>
    </div>
  `;
}

// ---------- favorites ----------
async function loadFavoritesData() {
  if (!state.user) return;
  state.favorites = await api('/api/favorites');
}

async function loadFavorites() {
  await loadFavoritesData();
  const asRecipes = state.favorites.map((f) => ({
    idMeal: f.recipeId,
    strMeal: f.recipeName,
    strMealThumb: f.recipeImage,
    strCategory: '',
    strArea: '',
    emoji: '🍽️',
  }));
  renderRecipeGrid('favoritesResults', asRecipes);
}

async function toggleFavorite(recipe, btnEl) {
  if (!state.user) {
    openAuthModal('login');
    showToast('Log in to save recipes');
    return;
  }
  const isFav = state.favorites.some((f) => f.recipeId === recipe.idMeal);
  try {
    if (isFav) {
      await api(`/api/favorites/${encodeURIComponent(recipe.idMeal)}`, { method: 'DELETE' });
      state.favorites = state.favorites.filter((f) => f.recipeId !== recipe.idMeal);
      showToast('Removed from favorites');
    } else {
      await api('/api/favorites', {
        method: 'POST',
        body: JSON.stringify({ recipeId: recipe.idMeal, recipeName: recipe.strMeal, recipeImage: recipe.strMealThumb || '' }),
      });
      state.favorites.push({ recipeId: recipe.idMeal, recipeName: recipe.strMeal, recipeImage: recipe.strMealThumb || '' });
      showToast('Saved to favorites');
    }
    if (btnEl) {
      const nowFav = !isFav;
      btnEl.textContent = nowFav ? '♥ Saved' : '♡ Save';
      btnEl.classList.toggle('btn-accent', nowFav);
      btnEl.classList.toggle('btn-ghost', !nowFav);
    }
    if (state.activeRecipe && state.activeRecipe.idMeal === recipe.idMeal) {
      renderRecipeModalActions();
    }
  } catch (err) {
    showToast(err.message);
  }
}

// ---------- recipe detail modal ----------
async function openRecipeModal(id, knownList) {
  const backdrop = document.getElementById('recipeModalBackdrop');
  const content = document.getElementById('recipeModalContent');
  content.innerHTML = `<p class="subtle">Loading...</p>`;
  backdrop.hidden = false;

  let recipe = knownList && knownList.find((r) => r.idMeal === id);
  if (!recipe || !recipe.strInstructions) {
    try {
      recipe = await api(`/api/recipes/${encodeURIComponent(id)}`);
    } catch (err) {
      content.innerHTML = `<p class="subtle">Couldn't load this recipe.</p>`;
      return;
    }
  }
  state.activeRecipe = recipe;

  const thumb = recipe.strMealThumb
    ? `<img class="modal-thumb" src="${escapeAttr(recipe.strMealThumb)}" alt="${escapeAttr(recipe.strMeal)}">`
    : `<div class="modal-thumb-emoji">${recipe.emoji || '🍽️'}</div>`;

  content.innerHTML = `
    ${thumb}
    <h2>${escapeHtml(recipe.strMeal)}</h2>
    <div class="recipe-meta">${escapeHtml(recipe.strCategory || '')}${recipe.strArea ? ' · ' + escapeHtml(recipe.strArea) : ''}</div>
    <div class="modal-actions" id="modalActions"></div>
    <h3 style="font-size:1rem;margin-bottom:8px;">Ingredients</h3>
    <ul class="ingredient-list">
      ${(recipe.ingredients || []).map((i) => `<li>${escapeHtml(i.measure)} ${escapeHtml(i.ingredient)}</li>`).join('')}
    </ul>
    <h3 style="font-size:1rem;margin-bottom:8px;">Instructions</h3>
    <p class="instructions">${escapeHtml(recipe.strInstructions || 'No instructions available.')}</p>
  `;
  renderRecipeModalActions();
}

function renderRecipeModalActions() {
  const recipe = state.activeRecipe;
  if (!recipe) return;
  const isFav = state.favorites.some((f) => f.recipeId === recipe.idMeal);
  const el = document.getElementById('modalActions');
  if (!el) return;
  el.innerHTML = `
    <button class="btn ${isFav ? 'btn-accent' : 'btn-ghost'}" id="modalFavBtn">${isFav ? '♥ Saved' : '♡ Save to favorites'}</button>
    <button class="btn btn-primary" id="modalPlanBtn">+ Add to meal plan</button>
  `;
  document.getElementById('modalFavBtn').addEventListener('click', () => toggleFavorite(recipe, document.getElementById('modalFavBtn')));
  document.getElementById('modalPlanBtn').addEventListener('click', () => openPlanModal(recipe));
}

document.getElementById('closeRecipeModal').addEventListener('click', () => {
  document.getElementById('recipeModalBackdrop').hidden = true;
  state.activeRecipe = null;
});

// ---------- add to plan modal ----------
function openPlanModal(recipe) {
  if (!state.user) {
    openAuthModal('login');
    showToast('Log in to build a meal plan');
    return;
  }
  document.getElementById('planModalRecipeName').textContent = recipe.strMeal;
  const daySelect = document.getElementById('planDaySelect');
  const mealSelect = document.getElementById('planMealSelect');
  daySelect.innerHTML = DAYS.map((d) => `<option value="${d}">${d}</option>`).join('');
  mealSelect.innerHTML = MEALS.map((m) => `<option value="${m}">${m}</option>`).join('');
  document.getElementById('planModalBackdrop').hidden = false;
  document.getElementById('confirmPlanBtn').onclick = async () => {
    try {
      await api('/api/mealplan', {
        method: 'POST',
        body: JSON.stringify({
          day: daySelect.value,
          mealType: mealSelect.value,
          recipeId: recipe.idMeal,
          recipeName: recipe.strMeal,
          recipeImage: recipe.strMealThumb || '',
        }),
      });
      showToast(`Added to ${daySelect.value} ${mealSelect.value}`);
      document.getElementById('planModalBackdrop').hidden = true;
      if (document.getElementById('view-planner').classList.contains('active')) loadPlanner();
    } catch (err) {
      showToast(err.message);
    }
  };
}
document.getElementById('closePlanModal').addEventListener('click', () => {
  document.getElementById('planModalBackdrop').hidden = true;
});

// ---------- planner ----------
async function loadPlanner() {
  state.mealplan = await api('/api/mealplan');
  const grid = document.getElementById('plannerGrid');
  grid.innerHTML = DAYS.map((day) => `
    <div class="planner-day">
      <div class="planner-day-tab">${day}</div>
      ${MEALS.map((meal) => plannerSlotHtml(day, meal)).join('')}
    </div>
  `).join('');

  grid.querySelectorAll('.planner-slot').forEach((slot) => {
    slot.addEventListener('click', async () => {
      const { day, meal } = slot.dataset;
      const entry = state.mealplan.find((p) => p.day === day && p.mealType === meal);
      if (entry) {
        if (confirm(`Remove "${entry.recipeName}" from ${day} ${meal}?`)) {
          await api(`/api/mealplan/${entry.id}`, { method: 'DELETE' });
          showToast('Removed from plan');
          loadPlanner();
        }
      } else {
        switchView('search');
        showToast('Find a recipe, then use "Add to meal plan" on its page');
      }
    });
  });
}

function plannerSlotHtml(day, meal) {
  const entry = state.mealplan.find((p) => p.day === day && p.mealType === meal);
  return `
    <div class="planner-slot" data-day="${day}" data-meal="${meal}">
      <div class="planner-slot-label">${meal}</div>
      ${entry
        ? `<div class="planner-slot-filled">${escapeHtml(entry.recipeName)}</div>`
        : `<div class="planner-slot-empty">+ Add</div>`}
    </div>
  `;
}

// ---------- shopping list ----------
document.getElementById('refreshShoppingBtn').addEventListener('click', loadShoppingList);

async function loadShoppingList() {
  const list = document.getElementById('shoppingList');
  list.innerHTML = `<li class="subtle">Loading...</li>`;
  try {
    const { items } = await api('/api/shoppinglist');
    if (!items.length) {
      list.innerHTML = `<li class="empty-state">Your plan is empty. Add recipes in Meal Plan to build a list.</li>`;
      return;
    }
    list.innerHTML = items.map((item, idx) => `
      <li class="shopping-item">
        <input type="checkbox" id="item-${idx}">
        <label for="item-${idx}" style="flex:1;">
          <div class="item-name">${escapeHtml(capitalize(item.ingredient))}</div>
          <div class="item-uses">${item.uses.map((u) => `${escapeHtml(u.measure)} for ${escapeHtml(u.recipe)}`).join(' · ')}</div>
        </label>
      </li>
    `).join('');
    list.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => cb.closest('.shopping-item').classList.toggle('checked', cb.checked));
    });
  } catch (err) {
    list.innerHTML = `<li class="subtle">${escapeHtml(err.message)}</li>`;
  }
}

// ---------- utils ----------
function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(str) { return escapeHtml(str); }
function capitalize(str) { return str.charAt(0).toUpperCase() + str.slice(1); }

// ---------- init ----------
(async function init() {
  await checkAuth();
  if (state.user) await loadFavoritesData();
  await runSearch('');
})();
