(() => {
    const allowedActions = new Set([
        'closeLoginModal', 'showLoginModal', 'switchLoginType', 'toggleMobileMenu', 'handleLogin', 'showReview',
        'createAccount', 'filterComplaints', 'filterPaymentList', 'filterReviews', 'loadUsers',
        'closeModal', 'loadPayments', 'logout', 'refreshData', 'resolveComplaint', 'switchTab',
        'renderInventoryData', 'renderWasteData', 'renderDutyData', 'renderSupplierData',
        'renderPurchaseOrderData', 'renderComplaintData', 'recordTransaction',
        'resolveVisibleComplaints', 'updateVisibleDuties', 'createDuty', 'createInventoryItem',
        'createPurchaseOrder', 'createSupplier', 'publishAnnouncement', 'recordWaste',
        'handleSignup', 'restartSignup', 'replyToComplaint', 'replyToReview', 'emailPaymentReceipt',
        'startQrScanner', 'stopQrScanner', 'refreshCounts', 'updateMenu',
        'loadMenu', 'loadWeeklyMenu', 'clearDateMenu', 'updateWeeklyMenu', 'clearWeeklyMenu', 'recordCheckIn',
        'bookingDateChanged', 'setDemoPaymentMethod', 'payFeeFromWallet', 'payMessFee',
        'reserveMeal', 'selectAttendance', 'setRating', 'showComplaint', 'showMenu', 'showQrPass',
        'submitAttendance', 'submitComplaint', 'submitDemoPayment', 'submitReview',
        'changeAccountRole', 'creditStudentWallet', 'viewComplaint', 'quickResolve',
        'updateInventoryItem', 'setComplaintStatus', 'receivePurchaseOrder',
        'updateComplaintStatus', 'updateDutyStatus', 'markAnnouncementRead',
        'scroll-to-features', 'remember-student-login', 'show-current-qr-pass',
        'render-inventory-data', 'render-waste-data', 'render-duty-data',
        'render-supplier-data', 'render-purchase-order-data', 'render-complaint-data'
    ]);
    const customActions = new Map();

    window.registerCspAction = (name, handler) => {
        if (!allowedActions.has(name) || typeof handler !== 'function') {
            throw new Error(`Unsupported CSP action registration: ${name}`);
        }
        customActions.set(name, handler);
    };

    window.cspActionAttributes = (eventType, name, args = []) => {
        if (!['click', 'submit', 'change', 'input'].includes(eventType) || !allowedActions.has(name)) {
            throw new Error(`Unsupported CSP action: ${name}`);
        }
        const attributes = `data-csp-event="${eventType}" data-csp-action="${name}"`;
        if (!args.length) return attributes;
        const encodedArgs = JSON.stringify(args).replace(/[&<>"']/g, character => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        })[character]);
        return `${attributes} data-csp-args="${encodedArgs}"`;
    };

    function decodeArguments(element, event) {
        const args = element.dataset.cspArgs ? JSON.parse(element.dataset.cspArgs) : [];
        return args.map(argument => {
            if (!argument || typeof argument !== 'object') return argument;
            if (argument.type === 'event') return event;
            if (argument.type === 'value') return event.target.value;
            if (argument.type === 'element') return event.target;
            throw new Error('Unsupported CSP action argument.');
        });
    }

    for (const eventType of ['click', 'submit', 'change', 'input']) {
        document.addEventListener(eventType, event => {
            const element = event.target.closest(`[data-csp-event="${eventType}"][data-csp-action]`);
            if (!element) return;
            if (eventType === 'submit') event.preventDefault();

            const { cspAction: name } = element.dataset;
            if (!allowedActions.has(name)) {
                console.error(`Blocked unknown CSP action: ${name}`);
                return;
            }

            try {
                const args = decodeArguments(element, event);
                const handler = customActions.get(name) || window[name];
                if (typeof handler !== 'function') throw new Error(`CSP action is unavailable: ${name}`);
                handler(...args);
            } catch (error) {
                console.error(`Could not run CSP action "${name}".`, error);
            }
        });
    }
})();
