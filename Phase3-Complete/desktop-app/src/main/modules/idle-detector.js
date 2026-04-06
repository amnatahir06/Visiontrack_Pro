/**
 * Idle Detector Module
 * Detects inactivity based on camera presence
 * Privacy: Only tracks idle intervals based on webcam
 */
const axios = require('axios');

class IdleDetector {
    constructor(localStorage, options = {}) {
        this.localStorage = localStorage;
        this.idleThreshold = options.idleThreshold || 120; // 2 minutes in seconds
        this.checkInterval = options.checkInterval || 5000; // Check every 5 seconds
        
        this.isRunning = false;
        this.isPaused = false;
        this.timer = null;
        
        this.isIdle = false;
        this.idleStart = null;
    }

    start() {
        if (this.isRunning) return;
        
        this.isRunning = true;
        this.isPaused = false;
        this.check();
        
        console.log('[IdleDetector] Started with threshold:', this.idleThreshold, 'seconds');
    }

    stop() {
        if (!this.isRunning) return;
        
        this.isRunning = false;
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        
        // Save final idle interval if any
        this.finalizeIdleInterval();
        
        console.log('[IdleDetector] Stopped');
    }

    pause() {
        this.isPaused = true;
        this.finalizeIdleInterval();
        console.log('[IdleDetector] Paused');
    }

    resume() {
        this.isPaused = false;
        console.log('[IdleDetector] Resumed');
    }

    async check() {
        if (!this.isRunning) return;
        
        if (!this.isPaused) {
            try {
                // Check camera status for presence/idle
                const res = await axios.get('http://127.0.0.1:8001/status');
                const state = res.data.state;
                
                if (state !== 'present') {
                    // User is not in front of camera -> Idle
                    if (!this.isIdle) {
                        this.isIdle = true;
                        this.idleStart = new Date();
                        console.log('[IdleDetector] Camera idle started');
                    } else {
                        // Chunk record every 60 seconds to support live updates
                        const currentDuration = Math.floor((new Date() - this.idleStart) / 1000);
                        if (currentDuration >= 60) {
                            this.finalizeIdleInterval();
                            this.isIdle = true;
                            this.idleStart = new Date();
                        }
                    }
                } else {
                    // User is present -> Active
                    if (this.isIdle) {
                        this.finalizeIdleInterval();
                        console.log('[IdleDetector] User became present, camera idle ended');
                    }
                }
            } catch (error) {
                console.error('[IdleDetector] Error fetching camera status:', error.message);
            }
        }
        
        // Schedule next check
        this.timer = setTimeout(() => this.check(), this.checkInterval);
    }

    finalizeIdleInterval() {
        if (this.isIdle && this.idleStart) {
            const endTime = new Date();
            const durationMs = endTime - this.idleStart;
            const durationSec = Math.floor(durationMs / 1000);
            
            // Only save if duration > 0
            if (durationSec > 0) {
                const record = {
                    start_ts: this.idleStart.toISOString(),
                    end_ts: endTime.toISOString(),
                    duration_sec: durationSec
                };
                
                this.localStorage.saveIdleInterval(record);
            }
            
            this.isIdle = false;
            this.idleStart = null;
        }
    }

    getStats() {
        return {
            isRunning: this.isRunning,
            isPaused: this.isPaused,
            isIdle: this.isIdle,
            idleSince: this.idleStart,
            idleThreshold: this.idleThreshold
        };
    }
}

module.exports = { IdleDetector };
