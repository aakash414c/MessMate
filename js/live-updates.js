(() => {
    let source = null;
    let pollingTimer = null;

    async function pollAuthAndRefresh() {
        try {
            const response = await fetch('/api/auth/me', { cache: 'no-store', headers: { Accept: 'application/json' } });
            if (!response.ok) {
                if (response.status === 401) {
                    indicator('offline', 'Sign in required');
                    stopPolling();
                }
                return;
            }
            indicator('live', 'Live · polling');
            window.dispatchEvent(new CustomEvent('messmate:update', { detail: { event: 'poll', timestamp: new Date().toISOString() } }));
        } catch (_) {
            indicator('offline', 'Reconnecting live updates');
        }
    }

    function startPolling() {
        if (pollingTimer) return;
        pollAuthAndRefresh();
        pollingTimer = setInterval(pollAuthAndRefresh, 15000);
    }

    function stopPolling() {
        if (pollingTimer) clearInterval(pollingTimer);
        pollingTimer = null;
    }

    function indicator(state, text) {
        ensureStyles();
        let node = document.getElementById('liveConnectionStatus');
        if (!node) {
            node = document.createElement('div');
            node.id = 'liveConnectionStatus';
            node.setAttribute('role', 'status');
            node.setAttribute('aria-live', 'polite');
            document.body.appendChild(node);
        }
        node.dataset.state = state;
        node.innerHTML = `<span aria-hidden="true"></span>${text}`;
    }

    function connect() {
        if (source) source.close();
        indicator('connecting', 'Connecting live updates');
        startPolling();
        source = new EventSource('/api/events', { withCredentials: true });

        source.addEventListener('connected', () => {
            indicator('live', 'Live updates connected');
            stopPolling();
        });
        source.addEventListener('update', (event) => {
            let payload = {};
            try { payload = JSON.parse(event.data); } catch (_) {}
            window.dispatchEvent(new CustomEvent('messmate:update', { detail: payload }));
            indicator('live', 'Live · updated just now');
        });
        source.onerror = () => {
            indicator('offline', 'Reconnecting live updates');
            startPolling();
        };
    }

    function ensureStyles() {
        if (document.getElementById('liveUpdateStyles')) return;
        const style = document.createElement('style');
        style.id = 'liveUpdateStyles';
        style.textContent = `#liveConnectionStatus{position:fixed;right:18px;bottom:18px;z-index:3000;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:999px;background:#17372f;color:#fff;font-size:.78rem;font-weight:700;box-shadow:0 8px 24px rgba(20,40,34,.18);transition:.2s}#liveConnectionStatus span{width:8px;height:8px;border-radius:50%;background:#ffc857}#liveConnectionStatus[data-state="live"] span{background:#67d391;box-shadow:0 0 0 4px rgba(103,211,145,.15)}#liveConnectionStatus[data-state="offline"] span{background:#ff7a66}@media(max-width:600px){#liveConnectionStatus{right:10px;bottom:10px}}@media(prefers-reduced-motion:reduce){#liveConnectionStatus{transition:none}}`;
        document.head.appendChild(style);
    }

    window.MessMateLive = {
        connect,
        disconnect() {
            stopPolling();
            if (source) source.close();
            source = null;
            indicator('offline', 'Live updates paused');
        }
    };

    function start() {
        let stored = null;
        try {
            stored = JSON.parse(localStorage.getItem('userInfo') || sessionStorage.getItem('userInfo') || 'null');
        } catch (_) {}
        if (stored?.type) connect();
        ensureStyles();
    }

    if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
})();
