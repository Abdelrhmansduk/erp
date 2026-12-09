/**
 * notificationPopupEngine.ts
 * Real-time Pop-up Toast, Mobile ServiceWorker Push & App Badging Notification Engine
 * Khalid Group ERP — Supports multi-tenant company isolation, mobile vibration, SW notifications & audio chimes.
 */

import { useAppStore } from '../stores/appStore';

export type AcousticProfile = 'micro' | 'operations_bell' | 'sla_warning' | 'critical';

export type AlertRoleScope =
  | 'all'
  | 'sales_contracting'
  | 'external_dispatch'
  | 'reception_warranty'
  | 'shelter_ops';

export interface AlertSoundPreferences {
  volumePercent: number;
  voicePersona: 'faris' | 'noura' | 'chimes_only';
  voiceTriggerMode: 'briefing_and_critical' | 'briefing_only' | 'all_actionable';
  quietHoursEnabled: boolean;
  quietStartHour: number;
  quietEndHour: number;
  cooldownMinutes: number;
  shelterEarlyDays: number;
  shelterCriticalDays: number;
  roomOccupancyWarningPct: number;
  roleScope: AlertRoleScope;
  radarsEnabled: {
    shelter: boolean;
    musanedSla: boolean;
    flightsOtp: boolean;
    probationClaims: boolean;
    hrFinance: boolean;
  };
}

const ALERT_SOUND_PREFS_KEY = 'khalid_alert_sound_prefs_v1';

export function getDefaultAlertSoundPreferences(): AlertSoundPreferences {
  return {
    volumePercent: 75,
    voicePersona: 'faris',
    voiceTriggerMode: 'briefing_and_critical',
    quietHoursEnabled: false,
    quietStartHour: 18,
    quietEndHour: 7,
    cooldownMinutes: 240,
    shelterEarlyDays: 3,
    shelterCriticalDays: 7,
    roomOccupancyWarningPct: 85,
    roleScope: 'all',
    radarsEnabled: {
      shelter: true,
      musanedSla: true,
      flightsOtp: true,
      probationClaims: true,
      hrFinance: true,
    },
  };
}

export interface PopupNotification {
  id: string;
  title: string;
  message: string;
  type: 'success' | 'warning' | 'error' | 'info' | 'zatca' | 'etimad' | 'musaned' | 'shelter' | 'system' | 'sponsorship' | 'hr';
  priority?: 'critical' | 'actionable' | 'micro';
  acousticProfile?: AcousticProfile;
  dedupeKey?: string;
  companyId?: string;
  companyName?: string;
  timestamp: string;
  durationMs?: number;
  skipHistory?: boolean;
  action?: {
    label: string;
    tabKey: string;
  };
}

type NotificationListener = (notifications: PopupNotification[]) => void;

class NotificationPopupEngine {
  private notifications: PopupNotification[] = [];
  private listeners: Set<NotificationListener> = new Set();
  private timers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private isAudioMuted = false;
  private isFocusMode = false;
  private swListenerAttached = false;
  private soundPrefs: AlertSoundPreferences = getDefaultAlertSoundPreferences();
  private cooldownRegistry: Map<string, { timestampMs: number; wasCritical: boolean }> = new Map();
  private lastChimePlayedAtMs = 0;

  constructor() {
    try {
      if (typeof localStorage !== 'undefined') {
        this.isAudioMuted = localStorage.getItem('khalid_popups_muted') === 'true';
        this.isFocusMode = localStorage.getItem('khalid_focus_mode') === 'true';
        const rawPrefs = localStorage.getItem(ALERT_SOUND_PREFS_KEY);
        if (rawPrefs) {
          const parsed = JSON.parse(rawPrefs) as Partial<AlertSoundPreferences>;
          this.soundPrefs = {
            ...getDefaultAlertSoundPreferences(),
            ...parsed,
            radarsEnabled: {
              ...getDefaultAlertSoundPreferences().radarsEnabled,
              ...(parsed.radarsEnabled || {}),
            },
          };
        }
      }
    } catch {
      this.isAudioMuted = false;
      this.isFocusMode = false;
      this.soundPrefs = getDefaultAlertSoundPreferences();
    }
    this.initServiceWorkerBridge();
  }

  public getSoundPreferences(): AlertSoundPreferences {
    return {
      ...this.soundPrefs,
      radarsEnabled: { ...this.soundPrefs.radarsEnabled },
    };
  }

  public updateSoundPreferences(partial: Partial<AlertSoundPreferences>): AlertSoundPreferences {
    const defaults = getDefaultAlertSoundPreferences();
    this.soundPrefs = {
      ...this.soundPrefs,
      ...partial,
      volumePercent:
        typeof partial.volumePercent === 'number'
          ? Math.max(0, Math.min(100, Math.round(partial.volumePercent)))
          : this.soundPrefs.volumePercent,
      cooldownMinutes:
        typeof partial.cooldownMinutes === 'number'
          ? Math.max(1, Math.min(1440, Math.round(partial.cooldownMinutes)))
          : this.soundPrefs.cooldownMinutes,
      shelterEarlyDays:
        typeof partial.shelterEarlyDays === 'number'
          ? Math.max(1, Math.min(90, Math.round(partial.shelterEarlyDays)))
          : this.soundPrefs.shelterEarlyDays,
      shelterCriticalDays:
        typeof partial.shelterCriticalDays === 'number'
          ? Math.max(1, Math.min(180, Math.round(partial.shelterCriticalDays)))
          : this.soundPrefs.shelterCriticalDays,
      roomOccupancyWarningPct:
        typeof partial.roomOccupancyWarningPct === 'number'
          ? Math.max(50, Math.min(100, Math.round(partial.roomOccupancyWarningPct)))
          : this.soundPrefs.roomOccupancyWarningPct,
      radarsEnabled: {
        ...defaults.radarsEnabled,
        ...this.soundPrefs.radarsEnabled,
        ...(partial.radarsEnabled || {}),
      },
    };
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ALERT_SOUND_PREFS_KEY, JSON.stringify(this.soundPrefs));
      }
    } catch {
      // ignore storage quota errors
    }
    return this.getSoundPreferences();
  }

  public resetSoundPreferences(): AlertSoundPreferences {
    this.soundPrefs = getDefaultAlertSoundPreferences();
    this.cooldownRegistry.clear();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ALERT_SOUND_PREFS_KEY, JSON.stringify(this.soundPrefs));
      }
    } catch {
      // ignore
    }
    return this.getSoundPreferences();
  }

  public isWithinQuietHours(nowDate: Date = new Date()): boolean {
    if (!this.soundPrefs.quietHoursEnabled) return false;
    const hr = nowDate.getHours();
    const start = this.soundPrefs.quietStartHour;
    const end = this.soundPrefs.quietEndHour;
    if (start === end) return false;
    if (start < end) {
      return hr >= start && hr < end;
    }
    // Cross-midnight range e.g. 18:00 -> 07:00
    return hr >= start || hr < end;
  }

  public shouldSuppressByCooldown(
    dedupeKey: string | undefined,
    isCritical: boolean,
    nowMs: number = Date.now()
  ): boolean {
    if (!dedupeKey) return false;
    const existing = this.cooldownRegistry.get(dedupeKey);
    const cooldownMs = this.soundPrefs.cooldownMinutes * 60_000;
    if (existing && nowMs - existing.timestampMs < cooldownMs) {
      // Allow escalation from non-critical to critical to break through cooldown once
      if (isCritical && !existing.wasCritical) {
        this.cooldownRegistry.set(dedupeKey, { timestampMs: nowMs, wasCritical: true });
        return false;
      }
      return true;
    }
    this.cooldownRegistry.set(dedupeKey, { timestampMs: nowMs, wasCritical: isCritical });
    return false;
  }

  public resolveAcousticProfile(
    type: PopupNotification['type'],
    priority?: PopupNotification['priority'],
    explicitProfile?: AcousticProfile
  ): AcousticProfile {
    if (explicitProfile) return explicitProfile;
    if (priority === 'critical' || type === 'error') return 'critical';
    if (type === 'shelter' || type === 'sponsorship') return 'operations_bell';
    if (type === 'warning' || type === 'musaned' || type === 'etimad' || type === 'hr') {
      return 'sla_warning';
    }
    return 'micro';
  }

  /**
   * Listens for NOTIFICATION_CLICK events from Service Worker (when user taps a lock-screen or shade notification on mobile)
   */
  private initServiceWorkerBridge(): void {
    if (this.swListenerAttached || typeof window === 'undefined') {
      return;
    }
    this.swListenerAttached = true;

    window.addEventListener('message', (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (data && typeof data === 'object' && data.type === 'MOBILE_STUDIO_TRIGGER_NOTIFICATION' && data.payload) {
        this.show(data.payload);
      }
    });

    if (!('serviceWorker' in navigator)) {
      return;
    }

    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'NOTIFICATION_CLICK') {
        if (data.notificationId) {
          useAppStore.getState().markAsRead(data.notificationId);
        }
        if (data.action !== 'mark_read' && data.tabKey) {
          window.dispatchEvent(new CustomEvent('erp-navigate-tab', { detail: { tab: data.tabKey } }));
          window.dispatchEvent(new CustomEvent('alsulaim_navigate', { detail: { tab: data.tabKey, title: data.title || data.tabKey } }));
        }
      }
    });
  }

  public getNotifications(): PopupNotification[] {
    return [...this.notifications];
  }

  public subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener);
    listener(this.getNotifications());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    const list = this.getNotifications();
    this.listeners.forEach((fn) => fn(list));
  }

  /**
   * Triggers subtle mobile haptic vibration if supported and unmuted
   */
  private triggerMobileHaptics(type: PopupNotification['type']): void {
    if (this.isAudioMuted) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        if (type === 'error') {
          navigator.vibrate([180, 70, 180, 70, 180]);
        } else if (type === 'warning') {
          navigator.vibrate([140, 60, 140]);
        } else {
          navigator.vibrate([90, 40, 90]);
        }
      }
    } catch {
      // Ignore on devices without vibration hardware
    }
  }

  /**
   * Play one of the 4 distinct acoustic sound profiles using Web Audio API:
   * - 'micro': Soft crystal double-note (D5 -> A5, 0.25s)
   * - 'operations_bell': Warm 3-note hospitality bell for Shelter & Airport Arrivals (C5 -> E5 -> G5, 0.42s)
   * - 'sla_warning': Clear approaching-deadline pulse for Micro-SLA & Musaned timers (Triangle 440Hz -> 523.25Hz, 0.36s)
   * - 'critical': Executive 3-pulse non-harsh escalation chord (330Hz -> 261.63Hz -> 392Hz, 0.48s)
   */
  public playSoundProfile(profile: AcousticProfile, forcePreview = false): void {
    if (!forcePreview) {
      if (this.isAudioMuted || this.soundPrefs.volumePercent <= 0) return;
      if (profile !== 'critical' && this.isWithinQuietHours()) return;
      const nowTick = Date.now();
      // Batch anti-noise guard: at most 1 chime per 600ms window unless previewing or critical
      if (profile !== 'critical' && nowTick - this.lastChimePlayedAtMs < 600) {
        return;
      }
      this.lastChimePlayedAtMs = nowTick;
    }
    if (typeof window === 'undefined') return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const now = ctx.currentTime;
      const volumeScale = Math.max(0.05, (forcePreview ? Math.max(40, this.soundPrefs.volumePercent) : this.soundPrefs.volumePercent) / 100);
      const peakGain = 0.16 * volumeScale;

      const gain = ctx.createGain();
      gain.connect(ctx.destination);

      if (profile === 'critical') {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(329.63, now);       // E4
        osc.frequency.setValueAtTime(261.63, now + 0.14); // C4
        osc.frequency.setValueAtTime(392.0, now + 0.28);  // G4
        osc.connect(gain);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
        osc.start(now);
        osc.stop(now + 0.5);
        setTimeout(() => ctx.close().catch(() => {}), 580);
      } else if (profile === 'operations_bell') {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sine';
        osc2.type = 'sine';
        osc1.frequency.setValueAtTime(523.25, now);       // C5
        osc1.frequency.setValueAtTime(659.25, now + 0.12); // E5
        osc2.frequency.setValueAtTime(783.99, now + 0.22); // G5
        osc1.connect(gain);
        osc2.connect(gain);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(peakGain * 0.85, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
        osc1.start(now);
        osc2.start(now + 0.22);
        osc1.stop(now + 0.43);
        osc2.stop(now + 0.43);
        setTimeout(() => ctx.close().catch(() => {}), 520);
      } else if (profile === 'sla_warning') {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440.0, now);        // A4
        osc.frequency.setValueAtTime(523.25, now + 0.15); // C5
        osc.connect(gain);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(peakGain * 0.9, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
        osc.start(now);
        osc.stop(now + 0.37);
        setTimeout(() => ctx.close().catch(() => {}), 460);
      } else {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now);       // D5
        osc.frequency.setValueAtTime(880.0, now + 0.08); // A5
        osc.connect(gain);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(peakGain * 0.7, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.26);
        osc.start(now);
        osc.stop(now + 0.27);
        setTimeout(() => ctx.close().catch(() => {}), 360);
      }
    } catch {
      // Audio autoplay policy fallback
    }
  }

  private playPopupChime(
    type: PopupNotification['type'],
    priority?: PopupNotification['priority'],
    explicitProfile?: AcousticProfile
  ) {
    const profile = this.resolveAcousticProfile(type, priority, explicitProfile);
    this.playSoundProfile(profile, false);
  }

  /**
   * Display a floating popup notification + record in AppStore Notification Center + dispatch Mobile SW Push
   */
  public show(params: Omit<PopupNotification, 'id' | 'timestamp'>): string {
    const id = `popup-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const resolvedPriority: 'critical' | 'actionable' | 'micro' =
      params.priority ||
      (params.type === 'error'
        ? 'critical'
        : params.type === 'warning' || params.action
        ? 'actionable'
        : 'micro');

    const defaultDuration =
      resolvedPriority === 'micro'
        ? 2600
        : resolvedPriority === 'actionable'
        ? 4500
        : 6500;
    const durationMs = params.durationMs ?? defaultDuration;

    const notif: PopupNotification = {
      ...params,
      id,
      priority: resolvedPriority,
      timestamp: new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' }),
      durationMs,
    };

    // Record in persistent Notification Center (AppStore) so bell badge & history stay synchronized
    if (!params.skipHistory) {
      const storeType: 'info' | 'success' | 'warning' | 'error' =
        params.type === 'error'
          ? 'error'
          : params.type === 'warning'
          ? 'warning'
          : params.type === 'success' || params.type === 'zatca'
          ? 'success'
          : 'info';

      const storeCategory: 'zatca' | 'etimad' | 'musaned' | 'shelter' | 'hr' | 'finance' | 'system' =
        params.type === 'zatca' || params.type === 'etimad' || params.type === 'musaned' || params.type === 'shelter' || params.type === 'hr'
          ? params.type
          : 'system';

      useAppStore.getState().addNotification({
        title: notif.title,
        message: notif.message,
        type: storeType,
        priority: resolvedPriority,
        category: storeCategory,
        companyId: notif.companyId || useAppStore.getState().activeCompanyId,
        link: notif.action?.tabKey,
        actionLabel: notif.action?.label,
      });
    }

    const isCritical = resolvedPriority === 'critical';
    const suppressedByCooldown = this.shouldSuppressByCooldown(params.dedupeKey, isCritical);

    // Focus Mode or Cooldown: suppress non-critical floating popups so user isn't interrupted
    if ((this.isFocusMode && !isCritical) || suppressedByCooldown) {
      return id;
    }

    // Keep max 2 active floating popups on screen at once for clean Mobbin UX
    this.notifications = [notif, ...this.notifications.slice(0, 1)];
    this.notifyListeners();

    if (resolvedPriority !== 'micro') {
      this.playPopupChime(params.type, resolvedPriority, params.acousticProfile);
      if (!this.isWithinQuietHours() || isCritical) {
        this.triggerMobileHaptics(params.type);
      }
      void this.sendNativeBrowserNotification(notif);
    }

    // Auto dismiss after durationMs
    if (durationMs > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, durationMs);
      this.timers.set(id, timer);
    }

    return id;
  }

  public dismiss(id: string) {
    const existingTimer = this.timers.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.timers.delete(id);
    }
    this.notifications = this.notifications.filter((n) => n.id !== id);
    this.notifyListeners();
  }

  public clearAll() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
    this.notifications = [];
    this.notifyListeners();
  }

  public toggleMute(): boolean {
    this.isAudioMuted = !this.isAudioMuted;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('khalid_popups_muted', String(this.isAudioMuted));
      }
    } catch {
      // ignore
    }
    return this.isAudioMuted;
  }

  public getIsMuted(): boolean {
    return this.isAudioMuted;
  }

  public toggleFocusMode(): boolean {
    this.isFocusMode = !this.isFocusMode;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('khalid_focus_mode', String(this.isFocusMode));
      }
    } catch {
      // ignore
    }
    if (this.isFocusMode) {
      this.clearAll();
    }
    return this.isFocusMode;
  }

  public getIsFocusMode(): boolean {
    return this.isFocusMode;
  }

  public getPermissionStatus(): NotificationPermission | 'unsupported' {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  }

  /**
   * Request permission for Native Desktop & Mobile Browser Push Notifications
   */
  public async requestBrowserPermission(): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    try {
      const perm = await Notification.requestPermission();
      return perm === 'granted';
    } catch {
      return false;
    }
  }

  /**
   * Sends Native Mobile & Desktop OS Notification using ServiceWorkerRegistration first
   * (mandatory on Android Chrome & mobile PWAs where `new Notification()` throws Illegal Constructor).
   */
  public async sendNativeBrowserNotification(notif: PopupNotification): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return false;
    }

    const unreadCount = useAppStore.getState().unreadCount;
    const tabKey = notif.action?.tabKey;
    const vibratePattern =
      notif.type === 'error' ? [180, 70, 180, 70, 180] : [140, 60, 140];

    // 1. Preferred Mobile-Compatible Path: Active Service Worker Registration
    try {
      if ('serviceWorker' in navigator) {
        if (navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({
            type: 'SHOW_NOTIFICATION',
            payload: {
              id: notif.id,
              title: notif.title,
              body: notif.message,
              icon: '/logo.png',
              badge: '/logo.png',
              tag: notif.id,
              tabKey,
              actionLabel: notif.action?.label || 'فتح القسم المختص',
              companyId: notif.companyId,
              unreadCount,
              requireInteraction: notif.type === 'error',
              vibrate: vibratePattern,
            },
          });
          return true;
        }

        const registration = await navigator.serviceWorker.getRegistration();
        if (registration && typeof registration.showNotification === 'function') {
          await registration.showNotification(notif.title, {
            body: notif.message,
            icon: '/logo.png',
            badge: '/logo.png',
            dir: 'rtl',
            lang: 'ar',
            tag: notif.id,
            data: {
              url: tabKey ? `/workspace/${tabKey}` : '/',
              tabKey,
              notificationId: notif.id,
            },
          });
          return true;
        }
      }
    } catch {
      // Fallback to desktop Notification constructor if Service Worker is not ready
    }

    // 2. Desktop Fallback Path
    try {
      const nativeNotif = new Notification(notif.title, {
        body: notif.message,
        icon: '/logo.png',
        badge: '/logo.png',
        dir: 'rtl',
        lang: 'ar',
        tag: notif.id,
      });

      if (tabKey) {
        nativeNotif.onclick = () => {
          window.focus();
          window.dispatchEvent(new CustomEvent('erp-navigate-tab', { detail: { tab: tabKey } }));
          nativeNotif.close();
        };
      }
      return true;
    } catch {
      return false;
    }
  }

  // Quick helper methods
  public success(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'success', action });
  }

  public warning(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'warning', action });
  }

  public error(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'error', action });
  }

  public info(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'info', action });
  }

  public zatca(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'zatca', action });
  }

  public etimad(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'etimad', action });
  }

  public musaned(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'musaned', action });
  }

  public shelter(title: string, message: string, action?: PopupNotification['action']) {
    return this.show({ title, message, type: 'shelter', action });
  }
}

export const notificationPopupEngine = new NotificationPopupEngine();

export function triggerNotification(params: { title: string; body?: string; message?: string; type?: PopupNotification['type'] }) {
  notificationPopupEngine.show({
    title: params.title,
    message: params.body || params.message || '',
    type: params.type || 'shelter',
  });
}
