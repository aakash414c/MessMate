(() => {
    const button = document.getElementById('pushSubscribeButton');
    const status = document.getElementById('pushSubscribeStatus');
    if (!button || !status) return;

    let registration;
    let pushConfig;
    let subscription;
    let ready = false;
    let busy = false;

    async function request(url, options = {}) {
        const response = await fetch(url, {
            credentials: 'same-origin',
            ...options,
            headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Could not update notification settings.');
        return data;
    }

    function updateButton() {
        button.disabled = !ready || busy;
        button.textContent = subscription
            ? Notification.permission === 'granted' ? 'Disable alerts' : 'Remove saved alert subscription'
            : Notification.permission === 'denied' ? 'How to unblock alerts' : 'Enable alerts';
        button.title = Notification.permission === 'denied'
            ? 'Allow notifications in this site’s browser settings, then return here.'
            : '';
    }

    function refreshPermissionStatus() {
        if (!ready) return;
        updateButton();
        status.textContent = Notification.permission === 'denied'
            ? 'Alerts are blocked by your browser. Open the site settings beside the address bar, set Notifications to Allow, then return and click this button.'
            : subscription
                ? 'Browser alerts are enabled on this device.'
                : 'Get new mess announcements as browser alerts.';
    }

    button.addEventListener('click', async () => {
        busy = true;
        updateButton();
        try {
            if (subscription) {
                await request('/api/push/subscriptions', {
                    method: 'DELETE',
                    body: JSON.stringify({ endpoint: subscription.endpoint })
                });
                await subscription.unsubscribe();
                subscription = null;
                status.textContent = 'Browser alerts are disabled on this device.';
            } else {
                if (Notification.permission === 'denied') {
                    throw new Error('Alerts are blocked by your browser. Open the site settings beside the address bar, set Notifications to Allow, then return and click this button.');
                }
                const permission = await Notification.requestPermission();
                if (permission !== 'granted') throw new Error('Notification permission was not granted.');
                const newSubscription = await registration.pushManager.subscribe({
                    userVisibleOnly: true,
                    applicationServerKey: decodeApplicationKey(pushConfig.publicKey)
                });
                await request('/api/push/subscriptions', {
                    method: 'POST',
                    body: JSON.stringify({ subscription: newSubscription.toJSON() })
                });
                subscription = newSubscription;
                status.textContent = 'Browser alerts are enabled on this device.';
            }
        } catch (error) {
            status.textContent = error.message;
        } finally {
            busy = false;
            updateButton();
        }
    });

    function decodeApplicationKey(value) {
        const padding = '='.repeat((4 - value.length % 4) % 4);
        const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
        return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    }

    (async () => {
        if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
            status.textContent = 'This browser does not support push notifications.';
            return;
        }
        try {
            pushConfig = await request('/api/push/config');
            if (!pushConfig.enabled) {
                status.textContent = 'Alerts are not configured on this server. Set a matching VAPID public/private key pair, then restart the app.';
                return;
            }
            registration = await navigator.serviceWorker.register('/service-worker.js');
            subscription = await registration.pushManager.getSubscription();
            ready = true;
            refreshPermissionStatus();
            window.addEventListener('focus', refreshPermissionStatus);
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') refreshPermissionStatus();
            });
        } catch (error) {
            status.textContent = error.message;
        }
    })();
})();
