/* ============================================================
   DAILY ISLAM TRACKER — Main JavaScript
   Vanilla JS • LocalStorage • No dependencies
   ============================================================ */

'use strict';

/* ------------------------------------------------------------
   1. STORAGE KEYS & UTILITIES
   ------------------------------------------------------------ */
const KEYS = {
    USERNAME: 'dit_username',
    TRACKERS: 'dit_trackers',
    SETTINGS: 'dit_settings'
};

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

const DURATION_LABELS = {
    weekly: 'Weekly (7 days)',
    monthly: 'Monthly (1 month)',
    yearly: 'Yearly (1 year)',
    never: 'Never Ending'
};

/** Safely save data to LocalStorage. */
function save(key, data) {
    try {
        localStorage.setItem(key, JSON.stringify(data));
        return true;
    } catch (err) {
        console.error('Storage save failed:', err);
        showToast('Could not save data. Storage may be full.', 'error');
        return false;
    }
}

/** Safely load data from LocalStorage. */
function load(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        return JSON.parse(raw);
    } catch (err) {
        console.error('Storage load failed:', err);
        return fallback;
    }
}

/* ------------------------------------------------------------
   2. DATE UTILITIES (local dates, never UTC)
   ------------------------------------------------------------ */

/** Returns YYYY-MM-DD using the user's local date. */
function dateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** Parses a YYYY-MM-DD string into a local Date (no timezone shift). */
function parseDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatLongDate(date = new Date()) {
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function formatShortDate(key) {
    const d = parseDateKey(key);
    return `${d.getDate()} ${d.toLocaleString(undefined, { month: 'short' })} ${d.getFullYear()} (${DAY_NAMES[d.getDay()]})`;
}

/** Returns the Monday-based start of the week for a date. */
function startOfWeek(date = new Date()) {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const day = d.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
}

/** Adds days to a date, returns a new Date. */
function addDays(date, n) {
    const d = new Date(date);
    d.setDate(d.getDate() + n);
    return d;
}

/* ------------------------------------------------------------
   3. APPLICATION STATE
   ------------------------------------------------------------ */
const state = {
    username: '',
    trackers: [],
    currentViewDate: new Date(),
    currentTrackerId: null,
    analyticsFilter: 'today',
    historyFilter: 'all',
    clockTimer: null
};

function persistTrackers() { save(KEYS.TRACKERS, state.trackers); }
function persistUsername() { save(KEYS.USERNAME, state.username); }

/** Load all saved state from LocalStorage. */
function loadState() {
    const savedUsername = load(KEYS.USERNAME, '');
    state.username = typeof savedUsername === 'string' ? savedUsername : '';

    const savedTrackers = load(KEYS.TRACKERS, []);
    state.trackers = Array.isArray(savedTrackers) ? sanitizeTrackers(savedTrackers) : [];
}

/** Validate & repair tracker objects loaded from storage or backups. */
function sanitizeTrackers(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(t => t && typeof t === 'object' && t.id !== undefined).map(t => {
        const prayers = Array.isArray(t.prayers)
            ? t.prayers.filter(p => PRAYERS.includes(p))
            : [];
        const records = {};
        if (t.records && typeof t.records === 'object') {
            Object.keys(t.records).forEach(k => {
                if (/^\d{4}-\d{2}-\d{2}$/.test(k) && t.records[k] && typeof t.records[k] === 'object') {
                    records[k] = {};
                    PRAYERS.forEach(p => {
                        if (t.records[k][p] === true) records[k][p] = true;
                    });
                }
            });
        }
        const duration = ['weekly', 'monthly', 'yearly', 'never'].includes(t.duration) ? t.duration : 'never';
        const status = ['active', 'paused', 'stopped'].includes(t.status) ? t.status : 'active';
        return {
            id: t.id,
            name: typeof t.name === 'string' && t.name.trim() ? t.name.trim() : 'My Prayer Tracker',
            prayers: prayers.length ? prayers : PRAYERS.slice(),
            duration,
            createdAt: typeof t.createdAt === 'string' ? t.createdAt : dateKey(),
            status,
            records
        };
    });
}

/* ------------------------------------------------------------
   4. DOM HELPERS
   ------------------------------------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function showToast(message, type = 'success') {
    const toast = $('#toast');
    if (!toast) return;
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => toast.classList.remove('show'), 3000);
}

let confirmCallback = null;
function showConfirm(message, onConfirm, title = 'Confirm Action') {
    const modal = $('#confirm-modal');
    $('#confirm-title').textContent = title;
    $('#confirm-message').textContent = message;
    confirmCallback = onConfirm;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    $('#confirm-ok').focus();
}
function closeConfirm() {
    const modal = $('#confirm-modal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    confirmCallback = null;
}

/* ------------------------------------------------------------
   5. PAGE NAVIGATION
   ------------------------------------------------------------ */
function showPage(pageId) {
    $$('.page').forEach(p => p.classList.toggle('active', p.id === pageId));
    $$('.content-page').forEach(p => p.classList.toggle('active', p.id === pageId));
    $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === pageId));

    // Close mobile sidebar after navigation
    $('#sidebar').classList.remove('open');

    // Page-specific refresh
    if (pageId === 'dashboard-page') renderDashboard();
    if (pageId === 'my-trackers-page') renderMyTrackers();
    if (pageId === 'analytics-page') renderAnalytics();
    if (pageId === 'history-page') renderHistory();
    if (pageId === 'settings-page') renderSettings();
    if (pageId === 'tracker-detail-page') renderTrackerDetail();
}

function enterApp() {
    $('#main-app').style.display = 'flex';
    $$('.page').forEach(p => p.classList.remove('active'));
    $('#main-app').classList.add('active');
    updateGreeting();
    updateDateInfo();
    startClock();
    showPage('dashboard-page');
}

function logout() {
    state.currentTrackerId = null;
    state.currentViewDate = new Date();
    stopClock();
    $('#main-app').style.display = 'none';
    $('#main-app').classList.remove('active');
    $$('.page').forEach(p => p.classList.remove('active'));
    $('#welcome-page').classList.add('active');
    $('#username-input').value = '';
    $('#welcome-error').textContent = '';
    $('#username-input').classList.remove('input-error');
}

/* ------------------------------------------------------------
   6. CLOCK / GREETING / DATE
   ------------------------------------------------------------ */
function startClock() {
    stopClock();
    updateClock();
    state.clockTimer = setInterval(updateClock, 1000);
}
function stopClock() {
    if (state.clockTimer) { clearInterval(state.clockTimer); state.clockTimer = null; }
}
function updateClock() {
    const el = $('#live-clock');
    if (el) {
        el.textContent = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
}
function updateGreeting() {
    const el = $('#user-greeting');
    if (!el) return;
    const h = new Date().getHours();
    const greeting = h < 12 ? 'Good Morning' : h < 18 ? 'Good Afternoon' : 'Good Evening';
    el.textContent = `${greeting}, ${state.username}`;
}
function updateDateInfo() {
    const el = $('#date-info');
    if (el) el.textContent = `${formatLongDate()} • ${DAY_NAMES[new Date().getDay()]}`;
}

/* ------------------------------------------------------------
   7. WELCOME & LOADING
   ------------------------------------------------------------ */
function initWelcome() {
    const input = $('#username-input');
    const btn = $('#get-started-btn');
    const errorEl = $('#welcome-error');

    function submit() {
        const name = input.value.trim();
        if (!name) {
            errorEl.textContent = 'Please enter your name to continue.';
            input.classList.add('input-error');
            input.focus();
            return;
        }
        errorEl.textContent = '';
        input.classList.remove('input-error');
        state.username = name;
        persistUsername();

        // Show loading page
        $$('.page').forEach(p => p.classList.remove('active'));
        $('#loading-page').classList.add('active');

        // Navigate to dashboard after 2.5 seconds
        setTimeout(enterApp, 2500);
    }

    btn.addEventListener('click', submit);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    input.addEventListener('input', () => {
        errorEl.textContent = '';
        input.classList.remove('input-error');
    });
}

/* ------------------------------------------------------------
   8. TRACKER CREATION
   ------------------------------------------------------------ */
function openCreateModal() {
    const modal = $('#create-tracker-modal');
    $('#create-tracker-form').reset();
    $('#prayer-error').textContent = '';
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => modal.querySelector('input[name="prayers"]').focus(), 100);
}
function closeCreateModal() {
    const modal = $('#create-tracker-modal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
}

function generateTrackerName(prayers) {
    if (prayers.length === 5) return 'All Prayers Tracker';
    if (prayers.length === 1) return `${prayers[0]} Tracker`;
    return `${prayers.slice(0, 2).join(' & ')} Tracker`;
}

function handleCreateTracker(e) {
    e.preventDefault();
    const selected = $$('input[name="prayers"]:checked').map(el => el.value);
    const errorEl = $('#prayer-error');
    if (selected.length === 0) {
        errorEl.textContent = 'Please select at least one prayer.';
        return;
    }
    errorEl.textContent = '';
    const durationEl = $('input[name="duration"]:checked');
    const duration = durationEl ? durationEl.value : 'never';

    const tracker = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        name: generateTrackerName(selected),
        prayers: selected,
        duration,
        createdAt: dateKey(),
        status: 'active',
        records: {}
    };
    state.trackers.push(tracker);
    persistTrackers();
    closeCreateModal();
    showToast('Tracker created successfully!');
    renderDashboard();
}

/** Check if a tracker is still within its duration window. */
function isTrackerExpired(tracker) {
    if (tracker.duration === 'never') return false;
    if (tracker.status === 'stopped') return true;
    const created = parseDateKey(tracker.createdAt);
    if (tracker.duration === 'weekly') return new Date() > addDays(created, 7);
    if (tracker.duration === 'monthly') {
        const end = new Date(created.getFullYear(), created.getMonth() + 1, created.getDate());
        return new Date() > end;
    }
    if (tracker.duration === 'yearly') {
        const end = new Date(created.getFullYear() + 1, created.getMonth(), created.getDate());
        return new Date() > end;
    }
    return false;
}

/** Effective status shown in UI, factoring expiry. */
function effectiveStatus(tracker) {
    if (tracker.status === 'stopped') return 'stopped';
    if (tracker.status === 'paused') return 'paused';
    if (isTrackerExpired(tracker)) return 'stopped';
    return 'active';
}

/* ------------------------------------------------------------
   9. DASHBOARD RENDER
   ------------------------------------------------------------ */
function prayerTagsHTML(prayers) {
    return `<div class="prayer-tags">${prayers.map(p => `<span class="prayer-tag">${p}</span>`).join('')}</div>`;
}

function getTrackerProgress(tracker, key = dateKey()) {
    const rec = tracker.records[key] || {};
    const completed = tracker.prayers.filter(p => rec[p] === true).length;
    const total = tracker.prayers.length;
    return { completed, total, percent: total ? Math.round((completed / total) * 100) : 0 };
}

function renderDashboard() {
    const grid = $('#trackers-grid');
    if (!grid) return;

    if (state.trackers.length === 0) {
        grid.innerHTML = `
            <div class="empty-state">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 5v14M5 12h14"/><rect x="3" y="3" width="18" height="18" rx="3"/></svg>
                <h3>No trackers yet</h3>
                <p>Click the + button above to create your first prayer tracker.</p>
            </div>`;
        return;
    }

    grid.innerHTML = state.trackers.map(t => {
        const status = effectiveStatus(t);
        const prog = getTrackerProgress(t);
        return `
            <div class="tracker-card" data-id="${t.id}" tabindex="0" role="button" aria-label="Open ${escapeHTML(t.name)}">
                <h3>${escapeHTML(t.name)}</h3>
                ${prayerTagsHTML(t.prayers)}
                <div class="meta-row"><span>Duration</span><strong>${DURATION_LABELS[t.duration]}</strong></div>
                <div class="meta-row"><span>Status</span><span class="status-badge status-${status}">${status}</span></div>
                <div class="progress-bar"><div class="progress-fill" style="width:${prog.percent}%"></div></div>
                <div class="progress-label">Today: ${prog.completed}/${prog.total} prayers (${prog.percent}%)</div>
                <button class="view-btn" data-id="${t.id}">View Tracker</button>
            </div>`;
    }).join('');

    $$('.tracker-card, .view-btn', grid).forEach(el => {
        el.addEventListener('click', e => {
            e.stopPropagation();
            openTrackerDetail(Number(el.dataset.id));
        });
    });
    $$('.tracker-card', grid).forEach(card => {
        card.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTrackerDetail(Number(card.dataset.id)); }
        });
    });
}

function escapeHTML(str) {
    return String(str).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/* ------------------------------------------------------------
   10. TRACKER DETAIL / DAILY CHECKLIST
   ------------------------------------------------------------ */
function openTrackerDetail(id) {
    const tracker = state.trackers.find(t => t.id === id);
    if (!tracker) return;
    state.currentTrackerId = id;
    state.currentViewDate = new Date();
    $('#detail-title').textContent = `${tracker.name} — Daily Checklist`;
    showPage('tracker-detail-page');
}

function renderTrackerDetail() {
    const tracker = state.trackers.find(t => t.id === state.currentTrackerId);
    const checklist = $('#daily-checklist');
    const progressBox = $('#detail-progress');
    if (!tracker || !checklist || !progressBox) return;

    const key = dateKey(state.currentViewDate);
    const isToday = key === dateKey();
    const isFuture = parseDateKey(key) > new Date(new Date().setHours(23, 59, 59, 999));

    $('#detail-date').textContent = `${formatLongDate(state.currentViewDate)} • ${DAY_NAMES[state.currentViewDate.getDay()]}${isToday ? ' (Today)' : ''}`;

    const banner = isToday ? '' : `<div class="viewing-history-banner">${isFuture ? 'Future date — prayers cannot be marked yet.' : 'Viewing a previous date.'}</div>`;

    const rec = tracker.records[key] || {};
    let items = '<div class="checklist-heading">Today\'s Prayer Tracker</div>';
    tracker.prayers.forEach(p => {
        const checked = rec[p] === true;
        items += `
            <label class="checklist-item${checked ? ' checked' : ''}">
                <input type="checkbox" class="prayer-checkbox" data-prayer="${p}" ${checked ? 'checked' : ''} ${isFuture ? 'disabled' : ''}>
                <span class="prayer-name">${p}</span>
                <span class="prayer-status">${checked ? 'Completed ✓' : isFuture ? 'Upcoming' : 'Not completed'}</span>
            </label>`;
    });
    if (!tracker.prayers.length) items += '<p style="color:var(--grey)">No prayers configured for this tracker.</p>';
    checklist.innerHTML = banner + items;

    const prog = getTrackerProgress(tracker, key);
    progressBox.innerHTML = `
        <div class="progress-bar"><div class="progress-fill" style="width:${prog.percent}%"></div></div>
        <div class="detail-progress-stats">
            <span>Completed: <strong>${prog.completed}</strong></span>
            <span>Pending: <strong>${prog.total - prog.completed}</strong></span>
            <span>Completion: <strong>${prog.percent}%</strong></span>
        </div>`;

    $$('.prayer-checkbox', checklist).forEach(cb => {
        cb.addEventListener('change', () => {
            if (!tracker.records[key]) tracker.records[key] = {};
            if (cb.checked) tracker.records[key][cb.dataset.prayer] = true;
            else delete tracker.records[key][cb.dataset.prayer];
            // Remove empty day records so they don't clutter history
            if (Object.keys(tracker.records[key]).length === 0) delete tracker.records[key];
            persistTrackers();
            renderTrackerDetail();
            updateGreeting();
        });
    });
}

function changeViewDate(delta) {
    state.currentViewDate = addDays(state.currentViewDate, delta);
    renderTrackerDetail();
}
function goToToday() {
    state.currentViewDate = new Date();
    renderTrackerDetail();
}

/* ------------------------------------------------------------
   11. ANALYTICS
   ------------------------------------------------------------ */
function getRecordsInRange(filter, customStart, customEnd) {
    const today = dateKey();
    const start = startOfWeek();
    let startDate, endDate;

    if (filter === 'today') { startDate = today; endDate = today; }
    else if (filter === 'week') { startDate = dateKey(start); endDate = today; }
    else if (filter === 'month') { startDate = dateKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1)); endDate = today; }
    else if (filter === 'year') { startDate = dateKey(new Date(new Date().getFullYear(), 0, 1)); endDate = today; }
    else if (filter === 'custom') { startDate = customStart; endDate = customEnd; }
    else { startDate = '0000-01-01'; endDate = '9999-12-31'; }

    return state.trackers.filter(t => effectiveStatus(t) !== 'stopped' || true).flatMap(t =>
        Object.keys(t.records)
            .filter(k => k >= startDate && k <= endDate)
            .map(k => ({ tracker: t, date: k, rec: t.records[k] }))
    );
}

function computeAnalytics(filter = state.analyticsFilter, customStart = null, customEnd = null) {
    const entries = getRecordsInRange(filter, customStart, customEnd);
    const todayKey = dateKey();

    let completed = 0, pending = 0, missed = 0;
    const byPrayer = {};
    PRAYERS.forEach(p => byPrayer[p] = { completed: 0, pending: 0, missed: 0 });
    const byDate = {};

    // Count only actual saved data — never fabricate
    entries.forEach(({ tracker, date, rec }) => {
        if (!byDate[date]) byDate[date] = { completed: 0, total: 0 };
        tracker.prayers.forEach(p => {
            if (p in rec) {
                if (rec[p] === true) {
                    completed++; byPrayer[p].completed++; byDate[date].completed++;
                } else {
                    // A saved "pending" entry (unchecked but recorded)
                    pending++; byPrayer[p].pending++;
                }
                byDate[date].total++;
            }
        });
    });

    // Pending = active trackers' selected prayers for today with no saved record
    state.trackers.forEach(t => {
        if (effectiveStatus(t) !== 'active') return;
        const rec = t.records[todayKey] || {};
        if ((filter === 'today' || filter === 'week' || filter === 'month' || filter === 'year' || filter === 'all')) {
            t.prayers.forEach(p => {
                if (!(p in rec)) { pending++; byPrayer[p].pending++; }
            });
        }
    });

    // Missed = dates before today with a saved day record but prayer missing
    // We only count days that have at least one record for that tracker
    entries.forEach(({ tracker, date, rec }) => {
        if (date >= todayKey) return; // never count today or future as missed
        tracker.prayers.forEach(p => {
            if (!(p in rec)) { missed++; byPrayer[p].missed++; }
        });
    });

    // Streaks based on days that have at least one completion
    const allDates = new Set();
    state.trackers.forEach(t => Object.keys(t.records).forEach(k => {
        if (Object.values(t.records[k]).some(v => v === true)) allDates.add(k);
    }));
    const sortedDates = Array.from(allDates).sort();

    let currentStreak = 0, bestStreak = 0, temp = 0;
    let prev = null;
    sortedDates.forEach(k => {
        const d = parseDateKey(k);
        if (prev && dateKey(addDays(prev, 1)) === k) temp++;
        else temp = 1;
        prev = d;
        bestStreak = Math.max(bestStreak, temp);
    });
    // Current streak counts back from today or yesterday
    const todayCheck = new Set(sortedDates);
    let cursor = new Date();
    if (!todayCheck.has(dateKey(cursor))) cursor = addDays(cursor, -1);
    while (todayCheck.has(dateKey(cursor))) {
        currentStreak++;
        cursor = addDays(cursor, -1);
    }

    const totalTrackedDays = allDates.size;
    const totalPossible = completed + pending + missed;
    const overallPercent = totalPossible ? Math.round((completed / totalPossible) * 100) : 0;

    // Period percentages
    function percentForRange(startKey, endKey) {
        let c = 0, tot = 0;
        state.trackers.forEach(t => {
            Object.keys(t.records).forEach(k => {
                if (k >= startKey && k <= endKey) {
                    t.prayers.forEach(p => {
                        if (p in t.records[k]) { tot++; if (t.records[k][p] === true) c++; }
                    });
                }
            });
        });
        return tot ? Math.round((c / tot) * 100) : 0;
    }
    const dailyPct = percentForRange(todayKey, todayKey);
    const weeklyPct = percentForRange(dateKey(startOfWeek()), todayKey);
    const monthlyPct = percentForRange(dateKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), todayKey);
    const yearlyPct = percentForRange(dateKey(new Date(new Date().getFullYear(), 0, 1)), todayKey);

    return { completed, pending, missed, overallPercent, dailyPct, weeklyPct, monthlyPct, yearlyPct,
             currentStreak, bestStreak, totalTrackedDays, byPrayer, byDate };
}

function renderAnalytics() {
    const filter = state.analyticsFilter;
    let customStart = null, customEnd = null;
    if (filter === 'custom') {
        customStart = $('#analytics-start').value;
        customEnd = $('#analytics-end').value;
        if (!customStart || !customEnd) {
            $('#summary-stats').innerHTML = '<p style="color:var(--grey)">Please select both start and end dates.</p>';
            return;
        }
    }
    const s = computeAnalytics(filter, customStart, customEnd);

    $('#summary-stats').innerHTML = `
        <div class="stat-card completed"><div class="stat-value">${s.completed}</div><div class="stat-label">Completed</div></div>
        <div class="stat-card pending"><div class="stat-value">${s.pending}</div><div class="stat-label">Pending</div></div>
        <div class="stat-card missed"><div class="stat-value">${s.missed}</div><div class="stat-label">Missed</div></div>
        <div class="stat-card"><div class="stat-value">${s.overallPercent}%</div><div class="stat-label">Overall Completion</div></div>
        <div class="stat-card"><div class="stat-value">${s.dailyPct}%</div><div class="stat-label">Daily</div></div>
        <div class="stat-card"><div class="stat-value">${s.weeklyPct}%</div><div class="stat-label">Weekly</div></div>
        <div class="stat-card"><div class="stat-value">${s.monthlyPct}%</div><div class="stat-label">Monthly</div></div>
        <div class="stat-card"><div class="stat-value">${s.yearlyPct}%</div><div class="stat-label">Yearly</div></div>
        <div class="stat-card streak"><div class="stat-value">${s.currentStreak}</div><div class="stat-label">Current Streak</div></div>
        <div class="stat-card streak"><div class="stat-value">${s.bestStreak}</div><div class="stat-label">Best Streak</div></div>
        <div class="stat-card"><div class="stat-value">${s.totalTrackedDays}</div><div class="stat-label">Tracked Days</div></div>
    `;

    $('#prayer-stats').innerHTML = PRAYERS.map(p => {
        const ps = s.byPrayer[p];
        return `
            <div class="prayer-stat-card">
                <h4>${p}</h4>
                <div class="prayer-stat-row"><span>Completed</span><span class="val-complete">${ps.completed}</span></div>
                <div class="prayer-stat-row"><span>Pending</span><span class="val-pending">${ps.pending}</span></div>
                <div class="prayer-stat-row"><span>Missed</span><span class="val-missed">${ps.missed}</span></div>
            </div>`;
    }).join('');

    renderCharts(s);
}

function renderCharts(s) {
    const container = $('#charts-container');
    if (!container) return;

    // Build day-based data from actual records
    const daily = Object.entries(s.byDate).sort((a, b) => a[0].localeCompare(b[0])).slice(-14);
    const weekly = buildPeriodData('week');
    const monthly = buildPeriodData('month');
    const yearly = buildPeriodData('year');

    container.innerHTML = `
        <div class="chart-card">
            <h4>Daily Completion (last 14 active days)</h4>
            ${daily.length ? barChartHTML(daily.map(([k, v]) => ({ label: k.slice(5), value: v.total ? Math.round(v.completed / v.total * 100) : 0 }))) : chartEmptyHTML()}
        </div>
        <div class="chart-card">
            <h4>Weekly Performance</h4>
            ${weekly.length ? barChartHTML(weekly) : chartEmptyHTML()}
        </div>
        <div class="chart-card">
            <h4>Monthly Performance</h4>
            ${monthly.length ? barChartHTML(monthly) : chartEmptyHTML()}
        </div>
        <div class="chart-card">
            <h4>Yearly Performance</h4>
            ${yearly.length ? barChartHTML(yearly) : chartEmptyHTML()}
        </div>
        <div class="chart-card">
            <h4>Prayer-wise Completion</h4>
            ${barChartHTML(PRAYERS.map(p => ({ label: p, value: s.byPrayer[p].completed })))}
        </div>
    `;
}

function chartEmptyHTML() {
    return '<div class="chart-empty">No data yet. Start tracking to see charts.</div>';
}

function barChartHTML(data) {
    const max = Math.max(1, ...data.map(d => d.value));
    const bars = data.map(d => {
        const h = Math.max(2, Math.round((d.value / max) * 90));
        return `<div class="chart-bar" style="height:${h}%" title="${escapeHTML(d.label)}: ${d.value}"><span class="chart-bar-label">${escapeHTML(String(d.label))}</span></div>`;
    }).join('');
    return `<div class="chart-bars">${bars}</div><div class="chart-legend"><span><span class="legend-dot" style="background:var(--emerald)"></span>Completion % / Count</span></div>`;
}

function buildPeriodData(type) {
    const buckets = {};
    state.trackers.forEach(t => {
        Object.keys(t.records).forEach(k => {
            const d = parseDateKey(k);
            let key;
            if (type === 'week') {
                const sw = startOfWeek(d);
                key = `W${dateKey(sw)}`;
            } else if (type === 'month') key = k.slice(0, 7);
            else key = k.slice(0, 4);
            if (!buckets[key]) buckets[key] = { c: 0, t: 0 };
            t.prayers.forEach(p => {
                if (p in t.records[k]) { buckets[key].t++; if (t.records[k][p] === true) buckets[key].c++; }
            });
        });
    });
    return Object.entries(buckets).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => ({
        label: type === 'week' ? k.slice(5) : k,
        value: v.t ? Math.round(v.c / v.t * 100) : 0
    })).slice(-12);
}

/* ------------------------------------------------------------
   12. HISTORY
   ------------------------------------------------------------ */
function renderHistory() {
    const list = $('#history-list');
    if (!list) return;

    const todayKey = dateKey();
    const dateFilterVal = $('#history-date-filter').value;
    let filtered = [];

    // Gather all day records from all trackers
    state.trackers.forEach(t => {
        Object.keys(t.records).forEach(k => {
            if (dateFilterVal && k !== dateFilterVal) return; // exact date filter
            if (state.historyFilter !== 'all' && !inPeriod(k, state.historyFilter)) return;
            filtered.push({ tracker: t, date: k, rec: t.records[k] });
        });
    });

    // Group by date
    const grouped = {};
    filtered.forEach(e => {
        if (!grouped[e.date]) grouped[e.date] = [];
        grouped[e.date].push(e);
    });

    const keys = Object.keys(grouped).sort((a, b) => b.localeCompare(a));
    if (keys.length === 0) {
        list.innerHTML = '<div class="empty-state"><p>No history records found for this filter.</p></div>';
        return;
    }

    list.innerHTML = keys.map(k => {
        const entries = grouped[k];
        let completed = 0, pending = 0, total = 0;
        const prayerNames = new Set();
        const trackerNames = new Set();
        entries.forEach(({ tracker, rec }) => {
            trackerNames.add(tracker.name);
            tracker.prayers.forEach(p => {
                if (p in rec) {
                    total++;
                    prayerNames.add(p);
                    if (rec[p] === true) completed++; else pending++;
                }
            });
        });
        const pct = total ? Math.round(completed / total * 100) : 0;
        return `
            <div class="history-item">
                <div class="history-item-header">
                    <div><span class="history-date">${formatShortDate(k)}</span>${k === todayKey ? ' <span class="prayer-tag">Today</span>' : ''}</div>
                    <span class="history-tracker">${escapeHTML(Array.from(trackerNames).join(', '))}</span>
                </div>
                <div class="history-details">
                    <span class="history-completed">Completed: ${completed}</span>
                    <span class="history-pending">Pending: ${pending}</span>
                    <span class="history-prayers">Prayers: ${Array.from(prayerNames).join(', ') || '—'}</span>
                    <span class="history-percent">${pct}%</span>
                </div>
            </div>`;
    }).join('');
}

function inPeriod(key, filter) {
    const today = new Date();
    const k = parseDateKey(key);
    if (filter === 'week') return key >= dateKey(startOfWeek()) && key <= dateKey(today);
    if (filter === 'month') return k.getFullYear() === today.getFullYear() && k.getMonth() === today.getMonth();
    if (filter === 'year') return k.getFullYear() === today.getFullYear();
    return true;
}

/* ------------------------------------------------------------
   13. MY TRACKERS & SETTINGS MANAGMENT
   ------------------------------------------------------------ */
function renderMyTrackers() {
    const list = $('#trackers-list');
    if (!list) return;
    if (state.trackers.length === 0) {
        list.innerHTML = '<div class="empty-state"><p>No trackers yet. Create one from the Dashboard.</p></div>';
        return;
    }
    list.innerHTML = state.trackers.map(t => {
        const status = effectiveStatus(t);
        const prog = getTrackerProgress(t);
        let actions = `<button class="mini-btn view" data-action="view" data-id="${t.id}">View Details</button>`;
        if (status === 'active') actions += `<button class="mini-btn pause" data-action="pause" data-id="${t.id}">Pause</button>`;
        if (status === 'paused') actions += `<button class="mini-btn resume" data-action="resume" data-id="${t.id}">Resume</button>`;
        if (status !== 'stopped') actions += `<button class="mini-btn stop" data-action="stop" data-id="${t.id}">Stop</button>`;
        actions += `<button class="mini-btn delete" data-action="delete" data-id="${t.id}">Delete</button>`;
        return `
            <div class="my-tracker-item">
                <div class="my-tracker-top">
                    <div class="my-tracker-info">
                        <h3>${escapeHTML(t.name)}</h3>
                        ${prayerTagsHTML(t.prayers)}
                        <div class="my-tracker-details">
                            <span>Created: ${t.createdAt}</span>
                            <span>Duration: ${DURATION_LABELS[t.duration]}</span>
                            <span class="status-badge status-${status}">${status}</span>
                            <span>Completion: ${prog.percent}%</span>
                        </div>
                    </div>
                </div>
                <div class="my-tracker-actions">${actions}</div>
            </div>`;
    }).join('');

    $$('.mini-btn', list).forEach(btn => btn.addEventListener('click', () => handleTrackerAction(btn.dataset.action, Number(btn.dataset.id))));
}

function handleTrackerAction(action, id) {
    const t = state.trackers.find(x => x.id === id);
    if (!t) return;
    if (action === 'view') { openTrackerDetail(id); return; }
    if (action === 'pause') {
        t.status = 'paused'; persistTrackers(); showToast(`${t.name} paused.`);
    } else if (action === 'resume') {
        t.status = 'active'; persistTrackers(); showToast(`${t.name} resumed.`);
    } else if (action === 'stop') {
        showConfirm(`Stop "${t.name}"? Historical records will be preserved.`, () => {
            t.status = 'stopped'; persistTrackers(); showToast(`${t.name} stopped.`); refreshCurrentPage();
        }, 'Stop Tracker');
        return;
    } else if (action === 'delete') {
        showConfirm(`Delete "${t.name}" and ALL its prayer records? This cannot be undone.`, () => {
            state.trackers = state.trackers.filter(x => x.id !== id);
            if (state.currentTrackerId === id) state.currentTrackerId = null;
            persistTrackers(); showToast('Tracker deleted.'); refreshCurrentPage();
        }, 'Delete Tracker');
        return;
    }
    refreshCurrentPage();
}

function refreshCurrentPage() {
    const active = $('.content-page.active');
    if (active) showPage(active.id);
    else renderDashboard();
}

function renderSettings() {
    $('#current-username').textContent = state.username;
    $('#username-edit-form').style.display = 'none';
    $('#new-username-input').value = '';

    const list = $('#settings-trackers-list');
    if (!list) return;
    if (state.trackers.length === 0) {
        list.innerHTML = '<p style="color:var(--grey)">No trackers found.</p>';
        return;
    }
    list.innerHTML = state.trackers.map(t => {
        const status = effectiveStatus(t);
        let controls = '';
        if (status === 'active') controls += `<button class="mini-btn pause" data-action="pause" data-id="${t.id}">Pause</button>`;
        if (status === 'paused') controls += `<button class="mini-btn resume" data-action="resume" data-id="${t.id}">Resume</button>`;
        if (status !== 'stopped') controls += `<button class="mini-btn stop" data-action="stop" data-id="${t.id}">Stop</button>`;
        controls += `<button class="mini-btn delete" data-action="delete" data-id="${t.id}">Delete</button>`;
        return `
            <div class="settings-tracker-row">
                <span class="st-name">${escapeHTML(t.name)} <span class="status-badge status-${status}">${status}</span></span>
                <span class="my-tracker-actions">${controls}</span>
            </div>`;
    }).join('');
    $$('.mini-btn', list).forEach(btn => btn.addEventListener('click', () => handleTrackerAction(btn.dataset.action, Number(btn.dataset.id))));
}

/* ------------------------------------------------------------
   14. BACKUP / EXPORT / IMPORT
   ------------------------------------------------------------ */
function exportJSON() {
    const backup = {
        app: 'Daily Islam Tracker',
        version: 1,
        exportedAt: new Date().toISOString(),
        username: state.username,
        trackers: state.trackers
    };
    downloadFile(JSON.stringify(backup, null, 2), `dit-backup-${dateKey()}.json`, 'application/json');
    showToast('JSON backup exported.');
}

function downloadFile(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importJSON(file) {
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const data = JSON.parse(reader.result);
            if (!data || !Array.isArray(data.trackers)) throw new Error('Invalid backup structure');
            const clean = sanitizeTrackers(data.trackers);
            showConfirm(
                `Replace all current data with ${clean.length} tracker(s) from this backup? Your existing records will be overwritten.`,
                () => {
                    state.trackers = clean;
                    if (typeof data.username === 'string' && data.username.trim()) {
                        state.username = data.username.trim();
                        persistUsername();
                    }
                    persistTrackers();
                    showToast('Backup imported successfully.');
                    refreshCurrentPage();
                },
                'Confirm Import'
            );
        } catch (err) {
            console.error(err);
            showToast('Invalid backup file. Nothing was changed.', 'error');
        }
    };
    reader.onerror = () => showToast('Could not read the file.', 'error');
    reader.readAsText(file);
}

function exportCSV() {
    const rows = [['Date', 'Tracker', 'Prayer', 'Status']];
    state.trackers.forEach(t => {
        Object.keys(t.records).sort().forEach(k => {
            t.prayers.forEach(p => {
                if (p in t.records[k]) rows.push([k, t.name, p, t.records[k][p] === true ? 'Completed' : 'Pending']);
            });
        });
    });
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    downloadFile('\uFEFF' + csv, `dit-history-${dateKey()}.csv`, 'text/csv;charset=utf-8;');
    showToast('CSV history exported.');
}

/* ------------------------------------------------------------
   15. EVENT WIRING
   ------------------------------------------------------------ */
function bindEvents() {
    // Navigation
    $$('.nav-item').forEach(item => item.addEventListener('click', e => { e.preventDefault(); showPage(item.dataset.page); }));

    // Mobile menu
    $('#mobile-menu-btn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

    // Back buttons
    $$('[data-back]').forEach(btn => btn.addEventListener('click', () => showPage(btn.dataset.back)));

    // Logout
    $('#logout-btn').addEventListener('click', logout);

    // Create tracker modal
    $('#plus-btn').addEventListener('click', openCreateModal);
    $('.modal-close').addEventListener('click', closeCreateModal);
    $('.modal-overlay').addEventListener('click', closeCreateModal);
    $('#create-tracker-form').addEventListener('submit', handleCreateTracker);

    // Confirm modal
    $('#confirm-cancel').addEventListener('click', closeConfirm);
    $('#confirm-ok').addEventListener('click', () => {
        const cb = confirmCallback;
        closeConfirm();
        if (cb) cb();
    });

    // Tracker detail date navigation
    $('#prev-date-btn').addEventListener('click', () => changeViewDate(-1));
    $('#next-date-btn').addEventListener('click', () => changeViewDate(1));
    $('#today-btn').addEventListener('click', goToToday);

    // Analytics filters
    $$('#analytics-filters .filter-btn').forEach(btn => btn.addEventListener('click', () => {
        state.analyticsFilter = btn.dataset.filter;
        $$('#analytics-filters .filter-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderAnalytics();
    }));
    $('#apply-custom-filter').addEventListener('click', () => {
        state.analyticsFilter = 'custom';
        $$('#analytics-filters .filter-btn').forEach(b => b.classList.remove('active'));
        renderAnalytics();
    });

    // History filters
    $$('#history-filters .filter-btn').forEach(btn => btn.addEventListener('click', () => {
        state.historyFilter = btn.dataset.filter;
        $('#history-date-filter').value = '';
        $$('#history-filters .filter-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderHistory();
    }));
    $('#history-date-filter').addEventListener('change', renderHistory);

    // Settings - username
    $('#edit-username-btn').addEventListener('click', () => {
        $('#current-username').style.display = 'none';
        $('#edit-username-btn').style.display = 'none';
        $('#username-edit-form').style.display = 'flex';
        $('#new-username-input').value = state.username;
        $('#new-username-input').focus();
    });
    $('#save-username-btn').addEventListener('click', () => {
        const v = $('#new-username-input').value.trim();
        if (!v) { showToast('Name cannot be empty.', 'error'); return; }
        state.username = v;
        persistUsername();
        updateGreeting();
        renderSettings();
        showToast('Username updated.');
    });
    $('#cancel-username-btn').addEventListener('click', renderSettings);

    // Backup buttons
    $('#export-json-btn').addEventListener('click', exportJSON);
    $('#export-csv-btn').addEventListener('click', exportCSV);
    $('#import-json-btn').addEventListener('click', () => $('#import-file-input').click());
    $('#import-file-input').addEventListener('change', e => {
        if (e.target.files[0]) importJSON(e.target.files[0]);
        e.target.value = '';
    });

    // Keyboard: Escape closes modals
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') { closeCreateModal(); closeConfirm(); $('#sidebar').classList.remove('open'); }
    });

    // Midnight rollover: refresh clock date and dashboard progress
    setInterval(() => {
        const now = new Date();
        if (now.getHours() === 0 && now.getMinutes() === 0 && now.getSeconds() === 0) {
            updateDateInfo(); updateGreeting(); refreshCurrentPage();
        }
    }, 60000);
}

/* ------------------------------------------------------------
   16. INITIALIZATION
   ------------------------------------------------------------ */
document.addEventListener('DOMContentLoaded', () => {
    loadState();
    bindEvents();

    // Auto-login if username is remembered
    if (state.username) {
        enterApp();
    } else {
        initWelcome();
    }
});
