import React, { useEffect, useState } from 'react';
import { useAuthStore } from '../stores/authStore';

function Settings() {
  const { user, updateUser } = useAuthStore();
  const [trackingStatus, setTrackingStatus] = useState(null);
  const [settings, setSettings] = useState({
    theme: 'dark',
    breakStartTime: '',
    breakEndTime: '',
    idleThreshold: 120,
    storeWindowTitle: false,
    syncInterval: 60
  });

  const handleProfilePicChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 100 * 1024 * 1024) {
      alert("Image size should be less than 100MB");
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = async () => {
      // Free up memory immediately after load
      URL.revokeObjectURL(objectUrl);
      try {
        const targetSize = 250; // High resolution avatar
        const canvas = document.createElement('canvas');
        canvas.width = targetSize;
        canvas.height = targetSize;
        
        const ctx = canvas.getContext('2d');
        
        // Crop to square
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, targetSize, targetSize);
        
        const compressedBase64 = canvas.toDataURL('image/jpeg', 0.85);
        
        const result = await window.electronAPI.updateProfilePic(compressedBase64);
        if (result.success) {
          updateUser(result.user);
          alert("Profile picture updated successfully!");
        } else {
          alert("Upload failed: " + (result.error || "Unknown server error"));
        }
      } catch (err) {
        console.error("Profile picture processing/upload error:", err);
        alert("Profile picture upload failed: " + err.message);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      alert("Failed to load selected image. Please check if it's a valid image file.");
    };

    img.src = objectUrl;
  };

  useEffect(() => {
    loadSettings();
    loadTrackingStatus();
  }, []);

  const loadSettings = async () => {
    try {
      const theme = await window.electronAPI.getSetting('theme') || 'dark';
      const breakStartTime = await window.electronAPI.getSetting('breakStartTime') || '';
      const breakEndTime = await window.electronAPI.getSetting('breakEndTime') || '';
      const idleThreshold = await window.electronAPI.getSetting('idleThreshold') || 120;
      const storeWindowTitle = await window.electronAPI.getSetting('storeWindowTitle') || false;
      const syncInterval = await window.electronAPI.getSetting('syncInterval') || 60;
      setSettings({ theme, breakStartTime, breakEndTime, idleThreshold, storeWindowTitle, syncInterval });
      
      if (theme === 'light') {
        document.body.classList.add('light-theme');
      } else {
        document.body.classList.remove('light-theme');
      }
    } catch (error) {
      console.error('Failed to load settings:', error);
    }
  };

  const loadTrackingStatus = async () => {
    try {
      const status = await window.electronAPI.getTrackingStatus();
      setTrackingStatus(status);
    } catch (error) {
      console.error('Failed to load tracking status:', error);
    }
  };

  const handleSettingChange = async (key, value) => {
    try {
      await window.electronAPI.setSetting(key, value);
      setSettings({ ...settings, [key]: value });
      if (key === 'theme') {
        if (value === 'light') {
          document.body.classList.add('light-theme');
        } else {
          document.body.classList.remove('light-theme');
        }
      }
    } catch (error) {
      console.error('Failed to save setting:', error);
    }
  };



  return (
    <div className="space-y-8 animate-fade-in max-w-2xl">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-display font-bold text-white">Settings</h1>
        <p className="text-white/40 mt-1">Configure your activity tracking preferences</p>
      </div>

      {/* Profile Picture Card */}
      <div className="card p-6">
        <h3 className="text-lg font-semibold text-white mb-4">Profile Picture</h3>
        <div className="flex items-center gap-6">
          {user?.profile_pic ? (
            <img
              src={user.profile_pic}
              alt={user.name}
              className="w-24 h-24 rounded-full object-cover border border-white/20"
            />
          ) : (
            <div className="w-24 h-24 rounded-full bg-gradient-to-br from-primary-500 to-accent-500 flex items-center justify-center text-white font-bold text-3xl">
              {user?.name?.charAt(0) || 'U'}
            </div>
          )}
          <div className="space-y-2">
            <label className="inline-block px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white font-medium rounded-lg cursor-pointer transition-colors">
              Upload New Photo
              <input
                type="file"
                accept="image/*"
                onChange={handleProfilePicChange}
                className="hidden"
              />
            </label>
            <p className="text-xs text-white/40">JPG, PNG or GIF. Max size 100MB.</p>
          </div>
        </div>
      </div>


      {/* Theme Settings */}
      <div className="card p-6">
        <h3 className="text-lg font-semibold text-white mb-4">Appearance</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-white mb-2">Theme</label>
            <select
              value={settings.theme}
              onChange={(e) => handleSettingChange('theme', e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-primary-500"
            >
              <option value="dark" style={{ color: '#000000', backgroundColor: '#ffffff' }}>Dark 🌙</option>
              <option value="light" style={{ color: '#000000', backgroundColor: '#ffffff' }}>Light ☀️</option>
            </select>
          </div>
        </div>
      </div>

      {/* Break Time */}
      <div className="card p-6">
        <h3 className="text-lg font-semibold text-white mb-4">Break Schedule</h3>
        <div className="flex flex-row gap-4">
          <div className="flex-1">
            <label className="block text-white mb-2">Start Time</label>
            <input
              type="time"
              value={settings.breakStartTime}
              onChange={(e) => handleSettingChange('breakStartTime', e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-primary-500"
            />
          </div>
          <div className="flex-1">
            <label className="block text-white mb-2">End Time</label>
            <input
              type="time"
              value={settings.breakEndTime}
              onChange={(e) => handleSettingChange('breakEndTime', e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-primary-500"
            />
          </div>
        </div>
      </div>

      {/* Sync Settings */}
      <div className="card p-6">
        <h3 className="text-lg font-semibold text-white mb-4">Sync Settings</h3>
        <div className="space-y-4">
          <div>
            <label className="block text-white mb-2">Sync Interval (seconds)</label>
            <select
              value={settings.syncInterval}
              onChange={(e) => handleSettingChange('syncInterval', parseInt(e.target.value))}
              className="w-full px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-white focus:outline-none focus:border-primary-500"
            >
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every minute</option>
              <option value={300}>Every 5 minutes</option>
              <option value={600}>Every 10 minutes</option>
            </select>
            <p className="text-sm text-white/40 mt-2">
              How often to sync data with the server
            </p>
          </div>
        </div>
      </div>

      {/* Status */}
      <div className="card p-6">
        <h3 className="text-lg font-semibold text-white mb-4">System Status</h3>
        <div className="space-y-3">
          <StatusRow
            label="Activity Tracking"
            status={trackingStatus?.activityTracking}
          />
          <StatusRow
            label="Idle Detection"
            status={trackingStatus?.idleTracking}
          />
          <StatusRow
            label="Server Sync"
            status={trackingStatus?.syncEnabled}
          />
        </div>
      </div>
    </div>
  );
}

function StatusRow({ label, status }) {
  return (
    <div className="flex items-center justify-between py-2">
      <span className="text-white/60">{label}</span>
      <div className="flex items-center gap-2">
        <span className={status ? 'status-online' : 'status-offline'}></span>
        <span className={status ? 'text-emerald-400' : 'text-rose-400'}>
          {status ? 'Active' : 'Inactive'}
        </span>
      </div>
    </div>
  );
}

export default Settings;
