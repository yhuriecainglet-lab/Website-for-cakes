/* ===== Kookielicious Cakes by Lykz - Admin Dashboard (Supabase) =====
   Lives inside index.html. The browser never leaves this page.
   Login: username "Lyka" (case-insensitive) + password set in Supabase Auth.
   Supabase is the single source of truth for gallery and orders.
*/
'use strict';

const ADMIN_TITLE = 'Admin | Kookielicious Cakes';
const ORIGINAL_TITLE = document.title;
const GALLERY_CATEGORIES = ['birthday', 'kids', 'christening', 'cupcakes', 'elegant'];
const ORDER_CAKE_TYPES = ['Birthday Cake', 'Kids Theme Cake', 'Christening Set', 'Cupcakes', 'Other'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MAX_IMAGE_MB = 10;
const MAX_IMAGE_WIDTH = 1400;
const IMAGE_QUALITY = 0.85;
const TOAST_MS = 4000;
const LOCKOUT_MS = 30 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const ZERO_UUID = '00000000-0000-0000-0000-000000000000';

/* ===== ELEMENTS ===== */
const adminApp = document.getElementById('admin-app');
const loginPage = document.getElementById('dashLoginPage');
const shell = document.getElementById('dashShell');
const loginContainer = document.getElementById('dashLoginFormContainer');
const sidebar = document.getElementById('dashSidebar');
const overlay = document.getElementById('dashOverlay');
const menuToggle = document.getElementById('dashMenuToggle');
const navItems = document.querySelectorAll('.dash-nav-item');
const pages = document.querySelectorAll('.dash-page');
const topbarUser = document.getElementById('dashTopbarUser');
const logoutBtn = document.getElementById('dashNavLogout');
const dashNavBack = document.getElementById('dashNavBack');

/* ===== STATE ===== */
let orderSearch = '';
let orderStatusFilter = '';
let sortDir = 'asc';
let confirmCallback = null;
let confirmRequireText = null;
let editingGalleryId = null;
let galleryNewFile = null;
let galleryOldStoragePath = null;
let autoRefreshTimer = null;
let galleryData = [];
let ordersData = [];
let gallerySortable = null;
let failedAttempts = 0;
let lockUntil = 0;
let lockTimer = null;

/* ===== HELPERS ===== */
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text === null || text === undefined ? '' : text;
    return div.innerHTML;
}

function badgeClass(status) {
    return String(status || '').toLowerCase().replace(/\s+/g, '-');
}

function formatDate(iso) {
    if (!iso) return '';
    const parts = String(iso).split('-');
    if (parts.length !== 3) return '';
    const y = Number(parts[0]);
    const m = Number(parts[1]);
    const d = Number(parts[2]);
    if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return '';
    if (m < 1 || m > 12 || d < 1 || d > 31) return '';
    return MONTH_NAMES[m - 1] + ' ' + d + ', ' + y;
}

function formatPeso(value) {
    return Number(value || 0).toLocaleString('en-PH', { style: 'currency', currency: 'PHP' });
}

function orderNoDisplay(orderNo) {
    return 'KC-' + String(orderNo || 0).padStart(4, '0');
}

function localTodayYMD() {
    const now = new Date();
    return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

function addDaysYMD(ymd, days) {
    const parts = ymd.split('-').map(Number);
    const date = new Date(parts[0], parts[1] - 1, parts[2] + days);
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

function setBtnLoading(btn, loading, label) {
    if (!btn) return;
    if (loading) {
        btn.disabled = true;
        btn.dataset.origText = btn.textContent;
        btn.textContent = label;
    } else {
        btn.disabled = false;
        if (btn.dataset.origText !== undefined) {
            btn.textContent = btn.dataset.origText;
            delete btn.dataset.origText;
        }
    }
}

function showToast(message, type = 'success') {
    const container = document.getElementById('dashToastContainer');
    const el = document.createElement('div');
    el.className = 'dash-toast ' + type;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), TOAST_MS);
}

function openModal(modal) { modal.classList.remove('hidden'); }
function closeModal(modal) { modal.classList.add('hidden'); }

function checkWriteResult(result) {
    if (result.error) throw result.error;
    if (!result.data || result.data.length === 0) throw new Error('Not saved: item not found or no permission');
    return result.data[0];
}

/* ===== AUTH ===== */
function renderLogin() {
    loginContainer.innerHTML = `
        <form id="dashLoginForm">
            <h2>Admin Login</h2>
            <p>Sign in to manage your cake business.</p>
            <div class="dash-form-group">
                <label for="dashLoginUser">Username</label>
                <input type="text" id="dashLoginUser" required autocomplete="username">
            </div>
            <div class="dash-form-group">
                <label for="dashLoginPass">Password</label>
                <input type="password" id="dashLoginPass" required autocomplete="current-password">
            </div>
            <p class="dash-error" id="dashLoginError"></p>
            <button type="submit" class="dash-btn dash-btn-primary" id="dashLoginBtn" style="width:100%">Sign in</button>
        </form>
    `;
    document.getElementById('dashLoginForm').addEventListener('submit', handleLogin);
}

function recordFailedAttempt() {
    failedAttempts++;
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
        lockUntil = Date.now() + LOCKOUT_MS;
        const form = document.getElementById('dashLoginForm');
        if (form) {
            for (const el of form.elements) el.disabled = true;
        }
        showToast('Too many attempts. Try again in 30 seconds.', 'error');
        if (lockTimer) clearTimeout(lockTimer);
        lockTimer = setTimeout(() => {
            lockUntil = 0;
            failedAttempts = 0;
            const form = document.getElementById('dashLoginForm');
            if (form) {
                for (const el of form.elements) el.disabled = false;
            }
        }, LOCKOUT_MS);
    }
}

async function handleLogin(e) {
    e.preventDefault();
    if (Date.now() < lockUntil) {
        showToast('Too many attempts. Try again in 30 seconds.', 'error');
        return;
    }
    const username = document.getElementById('dashLoginUser').value.trim();
    const password = document.getElementById('dashLoginPass').value;
    const errorEl = document.getElementById('dashLoginError');
    const btn = document.getElementById('dashLoginBtn');
    errorEl.style.display = 'none';

    if (username.toLowerCase() !== ADMIN_USERNAME) {
        recordFailedAttempt();
        errorEl.textContent = 'Incorrect username or password';
        errorEl.style.display = 'block';
        return;
    }

    setBtnLoading(btn, true, 'Signing in...');
    try {
        const { error } = await sb.auth.signInWithPassword({ email: ADMIN_LOGIN_EMAIL, password });
        if (error) throw error;
        failedAttempts = 0;
        lockUntil = 0;
    } catch (err) {
        console.warn('Login error:', err.message);
        recordFailedAttempt();
        errorEl.textContent = 'Incorrect username or password';
        errorEl.style.display = 'block';
    } finally {
        setBtnLoading(btn, false, 'Sign in');
    }
}

function setState(state) {
    adminApp.dataset.state = state;
}

function setAuthUI(authenticated, user) {
    stopAutoRefresh();
    if (authenticated) {
        setState('app');
        shell.hidden = false;
        loginPage.hidden = true;
        topbarUser.textContent = user ? (user.email || '') : '';
        showPage('overview');
    } else {
        setState('login');
        shell.hidden = true;
        loginPage.hidden = false;
        renderLogin();
    }
}

function openDashboardView() {
    document.body.classList.add('dash-open');
    adminApp.hidden = false;
    window.scrollTo(0, 0);
    document.title = ADMIN_TITLE;
    setState('loading');
    sb.auth.getSession().then(({ data: { session } }) => {
        setAuthUI(!!session, session ? session.user : null);
    }).catch((err) => {
        console.warn(err.message);
        setAuthUI(false, null);
    });
}

function closeDashboardView() {
    stopAutoRefresh();
    document.body.classList.remove('dash-open');
    adminApp.hidden = true;
    document.title = ORIGINAL_TITLE;
}

function goToPublicSite() {
    history.replaceState(null, document.title, location.pathname + location.search);
    closeDashboardView();
}

function handleHashChange() {
    if (location.hash === '#admin') {
        openDashboardView();
    } else if (document.body.classList.contains('dash-open')) {
        closeDashboardView();
    }
}

/* ===== PAGES ===== */
function showPage(pageId) {
    pages.forEach((page) => {
        page.classList.remove('dash-page-active');
        page.hidden = true;
    });
    const target = document.getElementById(
        'dashPage' + pageId.charAt(0).toUpperCase() + pageId.slice(1)
    );
    if (target) {
        target.hidden = false;
        target.classList.add('dash-page-active');
    }
    navItems.forEach((item) => {
        item.classList.toggle('dash-nav-active', item.dataset.page === pageId);
    });
    const main = document.getElementById('dashMain');
    if (main) main.scrollTop = 0;
    renderCurrentPage();
    startAutoRefreshIfNeeded(pageId);
    closeSidebar();
}

function initNav() {
    navItems.forEach((item) => {
        item.addEventListener('click', (e) => {
            const pageId = item.dataset.page;
            if (!pageId) return;
            e.preventDefault();
            showPage(pageId);
        });
    });
    dashNavBack.addEventListener('click', (e) => {
        e.preventDefault();
        goToPublicSite();
    });
    logoutBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
            await sb.auth.signOut();
        } catch (err) {
            console.warn(err.message);
            showToast('Could not sign out', 'error');
        }
    });
}

function closeSidebar() {
    sidebar.classList.remove('dash-sidebar-open');
    overlay.classList.remove('dash-overlay-open');
}

/* ===== AUTO REFRESH ===== */
function startAutoRefreshIfNeeded(pageId) {
    stopAutoRefresh();
    if (pageId === 'orders' || pageId === 'overview') {
        autoRefreshTimer = setInterval(() => {
            if (pageId === 'orders') renderOrders();
            else if (pageId === 'overview') renderOverview();
        }, 30000);
    }
}

function stopAutoRefresh() {
    if (autoRefreshTimer) {
        clearInterval(autoRefreshTimer);
        autoRefreshTimer = null;
    }
}

/* ===== OVERVIEW ===== */
function countUpcoming(orders) {
    const today = localTodayYMD();
    const limit = addDaysYMD(today, 7);
    return orders.filter((o) => {
        if (o.status === 'Completed' || o.status === 'Cancelled') return false;
        if (!o.event_date) return false;
        return o.event_date >= today && o.event_date <= limit;
    }).length;
}

async function renderOverview() {
    let orders;
    try {
        orders = await fetchOrders();
    } catch (err) {
        document.getElementById('dashStats').innerHTML =
            '<p class="dash-empty">Could not load orders: ' + escapeHtml(err.message) + '</p>';
        return;
    }
    ordersData = orders;
    const total = orders.length;
    const pending = orders.filter((o) => o.status === 'Pending').length;
    const upcoming = countUpcoming(orders);
    const sales = orders
        .filter((o) => o.status === 'Completed')
        .reduce((sum, o) => sum + (Number(o.total_amount) || 0), 0);

    document.getElementById('dashStats').innerHTML = `
        <div class="dash-stat-card"><div class="dash-stat-label">Total Orders</div><div class="dash-stat-value">${total}</div></div>
        <div class="dash-stat-card"><div class="dash-stat-label">Pending Orders</div><div class="dash-stat-value">${pending}</div></div>
        <div class="dash-stat-card"><div class="dash-stat-label">Upcoming (7 days)</div><div class="dash-stat-value">${upcoming}</div></div>
        <div class="dash-stat-card"><div class="dash-stat-label">Total Sales (Completed)</div><div class="dash-stat-value">${formatPeso(sales)}</div></div>
    `;

    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
        const m = new Date(now.getFullYear(), now.getMonth() - i, 1);
        months.push({ key: m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0'), label: m.toLocaleDateString('en-PH', { month: 'short' }) });
    }
    const counts = {};
    months.forEach((m) => { counts[m.key] = 0; });
    orders.forEach((o) => {
        const d = new Date(o.created_at || o.event_date);
        if (isNaN(d)) return;
        const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
        if (counts[key] !== undefined) counts[key]++;
    });
    const max = Math.max(...Object.values(counts), 1);
    document.getElementById('dashChart').innerHTML = months.map((m) => {
        const pct = Math.round((counts[m.key] / max) * 100);
        return `
            <div class="dash-chart-col">
                <div class="dash-chart-count">${counts[m.key]}</div>
                <div class="dash-chart-bar"><div class="dash-chart-fill" style="height:${pct}%"></div></div>
                <div class="dash-chart-label">${m.label}</div>
            </div>
        `;
    }).join('');
    document.getElementById('dashChartEmpty').style.display = total ? 'none' : 'block';

    const today = localTodayYMD();
    const limit = addDaysYMD(today, 7);
    const upcomingList = orders
        .filter((o) => {
            if (o.status === 'Completed' || o.status === 'Cancelled') return false;
            if (!o.event_date) return false;
            return o.event_date >= today && o.event_date <= limit;
        })
        .sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''))
        .slice(0, 5);
    const upcomingEl = document.getElementById('dashUpcoming');
    const upcomingEmpty = document.getElementById('dashUpcomingEmpty');
    if (upcomingList.length === 0) {
        upcomingEl.innerHTML = '';
        upcomingEmpty.style.display = 'block';
    } else {
        upcomingEmpty.style.display = 'none';
        upcomingEl.innerHTML = upcomingList.map((o) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:0.6rem 0;border-bottom:1px solid rgba(212,175,55,0.2);">
                <div>
                    <div style="font-weight:600;color:var(--gold-light);">${formatDate(o.event_date)}</div>
                    <div style="color:var(--cream);font-size:0.9rem;">${escapeHtml(o.customer)} • ${escapeHtml(o.cake_type)}</div>
                </div>
                <span class="dash-badge ${badgeClass(o.status)}">${o.status}</span>
            </div>
        `).join('');
    }
}

/* ===== ORDERS ===== */
function filteredOrders() {
    return ordersData.filter((o) => {
        const term = orderSearch;
        const matchSearch = !term ||
            (o.customer && o.customer.toLowerCase().includes(term)) ||
            (o.contact && o.contact.toLowerCase().includes(term)) ||
            (orderNoDisplay(o.order_no) && orderNoDisplay(o.order_no).toLowerCase().includes(term));
        const matchStatus = !orderStatusFilter || o.status === orderStatusFilter;
        return matchSearch && matchStatus;
    });
}

async function renderOrders() {
    const tbody = document.getElementById('dashOrdersBody');
    const empty = document.getElementById('dashOrdersEmpty');
    const errorBox = document.getElementById('dashOrdersError');
    const errorMsg = document.getElementById('dashOrdersErrorMsg');

    let orders;
    try {
        orders = await fetchOrders();
    } catch (err) {
        console.error('Orders load failed:', err.message);
        tbody.innerHTML = '';
        empty.style.display = 'none';
        errorMsg.textContent = 'Could not load orders: ' + err.message;
        errorBox.style.display = 'block';
        return;
    }

    ordersData = orders;
    errorBox.style.display = 'none';
    let list = filteredOrders();
    list.sort((a, b) => (a.event_date || '').localeCompare(b.event_date || ''));
    if (sortDir === 'desc') list.reverse();

    if (list.length === 0) {
        tbody.innerHTML = '';
        empty.style.display = 'block';
    } else {
        empty.style.display = 'none';
        tbody.innerHTML = list.map((o) => {
            const newBadge = (o.source === 'website' && o.status === 'Pending')
                ? '<span class="dash-badge dash-badge-new" style="margin-left:0.5rem;">New</span>'
                : '';
            return `
            <tr class="${(o.status === 'Completed' || o.status === 'Cancelled') ? 'dash-row-inactive' : ''}">
                <td><span class="dash-order-no">${escapeHtml(orderNoDisplay(o.order_no))}</span></td>
                <td>${escapeHtml(o.customer)}${newBadge}</td>
                <td>${escapeHtml(o.contact)}</td>
                <td>${formatDate(o.event_date)}</td>
                <td>${escapeHtml(o.cake_type)}</td>
                <td>${formatPeso(o.total_amount)}</td>
                <td>${formatPeso((Number(o.total_amount) || 0) - (Number(o.downpayment) || 0))}</td>
                <td><span class="dash-badge ${badgeClass(o.status)}">${o.status}</span></td>
                <td class="dash-actions-col">
                    <div class="dash-order-actions">
                        ${o.status !== 'Completed' && o.status !== 'Cancelled'
                            ? `<button class="dash-btn dash-btn-primary dash-btn-sm" data-markdone="${escapeHtml(o.id)}" title="Mark done">Mark Done</button>`
                            : o.status === 'Completed'
                            ? `<button class="dash-btn dash-btn-outline dash-btn-sm" data-reopen="${escapeHtml(o.id)}" title="Reopen">Reopen</button>`
                            : ''}
                        <button class="dash-btn dash-btn-ghost dash-btn-sm" data-edit="${escapeHtml(o.id)}" title="Edit">Edit</button>
                        <button class="dash-btn dash-btn-ghost dash-btn-sm" data-del="${escapeHtml(o.id)}" title="Delete">Delete</button>
                    </div>
                </td>
            </tr>
            `;
        }).join('');
        tbody.querySelectorAll('[data-edit]').forEach((btn) => {
            btn.addEventListener('click', () => openOrderEdit(btn.dataset.edit));
        });
        tbody.querySelectorAll('[data-del]').forEach((btn) => {
            btn.addEventListener('click', () => requestDeleteOrder(btn.dataset.del));
        });
        tbody.querySelectorAll('[data-markdone]').forEach((btn) => {
            btn.addEventListener('click', () => requestMarkDone(btn.dataset.markdone));
        });
        tbody.querySelectorAll('[data-reopen]').forEach((btn) => {
            btn.addEventListener('click', () => requestReopen(btn.dataset.reopen));
        });
    }
}

function openOrderEdit(id) {
    const o = ordersData.find((x) => x.id === id) || null;
    document.getElementById('dashOrderModalTitle').textContent = o ? 'Edit Order' : 'Add Order';
    document.getElementById('dashOrderEditId').value = o ? o.id : '';
    document.getElementById('dashOrderCustomer').value = o ? o.customer : '';
    document.getElementById('dashOrderContact').value = o ? o.contact : '';
    document.getElementById('dashOrderEventDate').value = o ? o.event_date : '';
    document.getElementById('dashOrderCakeType').value = o ? o.cake_type : '';
    document.getElementById('dashOrderDetails').value = o ? o.details || '' : '';
    document.getElementById('dashOrderTotal').value = o ? o.total_amount || 0 : 0;
    document.getElementById('dashOrderDownpayment').value = o ? o.downpayment || 0 : 0;
    document.getElementById('dashOrderStatus').value = o ? o.status : 'Pending';
    document.getElementById('dashOrderError').style.display = 'none';
    openModal(document.getElementById('dashOrderModal'));
}

async function saveOrderFromForm() {
    const customer = document.getElementById('dashOrderCustomer').value.trim();
    const contact = document.getElementById('dashOrderContact').value.trim();
    const eventDate = document.getElementById('dashOrderEventDate').value;
    const cakeType = document.getElementById('dashOrderCakeType').value;
    const details = document.getElementById('dashOrderDetails').value.trim();
    const total = Number(document.getElementById('dashOrderTotal').value);
    const downpayment = Number(document.getElementById('dashOrderDownpayment').value);
    const status = document.getElementById('dashOrderStatus').value;
    const errorEl = document.getElementById('dashOrderError');
    const editId = document.getElementById('dashOrderEditId').value || null;
    const btn = document.getElementById('dashOrderSaveBtn');
    const modal = document.getElementById('dashOrderModal');

    errorEl.style.display = 'none';
    if (!customer || customer.length < 1 || customer.length > 100) {
        errorEl.textContent = 'Customer name must be 1 to 100 characters.';
        errorEl.style.display = 'block';
        return;
    }
    if (!contact || contact.length < 1 || contact.length > 40) {
        errorEl.textContent = 'Contact number must be 1 to 40 characters.';
        errorEl.style.display = 'block';
        return;
    }
    if (!eventDate) {
        errorEl.textContent = 'Event date is required.';
        errorEl.style.display = 'block';
        return;
    }
    if (!ORDER_CAKE_TYPES.includes(cakeType)) {
        errorEl.textContent = 'Please select a valid cake type.';
        errorEl.style.display = 'block';
        return;
    }
    if (details.length > 2000) {
        errorEl.textContent = 'Cake details must be at most 2000 characters.';
        errorEl.style.display = 'block';
        return;
    }
    if (!Number.isFinite(total) || total < 0) {
        errorEl.textContent = 'Total amount must be a number not less than zero.';
        errorEl.style.display = 'block';
        return;
    }
    if (!Number.isFinite(downpayment) || downpayment < 0) {
        errorEl.textContent = 'Downpayment must be a number not less than zero.';
        errorEl.style.display = 'block';
        return;
    }
    if (downpayment > total) {
        errorEl.textContent = 'Downpayment cannot be greater than the total amount.';
        errorEl.style.display = 'block';
        return;
    }

    setBtnLoading(btn, true, 'Saving...');
    try {
        const payload = {
            customer,
            contact,
            event_date: eventDate,
            cake_type: cakeType,
            details,
            total_amount: total,
            downpayment: downpayment,
            status,
            source: 'dashboard'
        };
        if (editId) {
            await saveOrder({ id: editId, ...payload });
        } else {
            await saveOrder(payload);
        }
        closeModal(modal);
        renderOrders();
        renderOverview();
        showToast(editId ? 'Order updated' : 'Order added');
    } catch (err) {
        errorEl.textContent = err.message || 'Could not save order.';
        errorEl.style.display = 'block';
    } finally {
        setBtnLoading(btn, false, 'Save Order');
    }
}

function requestDeleteOrder(id) {
    const o = ordersData.find((x) => x.id === id);
    if (!o) return;
    showConfirm('Delete order', 'Delete order ' + escapeHtml(orderNoDisplay(o.order_no)) + '?', async () => {
        const btns = document.querySelectorAll('#dashOrdersBody button[data-del="' + escapeHtml(o.id) + '"]');
        btns.forEach((b) => setBtnLoading(b, true, 'Deleting...'));
        try {
            await deleteOrder(id);
            renderOrders();
            renderOverview();
            showToast('Order deleted');
        } catch (err) {
            showToast(err.message || 'Could not delete order.', 'error');
        } finally {
            btns.forEach((b) => setBtnLoading(b, false, 'Delete'));
        }
    });
}

function requestMarkDone(id) {
    const o = ordersData.find((x) => x.id === id);
    if (!o) return;
    const balance = (Number(o.total_amount) || 0) - (Number(o.downpayment) || 0);
    let message = 'Mark order ' + escapeHtml(orderNoDisplay(o.order_no)) + ' as done?\n' + escapeHtml(o.customer);
    if (balance > 0) {
        message += '\nThis order still has a balance of ' + formatPeso(balance) + '.';
    }
    showConfirm('Mark order as done', message, async () => {
        const ok = document.getElementById('dashConfirmOk');
        setBtnLoading(ok, true, 'Saving...');
        try {
            const result = await sb.from('orders').update({ status: 'Completed' }).eq('id', id).select();
            if (result.error) throw result.error;
            if (!result.data || result.data.length === 0) throw new Error('Not saved: item not found or no permission');
            showToast('Order marked as done');
            renderOrders();
            renderOverview();
        } catch (err) {
            showToast(err.message || 'Could not mark order as done.', 'error');
        } finally {
            setBtnLoading(ok, false, 'Yes, Mark Done');
        }
    }, null, 'Yes, Mark Done');
}

function requestReopen(id) {
    const o = ordersData.find((x) => x.id === id);
    if (!o) return;
    showConfirm('Reopen order', 'Reopen order ' + escapeHtml(orderNoDisplay(o.order_no)) + '?', async () => {
        const ok = document.getElementById('dashConfirmOk');
        setBtnLoading(ok, true, 'Saving...');
        try {
            const result = await sb.from('orders').update({ status: 'Confirmed' }).eq('id', id).select();
            if (result.error) throw result.error;
            if (!result.data || result.data.length === 0) throw new Error('Not saved: item not found or no permission');
            showToast('Order reopened');
            renderOrders();
            renderOverview();
        } catch (err) {
            showToast(err.message || 'Could not reopen order.', 'error');
        } finally {
            setBtnLoading(ok, false, 'Yes, Reopen');
        }
    }, null, 'Yes, Reopen');
}

function exportCsv() {
    const list = filteredOrders();
    const rows = [
        ['Order No', 'Customer', 'Contact', 'Event Date', 'Cake Type', 'Total', 'Balance', 'Status', 'Created At']
    ];
    list.forEach((o) => {
        rows.push([
            orderNoDisplay(o.order_no),
            o.customer,
            o.contact,
            o.event_date,
            o.cake_type,
            o.total_amount,
            (Number(o.total_amount) || 0) - (Number(o.downpayment) || 0),
            o.status,
            o.created_at
        ]);
    });
    const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kookielicious-orders.csv';
    a.click();
    URL.revokeObjectURL(url);
}

/* ===== GALLERY ===== */
async function renderGallery() {
    galleryData = await fetchGallery();
    const grid = document.getElementById('dashGalleryGrid');
    const empty = document.getElementById('dashGalleryEmpty');
    const hint = document.getElementById('dashGallerySortHint');
    grid.innerHTML = '';
    if (gallerySortable) {
        try {
            gallerySortable.destroy();
        } catch (e) {
            // ignore
        }
        gallerySortable = null;
    }
    if (!galleryData || galleryData.length === 0) {
        empty.style.display = 'block';
        hint.style.display = 'none';
        return;
    }
    empty.style.display = 'none';
    hint.style.display = 'block';
    if (typeof window.Sortable === 'undefined') {
        hint.textContent = 'Reordering is unavailable right now.';
    } else {
        hint.textContent = 'Drag the cakes to change the order they appear on the website. The first cake is shown first.';
    }
    galleryData.forEach((item) => {
        const card = document.createElement('div');
        card.className = 'dash-gallery-card';
        card.dataset.id = item.id;
        const imgWrap = document.createElement('div');
        imgWrap.className = 'dash-gallery-img-wrap';
        const grip = document.createElement('div');
        grip.className = 'dash-gallery-grip';
        grip.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="7" cy="8" r="1.2"/><circle cx="13" cy="8" r="1.2"/><circle cx="7" cy="12" r="1.2"/><circle cx="13" cy="12" r="1.2"/><circle cx="7" cy="16" r="1.2"/><circle cx="13" cy="16" r="1.2"/></svg>';
        const img = document.createElement('img');
        img.className = 'dash-gallery-thumb';
        img.src = item.image_url || '';
        img.alt = escapeHtml(item.title);
        imgWrap.appendChild(grip);
        imgWrap.appendChild(img);
        const body = document.createElement('div');
        body.className = 'dash-gallery-body';
        const head = document.createElement('div');
        head.className = 'dash-gallery-head';
        const title = document.createElement('span');
        title.className = 'dash-gallery-title';
        title.textContent = item.title;
        const cat = document.createElement('span');
        cat.className = 'dash-gallery-cat';
        cat.textContent = item.category;
        head.appendChild(title);
        head.appendChild(cat);
        const toggle = document.createElement('label');
        toggle.className = 'dash-toggle';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.id = item.id;
        cb.checked = item.visible === true;
        const span = document.createElement('span');
        span.textContent = 'Visible';
        toggle.appendChild(cb);
        toggle.appendChild(span);
        const actions = document.createElement('div');
        actions.className = 'dash-gallery-actions';
        const makeBtn = (text, titleAttr) => {
            const b = document.createElement('button');
            b.className = 'dash-btn dash-btn-ghost dash-btn-sm';
            b.textContent = text;
            b.title = titleAttr;
            return b;
        };
        const editBtn = makeBtn('Edit', 'Edit cake');
        editBtn.dataset.edit = item.id;
        const delBtn = makeBtn('Delete', 'Delete cake');
        delBtn.dataset.del = item.id;
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        body.appendChild(head);
        body.appendChild(toggle);
        body.appendChild(actions);
        card.appendChild(imgWrap);
        card.appendChild(body);
        grid.appendChild(card);
    });

    grid.querySelectorAll('input[type="checkbox"][data-id]').forEach((cb) => {
        cb.addEventListener('change', async () => {
            const id = cb.dataset.id;
            const item = galleryData.find((x) => x.id === id);
            if (!item) return;
            try {
                await saveGalleryItem({
                    id,
                    title: item.title,
                    category: item.category,
                    image_url: item.image_url,
                    storage_path: item.storage_path,
                    visible: cb.checked,
                    sort_order: item.sort_order
                });
                renderGallery();
                showToast(cb.checked ? 'Cake shown' : 'Cake hidden');
            } catch (err) {
                cb.checked = !cb.checked;
                showToast(err.message || 'Could not update visibility.', 'error');
            }
        });
    });
    grid.querySelectorAll('[data-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
            try {
                openGalleryEdit(btn.dataset.edit);
            } catch (error) {
                console.error("Gallery modal error:", error);
                showToast(error.message || 'Gallery modal error.', 'error');
            }
        });
    });
    grid.querySelectorAll('[data-del]').forEach((btn) => {
        btn.addEventListener('click', () => requestDeleteGallery(btn, btn.dataset.del));
    });

    if (typeof window.Sortable !== 'undefined') {
        gallerySortable = new window.Sortable(grid, {
            animation: 150,
            ghostClass: 'dash-sort-ghost',
            chosenClass: 'dash-sort-chosen',
            dragClass: 'dash-sort-drag',
            delay: 150,
            delayOnTouchOnly: true,
            filter: 'button, input, label, select, a',
            preventOnFilter: false,
            onEnd: handleGallerySortEnd
        });
    }
}

async function handleGallerySortEnd(evt) {
    if (evt.oldIndex === evt.newIndex) return;
    const grid = document.getElementById('dashGalleryGrid');
    if (gallerySortable) {
        gallerySortable.option('disabled', true);
    }
    showToast('Saving order...');
    try {
        const cards = [...grid.querySelectorAll('.dash-gallery-card')];
        const updates = [];
        cards.forEach((card, pos) => {
            const id = card.dataset.id;
            const desired = (pos + 1) * 10;
            const item = galleryData.find((x) => x.id === id);
            if (item && Number(item.sort_order || 0) !== desired) {
                updates.push({ id, desired });
            }
        });
        for (const u of updates) {
            const result = await sb.from('gallery').update({ sort_order: u.desired }).eq('id', u.id).select();
            if (result.error) throw result.error;
            if (!result.data || result.data.length === 0) throw new Error('Not saved: item not found or no permission');
        }
        showToast('Order saved');
        renderGallery();
    } catch (err) {
        showToast(err.message || 'Could not save order.', 'error');
        renderGallery();
    } finally {
        if (gallerySortable) {
            gallerySortable.option('disabled', false);
        }
    }
}

function requestDeleteGallery(btn, id) {
    const item = galleryData.find((x) => x.id === id);
    if (!item) return;
    showConfirm('Delete cake', 'Delete "' + escapeHtml(item.title) + '" from the gallery?', async () => {
        setBtnLoading(btn, true, 'Deleting...');
        try {
            const deleted = await deleteGalleryItem(id);
            if (deleted && deleted.storage_path) {
                try {
                    await sb.storage.from('cake-images').remove([deleted.storage_path]);
                } catch (e) {
                    console.warn(e);
                }
            }
            renderGallery();
            showToast('Cake deleted');
        } catch (err) {
            showToast(err.message || 'Could not delete cake.', 'error');
        } finally {
            setBtnLoading(btn, false, 'Delete');
        }
    });
}

function openGalleryEdit(id) {
    editingGalleryId = id || null;
    galleryNewFile = null;
    galleryOldStoragePath = null;
    const cake = id ? galleryData.find((x) => x.id === id) : null;
    if (id && !cake) {
        showToast('Cake not found. Please refresh the page.', 'error');
        return;
    }
    document.querySelectorAll('.dash-modal:not(.hidden)').forEach((m) => closeModal(m));
    document.getElementById('dashGalleryModalTitle').textContent = cake ? 'Edit Cake' : 'Add Cake';
    document.getElementById('dashGalleryEditId').value = cake ? cake.id : '';
    document.getElementById('dashGalleryTitle').value = cake?.title ?? '';
    document.getElementById('dashGalleryCategory').value = cake?.category ?? 'birthday';
    document.getElementById('dashGalleryVisible').checked = cake?.visible ?? true;
    const preview = document.getElementById('dashGalleryPreview');
    preview.src = cake?.image_url ?? '';
    preview.style.display = cake ? 'block' : 'none';
    document.getElementById('dashGalleryImage').value = '';
    document.getElementById('dashGalleryImageReq').textContent = cake ? '' : '*';
    clearGalleryFieldErrors();
    if (cake?.storage_path) galleryOldStoragePath = cake.storage_path;
    openModal(document.getElementById('dashGalleryModal'));
}

function resizeImage(file, maxWidth, quality) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
            let w = img.width;
            let h = img.height;
            if (w > maxWidth) {
                h = Math.round((h * maxWidth) / w);
                w = maxWidth;
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#0B0B0B';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => reject(new Error('Failed to read image file.'));
        img.src = URL.createObjectURL(file);
    });
}

async function saveGalleryItem(item) {
    const payload = {
        title: item.title,
        category: item.category,
        image_url: item.image_url,
        storage_path: item.storage_path || null,
        visible: item.visible !== undefined ? item.visible : true,
        sort_order: item.sort_order
    };
    const result = item.id
        ? await sb.from('gallery').update(payload).eq('id', item.id).select()
        : await sb.from('gallery').insert(payload).select();
    return checkWriteResult(result);
}

async function deleteGalleryItem(id) {
    const result = await sb.from('gallery').delete().eq('id', id).select();
    return checkWriteResult(result);
}

document.getElementById('dashGalleryImage').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    galleryNewFile = file;
    const preview = document.getElementById('dashGalleryPreview');
    preview.src = URL.createObjectURL(file);
    preview.style.display = 'block';
});

function showGalleryFieldError(fieldId, message) {
    const el = document.getElementById(fieldId);
    if (el) {
        el.textContent = message;
        el.style.color = '#ff6b6b';
        el.style.display = 'block';
    }
}

function clearGalleryFieldError(fieldId) {
    const el = document.getElementById(fieldId);
    if (el) {
        el.textContent = '';
        el.style.display = 'none';
    }
}

function clearGalleryFieldErrors() {
    clearGalleryFieldError('err-gallery-image');
    clearGalleryFieldError('err-gallery-title');
    clearGalleryFieldError('err-gallery-category');
}

document.getElementById('dashGalleryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('dashGalleryTitle').value.trim();
    const category = document.getElementById('dashGalleryCategory').value;
    const visible = document.getElementById('dashGalleryVisible').checked;
    const file = document.getElementById('dashGalleryImage').files[0];
    const btn = document.getElementById('dashGallerySaveBtn');
    const modal = document.getElementById('dashGalleryModal');
    const isEdit = !!editingGalleryId;

    clearGalleryFieldErrors();
    let valid = true;
    if (title.length < 1 || title.length > 120) {
        showGalleryFieldError('err-gallery-title', 'Title must be 1 to 120 characters.');
        valid = false;
    }
    if (!GALLERY_CATEGORIES.includes(category)) {
        showGalleryFieldError('err-gallery-category', 'Please select a valid category.');
        valid = false;
    }
    if (!isEdit && !file) {
        showGalleryFieldError('err-gallery-image', 'Please choose an image.');
        valid = false;
    }
    if (file) {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!allowedTypes.includes(file.type) || file.size > MAX_IMAGE_MB * 1024 * 1024) {
            showGalleryFieldError('err-gallery-image', 'Please choose a JPG, PNG, or WebP photo under 10 MB.');
            valid = false;
        }
    }
    if (!valid) return;

    setBtnLoading(btn, true, 'Saving...');
    let uploadPath = null;
    try {
        let image_url = null;
        let storage_path = null;
        let sort_order = null;

        if (isEdit) {
            const item = galleryData.find((x) => x.id === editingGalleryId);
            if (!item) throw new Error('Not saved: item not found or no permission');
            image_url = item.image_url;
            storage_path = item.storage_path || null;
            sort_order = item.sort_order;
            galleryOldStoragePath = item.storage_path || null;
        } else {
            const all = await fetchGallery();
            const maxSort = all.reduce((m, it) => Math.max(m, Number(it.sort_order || 0)), 0);
            sort_order = maxSort + 10;
        }

        if (file) {
            const resized = await resizeImage(file, MAX_IMAGE_WIDTH, IMAGE_QUALITY);
            const blobRes = await fetch(resized);
            const blob = await blobRes.blob();
            uploadPath = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
            const { error: upErr } = await sb.storage.from('cake-images').upload(uploadPath, blob, { contentType: 'image/jpeg' });
            if (upErr) throw upErr;
            const { data: pub } = sb.storage.from('cake-images').getPublicUrl(uploadPath);
            image_url = pub.publicUrl;
            storage_path = uploadPath;
        }

        await saveGalleryItem({
            id: editingGalleryId || undefined,
            title,
            category,
            image_url,
            storage_path,
            visible,
            sort_order
        });

        if (isEdit && storage_path && galleryOldStoragePath && galleryOldStoragePath !== storage_path) {
            try {
                await sb.storage.from('cake-images').remove([galleryOldStoragePath]);
            } catch (e) {
                console.warn(e);
            }
        }

        closeModal(modal);
        renderGallery();
        showToast(isEdit ? 'Cake updated' : 'Cake added');
    } catch (err) {
        if (uploadPath) {
            try {
                await sb.storage.from('cake-images').remove([uploadPath]);
            } catch (e) {
                console.warn(e);
            }
        }
        const message = String(err.message || err || 'Could not save cake.');
        if (/row-level security|policy/i.test(message)) {
            showToast('Upload not allowed. The storage permissions in Supabase need to be set up. ' + message, 'error');
        } else {
            showToast(message, 'error');
        }
    } finally {
        setBtnLoading(btn, false, 'Save Cake');
    }
});

/* ===== DATA LAYER ===== */
async function fetchGallery() {
    const { data, error } = await sb.from('gallery').select('*').order('sort_order');
    if (error) throw error;
    return data || [];
}

async function fetchOrders() {
    const { data, error } = await sb.from('orders').select('*').order('event_date', { ascending: true });
    if (error) throw error;
    return data || [];
}

async function saveOrder(order) {
    const payload = {
        customer: order.customer,
        contact: order.contact,
        event_date: order.event_date,
        cake_type: order.cake_type,
        details: order.details || '',
        total_amount: Number(order.total_amount) || 0,
        downpayment: Number(order.downpayment) || 0,
        status: order.status || 'Pending',
        source: order.source || 'dashboard'
    };
    const result = order.id
        ? await sb.from('orders').update(payload).eq('id', order.id).select()
        : await sb.from('orders').insert(payload).select();
    return checkWriteResult(result);
}

async function deleteOrder(id) {
    const result = await sb.from('orders').delete().eq('id', id).select();
    return checkWriteResult(result);
}

async function deleteAllOrders() {
    const result = await sb.from('orders').delete().neq('id', ZERO_UUID).select();
    if (result.error) throw result.error;
}

async function exportBackup() {
    const { data: gallery, error: gErr } = await sb.from('gallery').select('*');
    if (gErr) throw gErr;
    const { data: orders, error: oErr } = await sb.from('orders').select('*');
    if (oErr) throw oErr;
    const backup = { gallery: gallery || [], orders: orders || [] };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kookielicious-backup.json';
    a.click();
    URL.revokeObjectURL(url);
}

/* ===== SETTINGS ===== */
document.getElementById('dashPasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPass = document.getElementById('dashPassNew').value;
    const confirmPass = document.getElementById('dashPassConfirm').value;
    const errorEl = document.getElementById('dashPassError');
    const btn = e.currentTarget.querySelector('.dash-btn-primary');
    errorEl.style.display = 'none';
    if (newPass.length < 6) {
        errorEl.textContent = 'New password must be at least 6 characters.';
        errorEl.style.display = 'block';
        return;
    }
    if (newPass !== confirmPass) {
        errorEl.textContent = 'Passwords do not match.';
        errorEl.style.display = 'block';
        return;
    }
    setBtnLoading(btn, true, 'Saving...');
    try {
        const { error } = await sb.auth.updateUser({ password: newPass });
        if (error) throw error;
        errorEl.style.display = 'none';
        document.getElementById('dashPasswordForm').reset();
        showToast('Password updated');
    } catch (err) {
        console.warn('Password change error:', err.message);
        errorEl.textContent = 'Could not change password.';
        errorEl.style.display = 'block';
    } finally {
        setBtnLoading(btn, false, 'Save Changes');
    }
});

document.getElementById('dashExportBackup').addEventListener('click', async () => {
    try {
        await exportBackup();
        showToast('Backup downloaded');
    } catch (err) {
        showToast(err.message || 'Could not export backup.', 'error');
    }
});

document.getElementById('dashDeleteAllOrders').addEventListener('click', () => {
    showConfirm('Delete all orders', 'This will delete every order permanently. This cannot be undone.', async () => {
        await deleteAllOrders();
        renderOrders();
        renderOverview();
        showToast('All orders deleted');
    }, 'DELETE');
});

/* ===== RENDER CURRENT PAGE ===== */
function renderCurrentPage() {
    const active = document.querySelector('.dash-page.dash-page-active');
    if (!active) return;
    if (active.id === 'dashPageOverview') renderOverview();
    else if (active.id === 'dashPageOrders') renderOrders();
    else if (active.id === 'dashPageGallery') renderGallery();
}

/* ===== MODALS ===== */
function showConfirm(title, message, callback, requireText, okLabel) {
    document.getElementById('dashConfirmTitle').textContent = title;
    document.getElementById('dashConfirmMessage').textContent = message;
    const input = document.getElementById('dashConfirmInput');
    const ok = document.getElementById('dashConfirmOk');
    ok.textContent = okLabel || 'Confirm';
    if (requireText) {
        input.style.display = 'block';
        input.value = '';
        ok.disabled = true;
    } else {
        input.style.display = 'none';
        ok.disabled = false;
    }
    confirmCallback = callback;
    confirmRequireText = requireText || null;
    openModal(document.getElementById('dashConfirmModal'));
}

document.getElementById('dashConfirmInput').addEventListener('input', () => {
    const ok = document.getElementById('dashConfirmOk');
    const input = document.getElementById('dashConfirmInput');
    ok.disabled = input.value.trim() !== confirmRequireText;
});

document.getElementById('dashConfirmOk').addEventListener('click', async () => {
    if (confirmCallback) {
        try {
            await confirmCallback();
        } catch (err) {
            console.warn(err.message);
            showToast(err.message || 'Action failed.', 'error');
        }
    }
    confirmCallback = null;
    confirmRequireText = null;
    closeModal(document.getElementById('dashConfirmModal'));
});
document.getElementById('dashConfirmCancel').addEventListener('click', () => {
    confirmCallback = null;
    confirmRequireText = null;
    closeModal(document.getElementById('dashConfirmModal'));
});

document.querySelectorAll('.dash-modal-close').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.closest('.dash-modal')));
});
document.querySelectorAll('.dash-modal').forEach((modal) => {
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal(modal);
    });
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        document.querySelectorAll('.dash-modal:not(.hidden)').forEach((modal) => closeModal(modal));
    }
});

/* Order form wiring */
document.getElementById('dashOrderForm').addEventListener('submit', (e) => {
    e.preventDefault();
    saveOrderFromForm();
});
document.getElementById('dashOrderModalCancel').addEventListener('click', () => {
    closeModal(document.getElementById('dashOrderModal'));
});
document.getElementById('dashAddOrder').addEventListener('click', () => openOrderEdit(null));
document.getElementById('dashExportCsv').addEventListener('click', exportCsv);
document.getElementById('dashRefreshOrders').addEventListener('click', () => {
    renderOrders();
});
document.getElementById('dashOrdersRetry').addEventListener('click', () => {
    renderOrders();
});
document.getElementById('dashOrderSearch').addEventListener('input', (e) => {
    orderSearch = e.target.value.toLowerCase();
    renderOrders();
});
document.getElementById('dashOrderFilter').addEventListener('change', (e) => {
    orderStatusFilter = e.target.value;
    renderOrders();
});
const sortTh = document.getElementById('dashOrdersTable').querySelector('th[data-sort="eventDate"]');
if (sortTh) {
    sortTh.addEventListener('click', () => {
        sortDir = sortDir === 'asc' ? 'desc' : 'asc';
        renderOrders();
    });
}

/* Gallery buttons */
document.getElementById('dashAddCake').addEventListener('click', () => {
    try {
        openGalleryEdit(null);
    } catch (error) {
        console.error("Gallery modal error:", error);
        showToast(error.message || 'Gallery modal error.', 'error');
    }
});
document.getElementById('dashGalleryModalCancel').addEventListener('click', () => {
    closeModal(document.getElementById('dashGalleryModal'));
});

/* Sidebar mobile */
menuToggle.addEventListener('click', () => {
    const open = !sidebar.classList.contains('dash-sidebar-open');
    sidebar.classList.toggle('dash-sidebar-open');
    overlay.classList.toggle('dash-overlay-open');
});
overlay.addEventListener('click', closeSidebar);
window.addEventListener('resize', () => {
    if (window.innerWidth > 768) closeSidebar();
});

/* ===== INIT ===== */
document.addEventListener('DOMContentLoaded', () => {
    initNav();
    renderLogin();
    if (location.hash === '#admin') openDashboardView();
    window.addEventListener('hashchange', handleHashChange);
    sb.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
            if (document.body.classList.contains('dash-open')) {
                setAuthUI(false, null);
            }
        } else if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && location.hash === '#admin') {
            openDashboardView();
        }
    });
});
