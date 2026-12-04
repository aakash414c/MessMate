(() => {
    const widget = document.createElement('div');
    widget.className = 'support-chat-widget';
    widget.innerHTML = `
        <section class="support-chat-panel" id="supportChatPanel" aria-labelledby="supportChatTitle" hidden>
            <header class="support-chat-header">
                <div class="support-chat-agent">
                    <span class="support-chat-avatar" aria-hidden="true">
                        <svg viewBox="0 0 54 54" focusable="false">
                            <path d="M27 11v5" stroke="#d8f1e4" stroke-width="2.5" stroke-linecap="round"/>
                            <circle class="support-chat-bot-antenna" cx="27" cy="8" r="4" fill="#f4cb69"/>
                            <rect x="7" y="15" width="40" height="33" rx="13" fill="#d8f1e4"/>
                            <rect x="12" y="20" width="30" height="22" rx="9" fill="#fff"/>
                            <ellipse class="support-chat-bot-eye" cx="21" cy="29" rx="2.3" ry="3.2" fill="#174b3a"/>
                            <ellipse class="support-chat-bot-eye" cx="33" cy="29" rx="2.3" ry="3.2" fill="#174b3a"/>
                            <circle cx="16" cy="34" r="2" fill="#f2a9a0" opacity=".8"/>
                            <circle cx="38" cy="34" r="2" fill="#f2a9a0" opacity=".8"/>
                            <path d="M22 35q5 5 10 0" fill="none" stroke="#25805a" stroke-width="2" stroke-linecap="round"/>
                        </svg>
                    </span>
                    <div>
                        <h2 id="supportChatTitle">MessMate support</h2>
                        <p id="supportChatMode">Support assistant</p>
                    </div>
                </div>
                <button class="support-chat-close" id="supportChatClose" type="button" aria-label="Close support chat">&times;</button>
            </header>
            <p class="support-chat-privacy">When Gemini is configured, messages are sent to Google and aren’t saved by MessMate; Google’s free-tier terms may allow submitted content to improve its products. Without Gemini credentials, a local guide answers common questions. Don’t share passwords, payment details, or sensitive personal information. The assistant can’t view account records.</p>
            <div class="support-chat-messages" id="supportChatMessages" role="log" aria-live="polite" aria-relevant="additions">
                <p class="support-chat-message assistant">Hi! I’m MessMate support. I can help with using the website, meal bookings, menus, complaints, fees, and other common questions. What can I help with?</p>
            </div>
            <form class="support-chat-form" id="supportChatForm">
                <label class="support-chat-sr-only" for="supportChatInput">Your question</label>
                <textarea id="supportChatInput" maxlength="1200" rows="2" placeholder="Type your question…" required></textarea>
                <button id="supportChatSend" type="submit">Send</button>
            </form>
            <p class="support-chat-status" id="supportChatStatus" role="status" aria-live="polite"></p>
        </section>
        <button class="support-chat-launcher" id="supportChatLauncher" type="button" aria-expanded="false" aria-controls="supportChatPanel">
            <span aria-hidden="true">✦</span> Chat support
        </button>
    `;
    document.body.append(widget);

    const panel = widget.querySelector('#supportChatPanel');
    const launcher = widget.querySelector('#supportChatLauncher');
    const closeButton = widget.querySelector('#supportChatClose');
    const form = widget.querySelector('#supportChatForm');
    const input = widget.querySelector('#supportChatInput');
    const sendButton = widget.querySelector('#supportChatSend');
    const messagesElement = widget.querySelector('#supportChatMessages');
    const statusElement = widget.querySelector('#supportChatStatus');
    const modeElement = widget.querySelector('#supportChatMode');
    const history = [];

    function setOpen(open) {
        panel.hidden = !open;
        launcher.setAttribute('aria-expanded', String(open));
        if (open) input.focus();
        else launcher.focus();
    }

    function appendMessage(role, text) {
        const message = document.createElement('p');
        message.className = `support-chat-message ${role}`;
        message.textContent = text;
        messagesElement.append(message);
        messagesElement.scrollTop = messagesElement.scrollHeight;
    }

    launcher.addEventListener('click', () => setOpen(panel.hidden));
    closeButton.addEventListener('click', () => setOpen(false));
    panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') setOpen(false);
    });

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const content = input.value.trim();
        if (!content || sendButton.disabled) return;

        appendMessage('user', content);
        input.value = '';
        statusElement.textContent = 'Thinking…';
        sendButton.disabled = true;

        try {
            const response = await fetch('/api/support-chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messages: [...history, { role: 'user', content }] })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.message || 'The support chat could not answer right now.');
            if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('The support chat returned an empty answer. Please try again.');

            const reply = data.reply.trim();
            history.push({ role: 'user', content }, { role: 'assistant', content: reply });
            if (history.length > 8) history.splice(0, history.length - 8);
            appendMessage('assistant', reply);
            modeElement.textContent = data.mode === 'local' ? 'Local help' : 'Gemini AI';
            statusElement.textContent = '';
        } catch (error) {
            statusElement.textContent = error instanceof Error ? error.message : 'The support chat could not answer right now.';
        } finally {
            sendButton.disabled = false;
            input.focus();
        }
    });
})();
