let currentLoginType = 'student';
let loginChallengeId = '';
let signupChallengeId = '';

function setInputGroupState(groupId, hidden) {
    const group = document.getElementById(groupId);
    if (!group) return;
    group.hidden = hidden;
    group.querySelectorAll('input').forEach(input => {
        input.disabled = hidden;
    });
}

function showLoginModal(type = 'student') {
    const modal = document.getElementById('loginModal');
    modal.classList.add('is-visible');
    modal.setAttribute('aria-hidden', 'false');
    switchLoginType(type);
}

function closeLoginModal() {
    const modal = document.getElementById('loginModal');
    modal.classList.remove('is-visible');
    modal.setAttribute('aria-hidden', 'true');
    document.getElementById('userId').value = '';
    document.getElementById('password').value = '';
    document.getElementById('loginEmail').value = '';
    document.getElementById('loginOtp').value = '';
    document.getElementById('loginOtp').required = false;
    loginChallengeId = '';
    setInputGroupState('loginCredentials', false);
    setInputGroupState('loginOtpGroup', true);
    document.getElementById('loginSubmit').textContent = 'LOGIN';
}

function toggleMobileMenu(shouldOpen) {
    const navLinks = document.querySelector('.nav-links');
    const toggle = document.querySelector('.nav-toggle');

    if (!navLinks || !toggle) return;

    const isOpen = typeof shouldOpen === 'boolean' ? shouldOpen : !navLinks.classList.contains('is-open');
    navLinks.classList.toggle('is-open', isOpen);
    toggle.classList.toggle('is-open', isOpen);
    toggle.setAttribute('aria-expanded', String(isOpen));
    toggle.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
}

document.querySelector('.nav-links')?.addEventListener('click', event => {
    if (event.target.closest('a')) toggleMobileMenu(false);
});

document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.querySelector('.nav-links.is-open')) toggleMobileMenu(false);
});

document.addEventListener('click', event => {
    if (event.target === document.getElementById('loginModal')) closeLoginModal();
});

window.registerCspAction('scroll-to-features', () => {
    document.getElementById('features').scrollIntoView({ behavior: 'smooth' });
});

window.registerCspAction('remember-student-login', () => {
    sessionStorage.setItem('openStudentLogin', 'true');
});

function scrollToFeatures() {
    document.getElementById('features').scrollIntoView({ behavior: 'smooth' });
}

function rememberStudentLogin() {
    sessionStorage.setItem('openStudentLogin', 'true');
}

function switchLoginType(type) {
    if (type !== currentLoginType && loginChallengeId) {
        loginChallengeId = '';
        document.getElementById('loginOtp').value = '';
        document.getElementById('loginOtp').required = false;
        setInputGroupState('loginCredentials', false);
        setInputGroupState('loginOtpGroup', true);
        document.getElementById('loginSubmit').textContent = 'LOGIN';
    }
    currentLoginType = type;

    document.querySelectorAll('.type-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.type === type);
    });

    const hints = {
        student: 'Example: 240010130009',
        staff: 'Example: BH4256854',
        manager: 'Example: BH4256838',
        admin: 'Example: BH4256836'
    };
    document.getElementById('userIdHint').textContent = hints[type] || '';
}

async function handleLogin(event) {
    event.preventDefault();

    const rememberMe = document.getElementById('rememberMe').checked;

    try {
        const verificationStep = Boolean(loginChallengeId);
        const response = await fetch(verificationStep ? '/api/auth/login/verify' : '/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(verificationStep
                ? { challengeId: loginChallengeId, code: document.getElementById('loginOtp').value.trim() }
                : {
                    userId: document.getElementById('userId').value.trim(),
                    password: document.getElementById('password').value,
                    type: currentLoginType,
                    email: document.getElementById('loginEmail').value.trim()
                })
        });

        const data = await response.json();

        if (response.status === 202 && data.requiresOtp) {
            loginChallengeId = data.challengeId;
            setInputGroupState('loginCredentials', true);
            setInputGroupState('loginOtpGroup', false);
            document.getElementById('loginOtp').required = true;
            document.getElementById('loginOtpHint').textContent = `Enter the code sent to ${data.email}. It expires in 10 minutes.`;
            document.getElementById('loginSubmit').textContent = 'VERIFY EMAIL CODE';
            document.getElementById('loginOtp').focus();
            return;
        }

        if (!response.ok) {
            alert(data.message || 'Login failed.');
            return;
        }

        const userInfo = { ...data.user, loginTime: new Date().toISOString() };
        const storage = rememberMe ? localStorage : sessionStorage;
        storage.setItem('userInfo', JSON.stringify(userInfo));

        if (currentLoginType === 'student') {
            window.location.href = 'student-dashboard.html';
        } else if (currentLoginType === 'manager') {
            window.location.href = 'manager-dashboard.html';
        } else if (currentLoginType === 'staff') {
            window.location.href = 'staff-dashboard.html';
        } else {
            window.location.href = 'admin-dashboard.html';
        }
    } catch (error) {
        alert('Unable to connect to MessMate. Check that the server is running.');
    }
}

async function handleSignup(event) {
    event.preventDefault();
    const message = document.getElementById('signupMessage');
    const submit = document.getElementById('signupSubmit');
    const verificationStep = Boolean(signupChallengeId);
    if (!verificationStep) {
        const password = document.getElementById('signupPassword').value;
        if (password !== document.getElementById('signupConfirmPassword').value) {
            message.textContent = 'The passwords do not match.';
            return;
        }
    }
    message.textContent = verificationStep ? 'Verifying your email…' : 'Sending your verification code…';
    submit.disabled = true;
    try {
        const response = await fetch(verificationStep ? '/api/auth/register/verify' : '/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(verificationStep
                ? { challengeId: signupChallengeId, code: document.getElementById('signupOtp').value.trim() }
                : {
                    userId: document.getElementById('signupStudentId').value.trim(),
                    email: document.getElementById('signupEmail').value.trim(),
                    password: document.getElementById('signupPassword').value
                })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to create the account.');
        if (response.status === 202 && data.requiresOtp) {
            signupChallengeId = data.challengeId;
            setInputGroupState('signupCredentials', true);
            setInputGroupState('signupOtpGroup', false);
            document.getElementById('signupOtp').required = true;
            document.getElementById('signupOtpHint').textContent = `Enter the code sent to ${data.email}. It expires in 10 minutes.`;
            submit.textContent = 'Verify email and create account';
            document.getElementById('signupRestart').hidden = false;
            document.getElementById('signupOtp').focus();
            message.textContent = 'Verification code sent. Check your email.';
            return;
        }
        sessionStorage.setItem('userInfo', JSON.stringify({ ...data.user, loginTime: new Date().toISOString() }));
        message.textContent = 'Account created. Opening your student dashboard…';
        window.location.href = 'student-dashboard.html';
    } catch (error) {
        message.textContent = error.message || 'Unable to connect to MessMate.';
    } finally {
        submit.disabled = false;
    }
}

function restartSignup() {
    signupChallengeId = '';
    setInputGroupState('signupCredentials', false);
    setInputGroupState('signupOtpGroup', true);
    document.getElementById('signupOtp').value = '';
    document.getElementById('signupOtp').required = false;
    document.getElementById('signupSubmit').textContent = 'Create student account';
    document.getElementById('signupRestart').hidden = true;
    document.getElementById('signupMessage').textContent = 'Update your details and submit to request a new code.';
}

document.addEventListener('DOMContentLoaded', function() {
    if (sessionStorage.getItem('openStudentLogin') === 'true') {
        sessionStorage.removeItem('openStudentLogin');
        showLoginModal('student');
    }
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', function(e) {
            e.preventDefault();
            const target = document.querySelector(this.getAttribute('href'));

            if (target) {
                target.scrollIntoView({ behavior: 'smooth' });
            }

            const navLinks = document.querySelector('.nav-links');
            const toggle = document.querySelector('.nav-toggle');
            if (navLinks && toggle) {
                navLinks.classList.remove('is-open');
                toggle.classList.remove('is-open');
                toggle.setAttribute('aria-expanded', 'false');
            }
        });
    });
});
