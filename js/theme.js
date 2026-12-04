(() => {
    const preferenceKey = 'messmate-theme';
    const root = document.documentElement;
    const systemPreference = window.matchMedia('(prefers-color-scheme: dark)');
    let savedPreference = null;
    let currentTheme;
    let toggle;
    let syncStatus;
    let hasAccount = false;
    let preferenceVersion = 0;
    let accountSyncQueue = Promise.resolve();

    function validTheme(value) {
        return value === 'light' || value === 'dark';
    }

    function saveLocalPreference(theme) {
        try {
            window.localStorage.setItem(preferenceKey, theme);
        } catch (error) {
            console.warn('Theme preference could not be saved to local storage.', error);
        }
    }

    try {
        const saved = window.localStorage.getItem(preferenceKey);
        if (saved === 'light' || saved === 'dark') savedPreference = saved;
    } catch (error) {
        console.warn('Theme preference could not be read from local storage.', error);
    }

    currentTheme = savedPreference || (systemPreference.matches ? 'dark' : 'light');

    function applyTheme(theme) {
        currentTheme = theme;
        root.dataset.theme = theme;

        const themeColor = document.querySelector('meta[name="theme-color"]');
        if (themeColor) themeColor.content = theme === 'dark' ? '#141b17' : '#174b3a';

        if (toggle) {
            const isDark = theme === 'dark';
            toggle.setAttribute('aria-pressed', String(isDark));
            toggle.setAttribute('aria-label', `Switch to ${isDark ? 'light' : 'dark'} theme`);
            toggle.querySelector('.theme-toggle-icon').textContent = isDark ? '☀' : '☾';
            toggle.querySelector('.theme-toggle-label').textContent = isDark ? 'Light mode' : 'Dark mode';
        }
    }

    applyTheme(currentTheme);

    async function loadAccountPreference() {
        if (!navigator.onLine) return;
        try {
            const response = await fetch('/api/preferences/theme', { credentials: 'same-origin' });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.message || 'Could not load the account theme preference.');
            hasAccount = data.authenticated === true;
            if (validTheme(data.themePreference) && preferenceVersion === 0) {
                savedPreference = data.themePreference;
                saveLocalPreference(savedPreference);
                applyTheme(savedPreference);
            }
        } catch (error) {
            console.warn('Theme preference could not be loaded from the account.', error);
            if (syncStatus) syncStatus.textContent = 'Using this browser’s saved theme because account preferences could not be loaded.';
        }
    }

    loadAccountPreference();

    const handleSystemPreference = event => {
        if (savedPreference === null) applyTheme(event.matches ? 'dark' : 'light');
    };

    if (typeof systemPreference.addEventListener === 'function') {
        systemPreference.addEventListener('change', handleSystemPreference);
    } else if (typeof systemPreference.addListener === 'function') {
        systemPreference.addListener(handleSystemPreference);
    }

    document.addEventListener('DOMContentLoaded', () => {
        toggle = document.createElement('button');
        toggle.className = 'theme-toggle';
        toggle.id = 'themeToggle';
        toggle.type = 'button';
        toggle.setAttribute('aria-pressed', 'false');
        toggle.innerHTML = '<span class="theme-toggle-icon" aria-hidden="true"></span><span class="theme-toggle-label"></span>';
        document.body.append(toggle);
        syncStatus = document.createElement('span');
        syncStatus.className = 'theme-sync-status';
        syncStatus.setAttribute('role', 'status');
        syncStatus.setAttribute('aria-live', 'polite');
        document.body.append(syncStatus);
        applyTheme(currentTheme);

        toggle.addEventListener('click', () => {
            const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
            savedPreference = nextTheme;
            preferenceVersion += 1;
            applyTheme(nextTheme);
            saveLocalPreference(nextTheme);

            if (hasAccount) {
                syncStatus.textContent = 'Saving theme preference to your account…';
                accountSyncQueue = accountSyncQueue.then(async () => {
                    const response = await fetch('/api/preferences/theme', {
                        method: 'PUT',
                        credentials: 'same-origin',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ theme: nextTheme })
                    });
                    const data = await response.json().catch(() => ({}));
                    if (!response.ok) throw new Error(data.message || 'Could not save your account theme preference.');
                    syncStatus.textContent = 'Theme preference saved to your account.';
                }).catch(error => {
                    syncStatus.textContent = 'Theme changed in this browser, but could not be saved to your account.';
                    console.error('Theme preference could not be saved to the account.', error);
                });
            } else {
                syncStatus.textContent = 'Theme preference saved in this browser.';
            }
        });
    });
})();
