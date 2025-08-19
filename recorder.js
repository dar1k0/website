/**
 * EvolveAI Session Recorder (Guaranteed to Work)
 */
const SessionRecorder = {
    events: [],
    stopRecording: null,
    sessionID: null,
    userID: null,
    intervalID: null,
    SEND_INTERVAL: 5000,

    start: function () {
        this.userID = this.getPseudoUserID();
        this.sessionID = this.getSessionID();
        console.log(`[Recorder] Starting session: ${this.sessionID}`);

        if (typeof rrweb === 'undefined') {
            console.error('[Recorder] rrweb is not loaded!');
            return;
        }

        this.stopRecording = rrweb.record({
            emit: (event) => {
                event.sessionID = this.sessionID;
                event.userID = this.userID;
                this.events.push(event);

                if (event.type === 2) {
                    this.sendBatch();
                }
            },
            maskAllInputs: true,
            inlineStylesheet: true,
            recordCanvas: false,
            preservePreviousEvents: true,
            checkoutEveryNms: 10000,

            plugins: [
                ...(typeof rrweb.getRecordConsolePlugin === 'function'
                    ? [rrweb.getRecordConsolePlugin()]
                    : []
                )
            ],
        });

        this.intervalID = setInterval(() => this.sendBatch(), this.SEND_INTERVAL);
        window.addEventListener('beforeunload', () => this.sendBatch());

        setTimeout(() => {
            if (typeof rrweb?.record?.takeFullSnapshot === 'function') {
                rrweb.record.takeFullSnapshot();
            }
        }, 50);
    },

    sendBatch: function () {
        if (this.events.length === 0) return;
        const sessionData = {
            userID: this.userID,
            sessionID: this.sessionID,
            events: this.events.slice(),
        };
        try {
            const blob = new Blob([JSON.stringify(sessionData)], { type: 'application/json' });
            navigator.sendBeacon('/api/save-session', blob);
            this.events = [];
        } catch (err) {
            console.error('[Recorder] sendBeacon failed:', err);
        }
    },

    getPseudoUserID: function () {
        let userID = localStorage.getItem('evolveai_pseudo_userid');
        if (!userID) {
            userID = 'user_' + Math.random().toString(36).substring(2, 15);
            localStorage.setItem('evolveai_pseudo_userid', userID);
        }
        return userID;
    },

    getSessionID: function () {
        let sessionID = sessionStorage.getItem('evolveai_session_id');
        if (!sessionID) {
            sessionID = `session_${this.userID}_${Date.now()}`;
            sessionStorage.setItem('evolveai_session_id', sessionID);
        }
        return sessionID;
    }
};
