const axios = require('axios');

class PresenceDetector {
    constructor(localStorage, options = {}) {
        this.localStorage = localStorage;
        this.apiUrl = options.apiUrl || 'http://127.0.0.1:8001/status';
        this.checkInterval = options.checkInterval || 5000;

        this.timer = null;
        this.isRunning = false;

        this.isPresent = false;
        this.presentStart = null;
    }

    start() {
        if (this.isRunning) return;

        this.isRunning = true;
        this.check();

        console.log('[PresenceDetector] Started');
    }

    stop() {
        this.isRunning = false;
        if (this.timer) clearTimeout(this.timer);

        this.finalizePresence();
    }

    pause() {
        this.stop();
    }

    resume() {
        this.start();
    }

    async check() {
        if (!this.isRunning) return;

        try {
            const res = await axios.get(this.apiUrl);
            const state = res.data.state;

            if (state === 'present') {
                if (!this.isPresent) {
                    this.isPresent = true;
                    this.presentStart = new Date();
                    console.log('[PresenceDetector] User present');
                } else {
                    // Chunk record every 60 seconds to support live updates
                    const currentDuration = Math.floor((new Date() - this.presentStart) / 1000);
                    if (currentDuration >= 60) {
                        this.finalizePresence();
                        this.isPresent = true;
                        this.presentStart = new Date();
                    }
                }
            } else {
                if (this.isPresent) {
                    this.finalizePresence();
                    console.log('[PresenceDetector] User not present');
                }
            }
        } catch (err) {
            console.error('[PresenceDetector] Error:', err.message);
        }

        this.timer = setTimeout(() => this.check(), this.checkInterval);
    }

    finalizePresence() {
        if (this.isPresent && this.presentStart) {
            const end = new Date();
            const durationSec = Math.floor((end - this.presentStart) / 1000);

            const record = {
                state: 'present',
                start_ts: this.presentStart.toISOString(),
                end_ts: end.toISOString(),
                duration_sec: durationSec
            };

            this.localStorage.savePresenceInterval(record);

            this.isPresent = false;
            this.presentStart = null;
        }
    }
}

module.exports = { PresenceDetector };