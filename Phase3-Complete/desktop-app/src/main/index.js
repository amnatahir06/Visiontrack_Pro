/**
 * Electron Main Process
 * Handles: window management, system tray, activity tracking, IPC
 */
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage } = require('electron');
const path = require('path');
const { ActivityTracker } = require('./modules/activity-tracker');
const { IdleDetector } = require('./modules/idle-detector');
const { DataSync } = require('./modules/data-sync');
const { LocalStorage } = require('./modules/local-storage');
const Store = require('electron-store');
const { PresenceDetector } = require('./modules/presence-detector');
const { BrowserAgent } = require('./modules/browser-agent');

// Store for app settings and auth
const store = new Store();

let mainWindow = null;
let tray = null;
let activityTracker = null;
let idleDetector = null;
let dataSync = null;
let localStorage = null;
let presenceDetector = null;
let browserAgent = null;

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 900,
        minHeight: 600,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        },
        icon: path.join(__dirname, '../../assets/icon.png'),
        show: false,
        frame: true,
        titleBarStyle: 'default'
    });

    // Load the app
    if (isDev) {
        mainWindow.loadURL('http://localhost:5173');
        mainWindow.webContents.openDevTools();
    } else {
        mainWindow.loadFile(path.join(__dirname, '../../dist-renderer/index.html'));
    }

    mainWindow.once('ready-to-show', () => {
        mainWindow.show();
    });

    mainWindow.on('close', (event) => {
        if (!app.isQuitting) {
            event.preventDefault();
            mainWindow.hide();
        }
    });
}

function createTray() {
    const iconPath = path.join(__dirname, '../../assets/tray-icon.png');
    tray = new Tray(nativeImage.createEmpty());
    
    const contextMenu = Menu.buildFromTemplate([
        { 
            label: 'Open Dashboard', 
            click: () => mainWindow.show() 
        },
        { type: 'separator' },
        { 
            label: 'Tracking Status',
            sublabel: 'Active',
            enabled: false
        },
        { type: 'separator' },
        { 
            label: 'Pause Tracking', 
            click: () => {
                if (activityTracker) activityTracker.pause();
                if (idleDetector) idleDetector.pause();
            }
        },
        { 
            label: 'Resume Tracking', 
            click: () => {
                if (activityTracker) activityTracker.resume();
                if (idleDetector) idleDetector.resume();
            }
        },
        { type: 'separator' },
        { 
            label: 'Quit', 
            click: () => {
                app.isQuitting = true;
                app.quit();
            }
        }
    ]);

    tray.setToolTip('Activity Tracker - Running');
    tray.setContextMenu(contextMenu);
    
    tray.on('click', () => {
        mainWindow.show();
    });
}

function formatTime12h(timeStr) {
    if (!timeStr) return '';
    const [hoursStr, minutesStr] = timeStr.split(':');
    let hours = parseInt(hoursStr, 10);
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12; // the hour '0' should be '12'
    return `${hours.toString().padStart(2, '0')}:${minutesStr} ${ampm}`;
}

function isCurrentlyOnBreak() {
    const breakStart = store.get('breakStartTime');
    const breakEnd = store.get('breakEndTime');
    if (!breakStart || !breakEnd) return false;

    const now = new Date();
    const currentStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');

    if (breakStart <= breakEnd) {
        return (currentStr >= breakStart && currentStr < breakEnd);
    } else {
        // Over midnight case
        return (currentStr >= breakStart || currentStr < breakEnd);
    }
}

function initializeTracking() {
    // Initialize local storage
    localStorage = new LocalStorage();
    
    // Initialize activity tracker
    activityTracker = new ActivityTracker(localStorage);

    // Initialize presence detector
    presenceDetector = new PresenceDetector(localStorage, {
        apiUrl: 'http://127.0.0.1:8001/status'
    });
    
    // Initialize idle detector
    idleDetector = new IdleDetector(localStorage, {
        idleThreshold: store.get('idleThreshold', 120) // 2 minutes
    });
    
    // Initialize browser agent
    browserAgent = new BrowserAgent(localStorage, 8080);
    
    // Initialize data sync
    const authToken = store.get('authToken');
    if (authToken) {
        dataSync = new DataSync(localStorage, authToken);
        dataSync.start();
        
        // Update break state
        const onBreak = isCurrentlyOnBreak();
        store.set('isOnBreak', onBreak);
        
        // Only start tracking when the employee is logged in and not on break
        if (!onBreak) {
            activityTracker.start();
            presenceDetector.start();
            idleDetector.start();
            browserAgent.start();
        }
    }

    // Automatic Break Checker
    setInterval(() => {
        if (!store.get('authToken') || !localStorage) return;

        const breakStart = store.get('breakStartTime');
        const breakEnd = store.get('breakEndTime');
        if (!breakStart || !breakEnd) return;

        const now = new Date();
        const currentStr = now.getHours().toString().padStart(2, '0') + ':' + now.getMinutes().toString().padStart(2, '0');

        let inBreak = false;
        if (breakStart <= breakEnd) {
            inBreak = (currentStr >= breakStart && currentStr < breakEnd);
        } else {
            // Over midnight case
            inBreak = (currentStr >= breakStart || currentStr < breakEnd);
        }

        if (inBreak) {
            if (!store.get('isOnBreak')) {
                store.set('isOnBreak', true);
                if (activityTracker) activityTracker.pause();
                if (idleDetector) idleDetector.pause();
                if (presenceDetector) presenceDetector.pause();
                if (browserAgent) browserAgent.stop(); // browser agent does not have pause, stopping it
            }
            
            // Insert dummy record for the timeline to show Breaktime
            localStorage.saveAppUsage({
                app_name: 'Break Time',
                window_title: `Break Time Started at ${formatTime12h(breakStart)} and will end at ${formatTime12h(breakEnd)}`,
                start_ts: new Date(now.getTime() - 60000).toISOString(),
                end_ts: now.toISOString(),
                duration_sec: 60
            });
        } else {
            if (store.get('isOnBreak')) {
                store.set('isOnBreak', false);
                if (activityTracker) activityTracker.resume();
                if (idleDetector) idleDetector.resume();
                if (presenceDetector) presenceDetector.resume();
                if (browserAgent) browserAgent.start();
            }
        }
    }, 60 * 1000);
}

// IPC Handlers
function setupIPC() {
    // Auth
    ipcMain.handle('auth:login', async (event, { email, password }) => {
        const axios = require('axios');
        try {
            const response = await axios.post('http://127.0.0.1:8000/api/v1/auth/login', {
                email, password
            });
            const { access_token, refresh_token, user } = response.data;
            store.set('authToken', access_token);
            store.set('refreshToken', refresh_token);
            store.set('user', user);
            
            // Start data sync
            if (dataSync) dataSync.stop();
            dataSync = new DataSync(localStorage, access_token);
            dataSync.start();
            
            // Start trackers upon login if not on break
            const onBreak = isCurrentlyOnBreak();
            store.set('isOnBreak', onBreak);
            if (!onBreak) {
                if (activityTracker) activityTracker.start();
                if (presenceDetector) presenceDetector.start();
                if (idleDetector) idleDetector.start();
                if (browserAgent) browserAgent.start();
            }
            
            return { success: true, user };
        } catch (error) {
            return { success: false, error: error.response?.data?.detail || 'Login failed' };
        }
    });

    ipcMain.handle('auth:logout', async () => {
        store.delete('authToken');
        store.delete('refreshToken');
        store.delete('user');
        if (dataSync) dataSync.stop();
        if (activityTracker) activityTracker.stop();
        if (presenceDetector) presenceDetector.stop();
        if (idleDetector) idleDetector.stop();
        if (browserAgent) browserAgent.stop();
        
        // Clean up remaining tracking data from local storage to prevent privacy leaks for other users
        if (localStorage) localStorage.clearAll();
        
        return { success: true };
    });

    ipcMain.handle('auth:getUser', () => {
        return store.get('user', null);
    });

    ipcMain.handle('auth:isLoggedIn', () => {
        return !!store.get('authToken');
    });

    ipcMain.handle('auth:updateProfilePic', async (event, profilePic) => {
        const axios = require('axios');
        try {
            const response = await axios.put(
                'http://127.0.0.1:8000/api/v1/users/me/profile-pic',
                { profile_pic: profilePic },
                {
                    headers: { Authorization: `Bearer ${store.get('authToken')}` }
                }
            );
            const updatedUser = response.data;
            store.set('user', updatedUser);
            return { success: true, user: updatedUser };
        } catch (error) {
            return { success: false, error: error.response?.data?.detail || 'Failed to update profile picture' };
        }
    });

    // Device registration
    ipcMain.handle('device:register', async () => {
        const axios = require('axios');
        const { v4: uuidv4 } = require('uuid');
        const os = require('os');
        
        let machineId = store.get('machineId');
        if (!machineId) {
            machineId = uuidv4();
            store.set('machineId', machineId);
        }
        
        try {
            const response = await axios.post(
                'http://127.0.0.1:8000/api/v1/devices/register',
                {
                    machine_id: machineId,
                    hostname: os.hostname(),
                    os: process.platform,
                    os_version: os.release(),
                    app_version: app.getVersion()
                },
                {
                    headers: { Authorization: `Bearer ${store.get('authToken')}` }
                }
            );
            store.set('deviceId', response.data.id);
            return { success: true, device: response.data };
        } catch (error) {
            return { success: false, error: error.response?.data?.detail || 'Registration failed' };
        }
    });

    // Tracking control
    ipcMain.handle('tracking:getStatus', () => {
        return {
            activityTracking: activityTracker?.isRunning || false,
            idleTracking: idleDetector?.isRunning || false,
            syncEnabled: dataSync?.isRunning || false
        };
    });

    ipcMain.handle('tracking:pause', () => {
        if (activityTracker) activityTracker.pause();
        if (idleDetector) idleDetector.pause();
        return { success: true };
    });

    ipcMain.handle('tracking:resume', () => {
        if (isCurrentlyOnBreak()) {
            return { success: true, message: 'Cannot resume tracking during break hours' };
        }
        if (activityTracker) activityTracker.resume();
        if (idleDetector) idleDetector.resume();
        return { success: true };
    });

    // Reports
    ipcMain.handle('reports:getTodaySummary', async () => {
        const axios = require('axios');
        try {
            const response = await axios.get(
                'http://127.0.0.1:8000/api/v1/me/summary',
                {
                    headers: { Authorization: `Bearer ${store.get('authToken')}` }
                }
            );
            return response.data;
        } catch (error) {
            return null;
        }
    });

    ipcMain.handle('reports:getTimeline', async (event, date) => {
        const axios = require('axios');
        try {
            const response = await axios.get(
                `http://127.0.0.1:8000/api/v1/me/timeline?target_date=${date}`,
                {
                    headers: { Authorization: `Bearer ${store.get('authToken')}` }
                }
            );
            return response.data;
        } catch (error) {
            return null;
        }
    });

    ipcMain.handle('reports:getWeekly', async (event, weekOffset = 0) => {
        const axios = require('axios');
        try {
            const response = await axios.get(
                `http://127.0.0.1:8000/api/v1/me/weekly?week_offset=${weekOffset}`,
                {
                    headers: { Authorization: `Bearer ${store.get('authToken')}` }
                }
            );
            return response.data;
        } catch (error) {
            return null;
        }
    });

    // Settings
    ipcMain.handle('settings:get', (event, key) => {
        return store.get(key);
    });

    ipcMain.handle('settings:set', (event, key, value) => {
        store.set(key, value);
        return { success: true };
    });
}

// App lifecycle
app.whenReady().then(() => {
    createWindow();
    createTray();
    setupIPC();
    initializeTracking();
});

app.on('window-all-closed', () => {
    // Don't quit on macOS
    if (process.platform !== 'darwin') {
        // Keep running in background
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
    } else {
        mainWindow.show();
    }
});

app.on('before-quit', () => {
    app.isQuitting = true;
    if (activityTracker) activityTracker.stop();
    if (presenceDetector) presenceDetector.stop();
    if (idleDetector) idleDetector.stop();
    if (browserAgent) browserAgent.stop();
    if (dataSync) dataSync.stop();
});

// Auto-start on boot (Windows)
if (process.platform === 'win32') {
    app.setLoginItemSettings({
        openAtLogin: true,
        openAsHidden: true
    });
}
