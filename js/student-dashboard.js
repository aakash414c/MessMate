let currentMeal = '';
let currentRating = 0;
let currentUser = null;
let currentPaymentBill = null;
let currentPaymentGateway = 'unavailable';
let pendingDemoCheckout = null;
let walletCurrentBalance = 0;
let walletPaymentInProgress = false;
let campusTimeZone = 'Asia/Kolkata';
let bookingCutoffs = { breakfast: '07:30', lunch: '10:30', snacks: '15:00', dinner: '17:30' };
let lateBookingsAllowed = false;
let currentQrMeal = '';
window.registerCspAction('show-current-qr-pass', () => showQrPass(currentQrMeal));
let qrExpiryTimer = null;
let qrEligibleMeals = new Set();
let attendanceData = {
    breakfast: 'no',
    lunch: 'no',
    snacks: 'no',
    dinner: 'no'
};
let savedMealStatuses = {};
let menuData = {
    breakfast: '',
    lunch: '',
    snacks: '',
    dinner: ''
};

window.addEventListener('DOMContentLoaded', async function() {
    currentUser = await checkAuth('student');
    if (!currentUser) return;

    updateDateTime();
    await loadMenu();
    await loadPaymentSummary();
    await loadWallet();
    initializeBookingDate();
    await Promise.all([loadBookings(), loadAnnouncements(), loadMyComplaints()]);
    checkTimeLimits();

    setInterval(updateDateTime, 60000);
    setInterval(checkTimeLimits, 60000);
});

function getStoredUser() {
    return JSON.parse(localStorage.getItem('userInfo') || sessionStorage.getItem('userInfo') || 'null');
}

async function api(path, options = {}) {
    const user = getStoredUser();
    const response = await fetch(path, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(user?.token ? { Authorization: `Bearer ${user.token}` } : {}),
            ...(options.headers || {})
        }
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(data.message || 'Request failed.');
    }

    return data;
}

async function checkAuth(expectedType) {
    const userInfo = getStoredUser();

    if (!userInfo || userInfo.type !== expectedType) {
        window.location.replace('index.html');
        return null;
    }

    try {
        const data = await api('/api/auth/me');
        document.getElementById('userId').textContent = data.user.userId;
        return data.user;
    } catch {
        clearAuth();
        window.location.replace('index.html');
        return null;
    }
}

function updateDateTime() {
    const now = new Date();
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    document.getElementById('currentDate').textContent = now.toLocaleDateString('en-US', options);
}

async function loadMenu(date = document.getElementById('bookingDate')?.value) {
    try {
        const data = await api(`/api/menu${date ? `?date=${encodeURIComponent(date)}` : ''}`);
        menuData = data.menu;
        bookingCutoffs = data.cutoffs || bookingCutoffs;
        campusTimeZone = data.timeZone || campusTimeZone;
        lateBookingsAllowed = data.lateBookingsAllowed === true;
        const timezoneNote = document.getElementById('bookingTimezoneNote');
        if (timezoneNote) timezoneNote.textContent = `${lateBookingsAllowed ? 'Late same-day bookings are enabled in demo mode. ' : ''}Reserve saves immediately. Select Cancel, then save your changes. You can book up to 14 days ahead. Cutoffs use ${campusTimeZone}.`;
        updateCutoffLabels();
    } catch (error) {
        alert(error.message);
    }
}

function cutoffMinutes(value) {
    const [hours, minutes] = String(value || '00:00').split(':').map(Number);
    return hours * 60 + minutes;
}

function updateCutoffLabels() {
    for (const meal of ['breakfast', 'lunch', 'snacks', 'dinner']) {
        const element = document.getElementById(`${meal}Time`);
        if (element) element.textContent = `Booking cutoff · ${bookingCutoffs[meal] || '--:--'}`;
    }
}

function checkTimeLimits() {
    const selectedDate = document.getElementById('bookingDate')?.value;
    const now = new Date();
    const today = campusDateKey(now);
    const isToday = !selectedDate || selectedDate === today;
    const currentTime = campusMinutesSinceMidnight(now);
    for (const meal of ['breakfast', 'lunch', 'snacks', 'dinner']) {
        const section = [...document.querySelectorAll('.meal-section')].find(item => item.querySelector('h4')?.textContent.toLowerCase() === meal);
        if (!section) continue;
        const expired = isToday && currentTime >= cutoffMinutes(bookingCutoffs[meal]);
        const blocked = expired && !lateBookingsAllowed;
        section.querySelectorAll('.attendance-btn').forEach(button => {
            button.disabled = blocked;
        });
        const timeElement = document.getElementById(`${meal}Time`);
        if (timeElement) {
            timeElement.textContent = blocked ? 'Booking cutoff passed' : expired ? 'Cutoff passed · late demo booking enabled' : `Booking cutoff · ${bookingCutoffs[meal] || '--:--'}`;
            timeElement.classList.toggle('cutoff-passed', blocked);
        }
    }
}

function disableMealSelection(meal) {
    document.querySelectorAll('.meal-section').forEach(section => {
        const h4 = section.querySelector('h4');
        if (h4 && h4.textContent.toLowerCase() === meal) {
            section.querySelectorAll('.attendance-btn').forEach(btn => {
                btn.disabled = true;
            });
        }
    });
}

function selectAttendance(meal, choice) {
    attendanceData[meal] = choice;

    document.querySelectorAll('.meal-section').forEach(section => {
        const h4 = section.querySelector('h4');
        if (h4 && h4.textContent.toLowerCase() === meal) {
            section.querySelector('.yes-btn').classList.toggle('active', choice === 'yes');
            section.querySelector('.no-btn').classList.toggle('active', choice === 'no');
        }
    });
}

async function reserveMeal(meal) {
    const dateInput = document.getElementById('bookingDate');
    const date = dateInput.value;
    const status = document.getElementById('bookingStatus');
    const previousChoice = attendanceData[meal];

    if (savedMealStatuses[meal] === 'booked') {
        selectAttendance(meal, 'yes');
        status.textContent = `${capitalize(meal)} is already reserved for ${date}.`;
        return;
    }

    document.querySelectorAll('.attendance-btn').forEach(button => { button.disabled = true; });
    dateInput.disabled = true;
    status.textContent = `Reserving ${meal} for ${date}…`;

    try {
        const { booking } = await api('/api/bookings/me', {
            method: 'PUT',
            body: JSON.stringify({ date, meal, booked: true })
        });
        savedMealStatuses[meal] = booking.status;
        selectAttendance(meal, 'yes');
        qrEligibleMeals.add(meal);
        updateQrPassButtons(date, savedMealStatuses);
        status.textContent = `${capitalize(meal)} reserved for ${date}.`;
    } catch (error) {
        selectAttendance(meal, previousChoice);
        status.textContent = `Could not reserve ${meal}: ${error.message}`;
    } finally {
        dateInput.disabled = false;
        checkTimeLimits();
    }
}

async function showQrPass(meal) {
    if (!meal) return;
    currentQrMeal = meal;
    const modal = document.getElementById('qrPassModal');
    const image = document.getElementById('qrPassImage');
    const countdown = document.getElementById('qrPassCountdown');
    document.getElementById('qrPassTitle').textContent = `${capitalize(meal)} entry pass`;
    const selectedDate = document.getElementById('bookingDate').value;
    document.getElementById('qrPassDetails').textContent = `${selectedDate} · ${capitalize(meal)} · valid only on the booking date`;
    image.removeAttribute('src');
    countdown.textContent = 'Preparing a secure pass…';
    modal.classList.add('is-visible');
    modal.setAttribute('aria-hidden', 'false');
    if (qrExpiryTimer) clearTimeout(qrExpiryTimer);
    if (!qrEligibleMeals.has(meal)) {
        countdown.textContent = 'Reserve and save this meal before requesting a QR pass.';
        return;
    }
    try {
        const data = await api('/api/check-ins/qr-pass', {
            method: 'POST',
            body: JSON.stringify({ date: selectedDate, meal })
        });
        image.src = data.qrDataUrl;
        const expiration = new Intl.DateTimeFormat('en-US', {
            timeZone: campusTimeZone,
            dateStyle: 'medium',
            timeStyle: 'short'
        }).format(new Date(data.expiresAt));
        countdown.textContent = `Staff can scan this pass only on ${selectedDate}. It expires ${expiration} (${campusTimeZone}).`;
        qrExpiryTimer = setTimeout(() => {
            image.removeAttribute('src');
            countdown.textContent = 'Pass expired. Refresh to get a new code.';
            qrExpiryTimer = null;
        }, Math.max(0, data.expiresAt - Date.now()));
    } catch (error) {
        countdown.textContent = error.message;
    }
}

async function showMenu(meal) {
    currentMeal = meal;
    if (!menuData[meal]) {
        await loadMenu(document.getElementById('bookingDate').value);
    }
    const selectedDate = document.getElementById('bookingDate').value || campusDateKey(new Date());
    document.getElementById('menuTitle').textContent = `${capitalize(meal)} menu · ${new Date(`${selectedDate}T00:00:00`).toLocaleDateString()}`;
    const menuItems = parseMenuItems(menuData[meal]);
    const illustration = { breakfast: 'breakfast.svg', lunch: 'lunch.svg', snacks: 'lunch.svg', dinner: 'dinner.svg' }[meal];
    document.getElementById('menuContent').innerHTML = menuItems.length ? `
        <figure class="menu-illustration">
            <img src="./assets/menu/${illustration}" alt="Illustration of an Indian ${escapeHtml(meal)} meal">
            <figcaption>Illustrative serving suggestion · actual preparation and presentation may vary.</figcaption>
        </figure>
        <h3 class="menu-items-heading">Planned for ${escapeHtml(new Date(`${selectedDate}T00:00:00`).toLocaleDateString())}</h3>
        <ul class="menu-item-list">${menuItems.map(item => `<li><span class="menu-item-mark" aria-hidden="true">${menuFoodIcon(item)}</span><span>${escapeHtml(item)}</span></li>`).join('')}</ul>
    ` : '<p class="no-data">Menu not available for this date.</p>';
    document.getElementById('menuModal').classList.add('is-visible');
}

function parseMenuItems(value) {
    return String(value || '').split(/\r?\n/).map(item => item.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
}

function menuFoodIcon(item) {
    const value = item.toLowerCase();
    if (/tea|coffee|chai/.test(value)) return '☕';
    if (/banana|fruit|apple|orange/.test(value)) return '🍌';
    if (/bread|toast|sandwich/.test(value)) return '🍞';
    if (/roti|chapati|paratha|naan/.test(value)) return '🫓';
    if (/rice|poha|pulao|biryani/.test(value)) return '🍚';
    if (/salad|vegetable|gobi|aloo|sabzi/.test(value)) return '🥗';
    if (/curd|yogurt|raita/.test(value)) return '🥣';
    if (/sweet|dessert|halwa|gulab|kheer/.test(value)) return '🍮';
    if (/dal|rajma|curry|paneer|sambar/.test(value)) return '🍲';
    return '🍽️';
}

function showReview(meal) {
    currentMeal = meal;
    currentRating = 0;
    document.getElementById('reviewTitle').textContent = `Review ${capitalize(meal)}`;
    document.getElementById('reviewText').value = '';
    document.querySelectorAll('.star').forEach(star => star.classList.remove('active'));
    document.getElementById('reviewModal').classList.add('is-visible');
}

function showComplaint(meal) {
    currentMeal = meal;
    document.getElementById('complaintTitle').textContent = `Complaint for ${capitalize(meal)}`;
    document.getElementById('complaintSubject').value = '';
    document.getElementById('complaintText').value = '';
    document.getElementById('complaintImage').value = '';
    document.getElementById('complaintModal').classList.add('is-visible');
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    modal.classList.remove('is-visible');
    modal.setAttribute('aria-hidden', 'true');
    if (modalId === 'qrPassModal' && qrExpiryTimer) { clearTimeout(qrExpiryTimer); qrExpiryTimer = null; }
    if (modalId === 'demoPaymentModal') {
        pendingDemoCheckout = null;
        document.querySelector('#demoPaymentModal form')?.reset();
        document.getElementById('demoPaymentError').textContent = '';
        setDemoPaymentMethod();
    }
}

document.addEventListener('click', event => {
    if (event.target.classList.contains('modal')) closeModal(event.target.id);
});

function setRating(rating) {
    currentRating = rating;
    document.querySelectorAll('.star').forEach((star, index) => {
        star.classList.toggle('active', index < rating);
    });
}

async function submitReview(event) {
    event.preventDefault();

    if (currentRating === 0) {
        alert('Please select a rating');
        return;
    }

    try {
        await api('/api/reviews', {
            method: 'POST',
            body: JSON.stringify({
                meal: currentMeal,
                rating: currentRating,
                comment: document.getElementById('reviewText').value
            })
        });
        alert('Thank you for your review!');
        closeModal('reviewModal');
    } catch (error) {
        alert(error.message);
    }
}

async function submitComplaint(event) {
    event.preventDefault();

    try {
        const imageData = await compressComplaintImage(document.getElementById('complaintImage').files[0]);
        await api('/api/complaints', {
            method: 'POST',
            body: JSON.stringify({
                meal: currentMeal,
                subject: document.getElementById('complaintSubject').value,
                description: document.getElementById('complaintText').value,
                imageData
            })
        });
        alert('Your complaint has been submitted. We will look into it.');
        closeModal('complaintModal');
        await loadMyComplaints();
    } catch (error) {
        alert(error.message);
    }
}

function compressComplaintImage(file) {
    if (!file) return Promise.resolve('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
        return Promise.reject(new Error('Choose a JPEG, PNG, or WebP image under 12 MB.'));
    }
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => {
            URL.revokeObjectURL(objectUrl);
            const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
            canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
            const context = canvas.getContext('2d');
            if (!context) return reject(new Error('Could not process the selected image.'));
            context.drawImage(image, 0, 0, canvas.width, canvas.height);
            let quality = 0.82;
            let dataUrl = canvas.toDataURL('image/jpeg', quality);
            while (dataUrl.length > 440000 && quality > 0.46) {
                quality -= 0.08;
                dataUrl = canvas.toDataURL('image/jpeg', quality);
            }
            if (dataUrl.length > 450000) return reject(new Error('The image is too large after resizing. Choose a smaller photo.'));
            resolve(dataUrl);
        };
        image.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('The selected image could not be read.')); };
        image.src = objectUrl;
    });
}

async function submitAttendance() {
    const date = document.getElementById('bookingDate').value;
    const changes = Object.entries(attendanceData).filter(([meal, choice]) =>
        (savedMealStatuses[meal] === 'booked') !== (choice === 'yes')
    );
    const status = document.getElementById('bookingStatus');
    if (!changes.length) {
        status.textContent = 'No booking changes to save.';
        return;
    }

    const results = await Promise.allSettled(changes.map(([meal, choice]) => api('/api/bookings/me', {
        method: 'PUT',
        body: JSON.stringify({ date, meal, booked: choice === 'yes' })
    })));
    const failures = results.filter(result => result.status === 'rejected');
    await loadBookings();
    status.textContent = failures.length
        ? `${changes.length - failures.length} booking changes saved. ${failures.length} could not be changed: ${failures[0].reason.message}`
        : 'Your meal bookings are saved.';
}

function campusDateKey(date) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: campusTimeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(date);
    const part = type => parts.find(item => item.type === type).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
}

function campusMinutesSinceMidnight(date) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: campusTimeZone,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
    }).formatToParts(date);
    const part = type => Number(parts.find(item => item.type === type).value);
    return part('hour') * 60 + part('minute');
}

function addCalendarDays(dateKey, days) {
    const date = new Date(`${dateKey}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function initializeBookingDate() {
    const input = document.getElementById('bookingDate');
    const today = campusDateKey(new Date());
    input.min = today;
    input.max = addCalendarDays(today, 14);
    input.value = input.min;
}

async function loadBookings() {
    try {
        const { bookings, cutoffs, timeZone, lateBookingsAllowed: canBookLate } = await api('/api/bookings/me');
        campusTimeZone = timeZone || campusTimeZone;
        lateBookingsAllowed = canBookLate === true;
        const date = document.getElementById('bookingDate').value;
        const saved = Object.fromEntries(bookings.filter(row => row.date === date).map(row => [row.meal, row.status]));
        savedMealStatuses = saved;
        const now = new Date();
        const isToday = date === campusDateKey(now);
        qrEligibleMeals = new Set(Object.entries(saved).filter(([, status]) => status === 'booked').map(([meal]) => meal));
        updateQrPassButtons(date, saved);
        const status = document.getElementById('bookingStatus');
        if (isToday && Object.values(cutoffs).every(cutoff => campusMinutesSinceMidnight(now) >= cutoffMinutes(cutoff))) {
            status.textContent = lateBookingsAllowed
                ? 'Today’s cutoffs have passed, but late demo bookings remain open. QR passes can be scanned only on the booked date.'
                : 'Today’s meal cutoffs have passed. Select a future date above to reserve; QR passes can be scanned only on the booked date.';
        } else if (!isToday) {
            status.textContent = 'Reserve saves immediately. Select Cancel, then save your changes. QR passes are valid only on the booked date.';
        }
        for (const meal of ['breakfast', 'lunch', 'snacks', 'dinner']) {
            attendanceData[meal] = saved[meal] === 'booked' ? 'yes' : 'no';
            selectAttendance(meal, attendanceData[meal]);
            const cutoffText = document.getElementById(`${meal}Time`);
            const cutoffPassed = date === campusDateKey(now) && campusMinutesSinceMidnight(now) >= cutoffMinutes(cutoffs[meal]);
            cutoffText.textContent = `Cutoff ${cutoffs[meal]} · ${saved[meal] === 'booked' ? 'Booked' : 'Not booked'}${cutoffPassed && lateBookingsAllowed ? ' · Late demo booking open' : ''}`;
            document.querySelectorAll('.meal-section').forEach(section => {
                if (section.querySelector('h4')?.textContent.toLowerCase() === meal) {
                    section.querySelectorAll('.attendance-btn').forEach(button => { button.disabled = cutoffPassed && !lateBookingsAllowed; });
                }
            });
        }
    } catch (error) {
        document.getElementById('bookingStatus').textContent = error.message;
    }
}

function updateQrPassButtons(date, saved) {
    const now = new Date();
    const today = campusDateKey(now);
    document.querySelectorAll('.meal-section').forEach(section => {
        const meal = section.querySelector('h4')?.textContent.trim().toLowerCase();
        const button = section.querySelector('.qr-pass-btn');
        if (!meal || !button) return;

        const isToday = date === today;
        const isBooked = saved[meal] === 'booked';
        const eligible = isBooked;
        const [cutoffHour, cutoffMinute] = String(bookingCutoffs[meal] || '00:00').split(':').map(Number);
        const cutoffPassed = isToday && campusMinutesSinceMidnight(now) >= cutoffHour * 60 + cutoffMinute;
        button.disabled = !eligible;
        button.textContent = eligible ? 'QR pass' : cutoffPassed && !lateBookingsAllowed ? 'No booking' : 'Save booking first';
        button.title = eligible
            ? `Generate a QR pass for the ${date} ${meal} booking. Staff can scan it only on that date.`
            : cutoffPassed && !lateBookingsAllowed
                    ? `No ${meal} booking was saved before the ${bookingCutoffs[meal]} cutoff.`
                    : `Select Reserve for ${meal}, then save your meal bookings to generate a QR pass.`;
        button.setAttribute('aria-label', button.title);
    });
}

async function bookingDateChanged() {
    await Promise.all([loadBookings(), loadMenu(document.getElementById('bookingDate').value)]);
}

async function loadAnnouncements() {
    try {
        const { notifications, unreadCount } = await api('/api/notifications');
        const container = document.getElementById('studentAnnouncements');
        document.getElementById('announcementUnreadCount').textContent = `${unreadCount} unread`;
        container.innerHTML = notifications.length ? notifications.map(item => `
            <article class="notice-item ${item.read ? 'read' : 'unread'}"><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.body)}</p><small>${new Date(item.createdAt).toLocaleString()} · ${item.read ? 'Read' : 'Unread'}</small>${item.read ? '' : `<button class="mark-notice-read" type="button" ${cspActionAttributes('click', 'markAnnouncementRead', [item.id])}>Mark as read</button>`}</article>
        `).join('') : '<p class="no-data">No current announcements.</p>';
    } catch (error) {
        document.getElementById('studentAnnouncements').textContent = error.message;
    }
}

async function markAnnouncementRead(id) {
    try { await api(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }); await loadAnnouncements(); }
    catch (error) { document.getElementById('studentAnnouncements').textContent = error.message; }
}

async function loadMyComplaints() {
    try {
        const { complaints } = await api('/api/complaints/me');
        const container = document.getElementById('myComplaints');
        container.innerHTML = complaints.length ? complaints.map(item => `
            <article class="notice-item complaint-item"><div class="complaint-item-head"><strong>${escapeHtml(item.subject)}</strong><span class="complaint-status ${escapeHtml(item.status)}">${item.status === 'in_progress' ? 'IN PROGRESS' : item.status.toUpperCase()}</span></div><p>${escapeHtml(item.description)}</p><small>${capitalize(item.meal)} · ${new Date(item.timestamp).toLocaleDateString()}</small>${item.hasAttachment ? `<p><a href="/api/complaints/${encodeURIComponent(item.id)}/image" target="_blank" rel="noopener">View attached photo</a></p>` : ''}${item.response ? `<p class="complaint-response"><strong>MessMate reply:</strong><br>${escapeHtml(item.response)}</p>` : ''}</article>
        `).join('') : '<p class="no-data">No complaints submitted.</p>';
    } catch (error) {
        document.getElementById('myComplaints').textContent = error.message;
    }
}

async function loadPaymentSummary() {
    try {
        const data = await api('/api/payments/me');
        currentPaymentGateway = data.gateway || 'unavailable';
        renderPaymentBill(data.bill);
        renderPaymentHistory(data.history);
    } catch (error) {
        console.error(error);
    }
}

async function loadWallet() {
    try {
        const data = await api('/api/wallet/me');
        walletCurrentBalance = Number(data.balance || 0);
        document.getElementById('walletBalance').textContent = formatCurrency(data.balance);
        document.getElementById('walletNote').textContent = data.note;
        const container = document.getElementById('walletTransactions');
        container.innerHTML = data.transactions.length ? data.transactions.map(row => `<div class="wallet-transaction-row"><span><strong>${escapeHtml(row.kind.replace('_', ' '))}</strong><small>${escapeHtml(row.note)} · ${new Date(row.createdAt).toLocaleDateString()}</small></span><strong>${row.kind === 'credit' ? '+' : '−'}${formatCurrency(row.amount)}</strong></div>`).join('') : '<p class="no-data">No wallet entries yet. An administrator can record a deposit or adjustment.</p>';
        updateWalletPaymentButton();
    } catch (error) {
        document.getElementById('walletTransactions').textContent = error.message;
    }
}

function renderPaymentBill(bill) {
    currentPaymentBill = bill;
    const status = bill.status === 'paid' ? 'paid' : 'pending';
    const statusElement = document.getElementById('paymentStatus');
    const payButton = document.getElementById('payButton');

    document.getElementById('paymentMonth').textContent = bill.label;
    document.getElementById('paymentAmount').textContent = formatCurrency(bill.amount);
    statusElement.textContent = status.toUpperCase();
    statusElement.className = `payment-status ${status}`;
    const unavailable = currentPaymentGateway === 'unavailable';
    const canRepeatDemo = status === 'paid' && bill.provider === 'demo' && currentPaymentGateway === 'demo';
    payButton.disabled = (status === 'paid' && !canRepeatDemo) || unavailable;
    payButton.textContent = canRepeatDemo ? 'Repeat demo payment' : status === 'paid' ? 'Paid' : unavailable ? 'Payment unavailable' : 'Pay Now';
    document.getElementById('paymentModeNote').textContent = unavailable
        ? 'Payment setup required · online checkout is unavailable.'
        : bill.provider === 'demo'
            ? 'Simulated UPI/card checkout · use sample values only; no payment credentials are stored and no money is transferred.'
            : bill.provider === 'wallet'
                ? 'Paid from the MessMate ledger.'
                : 'Online payment via Razorpay.';
    updateWalletPaymentButton();
}

function updateWalletPaymentButton() {
    const button = document.getElementById('walletPayButton');
    const hint = document.getElementById('walletPayHint');
    if (!button || !hint || !currentPaymentBill) return;
    const due = currentPaymentBill.status !== 'paid';
    const canPay = due && walletCurrentBalance >= Number(currentPaymentBill.amount || 0);
    button.disabled = walletPaymentInProgress || !canPay;
    button.textContent = walletPaymentInProgress ? 'Processing wallet payment…' : 'Pay this month’s fee from wallet';
    hint.textContent = !due ? 'This month’s fee is already settled.' : canPay
        ? `Wallet balance covers the ${formatCurrency(currentPaymentBill.amount)} fee.`
        : `Add ${formatCurrency(Math.max(0, currentPaymentBill.amount - walletCurrentBalance))} in administrator-recorded credits to use this option.`;
}

async function payFeeFromWallet() {
    if (walletPaymentInProgress || !currentPaymentBill || currentPaymentBill.status === 'paid') return;
    if (!confirm(`Use ${formatCurrency(currentPaymentBill.amount)} from your MessMate wallet ledger to pay this month’s fee?`)) return;
    walletPaymentInProgress = true;
    updateWalletPaymentButton();
    try {
        const result = await api('/api/payments/wallet', { method: 'POST', body: JSON.stringify({}) });
        renderPaymentBill(result.bill);
        await Promise.all([loadPaymentSummary(), loadWallet()]);
        alert(result.emailNotice || 'Fee payment recorded from your wallet ledger. A receipt was emailed to your verified address.');
    } catch (error) { alert(error.message); }
    finally {
        walletPaymentInProgress = false;
        updateWalletPaymentButton();
    }
}

function renderPaymentHistory(history) {
    const container = document.getElementById('paymentHistory');

    if (!history.length) {
        container.innerHTML = '<p class="no-data">No payments yet</p>';
        return;
    }

    container.innerHTML = history.map(payment => `
        <div class="payment-history-item">
            <div>
                <strong>${escapeHtml(payment.label)}</strong>
                <span>${escapeHtml(payment.provider)}${payment.demoMethod ? ` (${escapeHtml(payment.demoMethod.toUpperCase())})` : ''} · ${escapeHtml(payment.status)}${payment.paidAt ? ` · ${escapeHtml(new Date(payment.paidAt).toLocaleDateString())}` : ''}</span>
                ${payment.status === 'paid' && payment.id ? `<div class="payment-receipt-actions"><a class="payment-receipt-link" href="/api/payments/${encodeURIComponent(payment.id)}/receipt" target="_blank" rel="noopener">View / print receipt</a><button type="button" class="small-action" ${cspActionAttributes('click', 'emailPaymentReceipt', [payment.id])}>Email receipt</button><small id="receiptEmailStatus-${escapeHtml(payment.id)}">${payment.receiptEmailSentAt ? 'Receipt email sent.' : 'Receipt email not sent.'}</small></div>` : ''}
            </div>
            <strong>${formatCurrency(payment.amount)}</strong>
        </div>
    `).join('');
}

function showDemoPayment(checkout) {
    pendingDemoCheckout = checkout;
    document.querySelector('#demoPaymentModal form').reset();
    document.getElementById('demoPaymentAmount').textContent = formatCurrency(checkout.bill.amount);
    document.getElementById('demoPaymentError').textContent = '';
    const modal = document.getElementById('demoPaymentModal');
    modal.classList.add('is-visible');
    modal.setAttribute('aria-hidden', 'false');
    setDemoPaymentMethod();
}

function setDemoPaymentMethod() {
    const method = document.querySelector('input[name="demoPaymentMethod"]:checked')?.value || 'upi';
    const useCard = method === 'card';
    const upiFields = document.getElementById('demoUpiFields');
    const cardFields = document.getElementById('demoCardFields');
    if (!upiFields || !cardFields) return;
    upiFields.hidden = useCard;
    cardFields.hidden = !useCard;
    document.getElementById('demoUpiId').required = !useCard;
    document.getElementById('demoCardNumber').required = useCard;
    document.getElementById('demoCardExpiry').required = useCard;
    document.getElementById('demoCardCvv').required = useCard;
}

async function submitDemoPayment(event) {
    event.preventDefault();
    const errorElement = document.getElementById('demoPaymentError');
    const method = document.querySelector('input[name="demoPaymentMethod"]:checked')?.value;
    if (!pendingDemoCheckout || !['upi', 'card'].includes(method)) {
        errorElement.textContent = 'Start a demo checkout before submitting payment.';
        return;
    }

    if (method === 'upi') {
        const upiId = document.getElementById('demoUpiId').value.trim().toLowerCase();
        if (!/^[a-z0-9._-]{1,30}@demo$/.test(upiId)) {
            errorElement.textContent = 'Use a dummy UPI ID ending in @demo, such as student@demo.';
            return;
        }
    } else {
        const cardNumber = document.getElementById('demoCardNumber').value.replace(/\s+/g, '');
        const expiry = document.getElementById('demoCardExpiry').value.trim();
        const cvv = document.getElementById('demoCardCvv').value.trim();
        const expiryMatch = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
        const now = new Date();
        const expiryYear = expiryMatch ? 2000 + Number(expiryMatch[2]) : 0;
        const expiryMonth = expiryMatch ? Number(expiryMatch[1]) : 0;
        const expired = expiryMatch && (expiryYear < now.getFullYear() ||
            (expiryYear === now.getFullYear() && expiryMonth < now.getMonth() + 1));
        if (cardNumber !== '4111111111111111' || !expiryMatch || expired || !/^\d{3}$/.test(cvv)) {
            errorElement.textContent = 'Use the displayed test card number, a future MM/YY expiry, and any 3-digit CVV.';
            return;
        }
    }

    const paymentRecordId = pendingDemoCheckout.bill.id;
    const submitButton = document.getElementById('demoPaymentSubmit');
    submitButton.disabled = true;
    errorElement.textContent = '';
    document.getElementById('demoUpiId').value = '';
    document.getElementById('demoCardNumber').value = '';
    document.getElementById('demoCardExpiry').value = '';
    document.getElementById('demoCardCvv').value = '';
    try {
        const succeeded = await verifyPayment({ paymentRecordId, demoMethod: method });
        if (succeeded) {
            pendingDemoCheckout = null;
            closeModal('demoPaymentModal');
        }
    } finally {
        submitButton.disabled = false;
        setDemoPaymentMethod();
    }
}

async function payMessFee() {
    if (currentPaymentGateway === 'unavailable') {
        alert('Online payment is unavailable until Razorpay credentials are configured.');
        return;
    }
    const repeatDemoPayment = currentPaymentBill?.status === 'paid' &&
        currentPaymentBill.provider === 'demo' &&
        currentPaymentGateway === 'demo';
    if (currentPaymentBill?.status === 'paid' && !repeatDemoPayment) return;
    if (repeatDemoPayment && !confirm('This fee is already paid. Start a new simulated demo checkout and replace the current demo receipt? No money will be transferred.')) return;
    try {
        const checkout = await api('/api/payments/checkout', {
            method: 'POST',
            body: JSON.stringify({ repeatDemoPayment })
        });

        if (checkout.alreadyPaid) {
            renderPaymentBill(checkout.bill);
            alert('This month is already paid.');
            return;
        }

        if (checkout.gateway === 'razorpay' && !window.Razorpay) {
            alert('Razorpay checkout could not load. Check your internet connection, then refresh and try again.');
            return;
        }

        if (checkout.gateway === 'razorpay') {
            const options = {
                key: checkout.keyId,
                amount: checkout.order.amount,
                currency: checkout.order.currency,
                name: 'MessMate',
                description: `Mess fee for ${checkout.bill.label}`,
                order_id: checkout.order.id,
                prefill: {
                    name: currentUser.userId
                },
                handler: async function(response) {
                    await verifyPayment({
                        paymentRecordId: checkout.bill.id,
                        razorpay_order_id: response.razorpay_order_id,
                        razorpay_payment_id: response.razorpay_payment_id,
                        razorpay_signature: response.razorpay_signature
                    });
                }
            };
            new window.Razorpay(options).open();
            return;
        }

        renderPaymentBill(checkout.bill);
        showDemoPayment(checkout);
    } catch (error) {
        alert(error.message);
    }
}

async function verifyPayment(payload) {
    try {
        const data = await api('/api/payments/verify', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        renderPaymentBill(data.bill);
        await loadPaymentSummary();
        alert(data.emailNotice || 'Payment completed successfully. A receipt was emailed to your verified address.');
        return true;
    } catch (error) {
        alert(error.message);
        return false;
    }
}

async function emailPaymentReceipt(paymentId) {
    const status = document.getElementById(`receiptEmailStatus-${paymentId}`);
    if (status) status.textContent = 'Sending receipt email…';
    try {
        await api(`/api/payments/${encodeURIComponent(paymentId)}/receipt/email`, { method: 'POST' });
        if (status) status.textContent = 'Receipt email sent.';
    } catch (error) {
        if (status) status.textContent = error.message;
    }
}

async function logout() {
    window.MessMateLive?.disconnect();
    try {
        await api('/api/auth/logout', { method: 'POST' });
    } catch {
        // Clear local auth even if the server session has already expired.
    }
    clearAuth();
    window.location.replace('index.html');
}

function clearAuth() {
    localStorage.removeItem('userInfo');
    sessionStorage.removeItem('userInfo');
}

function capitalize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatCurrency(amount) {
    return `Rs. ${Number(amount || 0).toLocaleString('en-IN')}`;
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[char]));
}

let liveRefreshTimer = null;
window.addEventListener('messmate:update', () => {
    if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
    liveRefreshTimer = setTimeout(() => {
        Promise.all([loadBookings(), loadAnnouncements(), loadMyComplaints(), loadPaymentSummary(), loadWallet(), loadMenu()]);
    }, 250);
});
