import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { THEMES } from './themes.js';

const APP_CATEGORIES = [
    { id: 'all', label: 'All Apps', match: [] },
{ id: 'accessories', label: 'Accessories', match: ['Utility', 'Core'] },
{ id: 'internet', label: 'Internet', match: ['Network', 'WebBrowser', 'Email'] },
{ id: 'office', label: 'Office', match: ['Office'] },
{ id: 'graphics', label: 'Graphics', match: ['Graphics'] },
{ id: 'games', label: 'Games', match: ['Game'] },
{ id: 'media', label: 'Sound & Video', match: ['AudioVideo', 'Audio', 'Video'] },
{ id: 'system', label: 'System', match: ['System', 'Settings', 'Development'] },
];

function detectDistro() {
    let id = 'linux';
    let pretty = 'Linux Desktop';
    try {
        const [ok, bytes] = GLib.file_get_contents('/etc/os-release');
        if (ok) {
            const text = new TextDecoder().decode(bytes);
            const idMatch = text.match(/^ID=["']?([a-zA-Z0-9_-]+)["']?/m);
            const nameMatch = text.match(/^PRETTY_NAME=["']?([^"\n]+)["']?/m);
            if (idMatch) id = idMatch[1].toLowerCase();
            if (nameMatch) pretty = nameMatch[1];
        }
    } catch (_e) {
        // Fallback to generic Linux
    }
    return { id, pretty };
}

function getConnectorForMonitorIndex(index) {
    try {
        const monitor = Main.layoutManager.monitors[index];
        if (monitor && monitor.connector) return monitor.connector;
    } catch (_e) {
        // Fallback
    }
    return `Monitor-${index + 1}`;
}

function runCommand(cmd) {
    try {
        GLib.spawn_command_line_async(cmd);
    } catch (e) {
        logError(e, `Elsa-Cute-WinStart failed to run: ${cmd}`);
    }
}

function runFirstAvailable(candidates) {
    for (const cmd of candidates) {
        const bin = cmd.split(' ')[0];
        if (GLib.find_program_in_path(bin)) {
            runCommand(cmd);
            return;
        }
    }
}

function openDirectory(path) {
    try {
        const uri = GLib.filename_to_uri(path, null);
        Gio.AppInfo.launch_default_for_uri(uri, null);
    } catch (e) {
        logError(e, `Elsa-Cute-WinStart failed to open folder: ${path}`);
    }
}

export default class ElsaCuteWinStartExtension extends Extension {
    _skipStartupOverview() {
        if (!Main.layoutManager._startingUp)
            return;

        if (this._startupCompleteId) {
            Main.layoutManager.disconnect(this._startupCompleteId);
            this._startupCompleteId = 0;
        }

        this._startupCompleteId = Main.layoutManager.connect('startup-complete', () => {
            if (this._startupCompleteId) {
                Main.layoutManager.disconnect(this._startupCompleteId);
                this._startupCompleteId = 0;
            }
            Main.overview.hide();
        });
    }

    enable() {
        // Keep taskbar visible over fullscreen while Quick Settings or Calendar is open
        this._fullscreenMenuSignals = [];
        for (const sysMenu of [Main.panel?.statusArea?.quickSettings?.menu, Main.panel?.statusArea?.dateMenu?.menu]) {
            if (sysMenu) {
                const sigId = sysMenu.connect('open-state-changed', () => this._scheduleFullscreenRevealSync());
                this._fullscreenMenuSignals.push({ obj: sysMenu, id: sigId });
            }
        }

        // Prevent GNOME top-bar hover-switching from hijacking Quick Settings with Calendar
        const panelMgr = Main.panel?.menuManager;
        if (panelMgr) {
            if (typeof panelMgr._changeMenu === 'function' && !this._origPanelChangeMenu) {
                this._origPanelChangeMenu = panelMgr._changeMenu;
                panelMgr._changeMenu = () => {};
            }
            if (typeof panelMgr._onMenuSourceEnter === 'function' && !this._origPanelSourceEnter) {
                this._origPanelSourceEnter = panelMgr._onMenuSourceEnter;
                panelMgr._onMenuSourceEnter = () => Clutter.EVENT_PROPAGATE;
            }
        }

        this._skipStartupOverview();
        this._settings = this.getSettings();
        this._distro = detectDistro();
        this._panels = [];
        this._signals = [];
        this._hiddenDockActors = [];
        this._hiddenPanelActors = [];
        this._panelGuardIds = [];
        this._dockGuardIds = [];
        this._clockTimerId = null;
        this._defaultOverlayKeyId = 0;
        this._customOverlayKeyId = 0;
        this._overlayKeyBlocked = false;
        this._windowTracker = Shell.WindowTracker.get_default();
        this._appSystem = Shell.AppSystem.get_default();

        this._applyTopPanelVisibility();
        this._applyUbuntuDockVisibility();
        this._rebuildPanels();
        this._applySuperKeyOverride();
        this._startClock();

        this._settingsChangedId = this._settings.connect('changed', (_s, key) => {
            if (key === 'detected-monitors') return;
            if (key === 'hide-top-panel') {
                this._applyTopPanelVisibility();
                return;
            }
            if (key === 'hide-ubuntu-dock') {
                this._applyUbuntuDockVisibility();
                return;
            }
            if (key === 'override-super-key') {
                this._applySuperKeyOverride();
                return;
            }
            this._rebuildPanels();
        });

        this._connectSignal(Main.layoutManager, 'monitors-changed', () => {
            this._applyTopPanelVisibility();
            this._applyUbuntuDockVisibility();
            this._rebuildPanels();
        });
        this._connectSignal(global.display, 'window-created', (_d, win) => {
            this._watchWindow(win);
            this._refreshAllTasks();
        });
        this._connectSignal(global.display, 'notify::focus-window', () => this._refreshAllTasks());
        this._connectSignal(global.display, 'window-entered-monitor', () => this._refreshAllTasks());
        this._connectSignal(global.display, 'window-left-monitor', () => this._refreshAllTasks());
        this._connectSignal(global.workspace_manager, 'active-workspace-changed', () => this._refreshAllTasks());

        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            if (win) this._watchWindow(win);
        }
    }

    disable() {
        if (this._fullscreenRevealTimerId) {
            GLib.Source.remove(this._fullscreenRevealTimerId);
            this._fullscreenRevealTimerId = 0;
        }
        for (const { obj, id } of this._fullscreenMenuSignals || []) {
            try { obj.disconnect(id); } catch (_) {}
        }
        this._fullscreenMenuSignals = [];

        const panelMgr = Main.panel?.menuManager;
        if (panelMgr) {
            if (this._origPanelChangeMenu) {
                panelMgr._changeMenu = this._origPanelChangeMenu;
                this._origPanelChangeMenu = null;
            }
            if (this._origPanelSourceEnter) {
                panelMgr._onMenuSourceEnter = this._origPanelSourceEnter;
                this._origPanelSourceEnter = null;
            }
        }

        if (this._startupCompleteId) {
            Main.layoutManager.disconnect(this._startupCompleteId);
            this._startupCompleteId = 0;
        }
        this._restoreSystemMenus();
        this._removeSuperKeyOverride();
        this._restoreUbuntuDock();

        if (this._clockTimerId) {
            GLib.Source.remove(this._clockTimerId);
            this._clockTimerId = null;
        }

        if (this._settingsChangedId) {
            this._settings.disconnect(this._settingsChangedId);
            this._settingsChangedId = null;
        }

        for (const { obj, id } of this._signals) {
            try {
                obj.disconnect(id);
            } catch (_e) {
                // Already destroyed
            }
        }
        this._signals = [];

        this._destroyPanels();

        this._restoreTopPanel();
        this._settings = null;
    }

    _applyUbuntuDockVisibility() {
        this._restoreUbuntuDock();
        if (!this._settings.get_boolean('hide-ubuntu-dock')) return;

        const candidates = new Set();
        const tracked = Main.layoutManager?._chrome?._trackedActors
            || Main.layoutManager?._trackedActors
            || [];
        for (const child of tracked) {
            const actor = child?.actor || child;
            if (actor) candidates.add(actor);
        }
        for (const child of Main.uiGroup.get_children()) {
            if (child) candidates.add(child);
        }

        for (const actor of candidates) {
            const name = (actor.name || '').toLowerCase();
            const cls = (actor.style_class || '').toLowerCase();
            if (cls.includes('ecws-')) continue;
            if (
                name.includes('dashtodock') || cls.includes('dashtodock') ||
                name.includes('ubuntu-dock') || cls.includes('ubuntu-dock') ||
                name.includes('dash-to-dock') || cls.includes('dash-to-dock') ||
                name.includes('dash-to-panel') || cls.includes('dash-to-panel')
            ) {
                this._hiddenDockActors.push(actor);
                actor.opacity = 0;
                actor.hide();
                const id = actor.connect('notify::visible', () => {
                    if (this._settings?.get_boolean('hide-ubuntu-dock') && actor.visible) {
                        actor.opacity = 0;
                        actor.hide();
                    }
                });
                this._dockGuardIds.push({ actor, id });
            }
        }
    }

    _restoreUbuntuDock() {
        for (const { actor, id } of this._dockGuardIds || []) {
            try { actor.disconnect(id); } catch (_e) {}
        }
        this._dockGuardIds = [];
        for (const actor of this._hiddenDockActors || []) {
            try {
                actor.opacity = 255;
                actor.show();
            } catch (_e) {}
        }
        this._hiddenDockActors = [];
    }

    _applySuperKeyOverride() {
        this._removeSuperKeyOverride();
        if (!this._settings.get_boolean('override-super-key')) return;

        this._defaultOverlayKeyId = GObject.signal_handler_find(global.display, {
            signalId: 'overlay-key',
        });
        if (this._defaultOverlayKeyId) {
            GObject.signal_handler_block(global.display, this._defaultOverlayKeyId);
            this._overlayKeyBlocked = true;
        }

        if (Main.wm?.allowKeybinding) {
            Main.wm.allowKeybinding(
                'overlay-key',
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP
            );
        }

        this._customOverlayKeyId = global.display.connect('overlay-key', () => {
            const now = GLib.get_monotonic_time();
            const openMenus = (this._panels || [])
                .map(p => p.startMenu)
                .filter(m => m && (m.isOpen || m.actor.visible));

            if (openMenus.length > 0) {
                this._lastMenuClosedAt = now;
                for (const m of openMenus) {
                    if (m.isOpen) m.close(true);
                    else m.actor.hide();
                }
                return;
            }

            if (this._lastMenuClosedAt && (now - this._lastMenuClosedAt) < 400000) {
                this._lastMenuClosedAt = 0;
                return;
            }

            this._toggleActiveStartMenu();
        });
    }

    _removeSuperKeyOverride() {
        if (Main.wm?.allowKeybinding) {
            Main.wm.allowKeybinding(
                'overlay-key',
                Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW
            );
        }
        if (this._superStageCaptureId) {
            global.stage.disconnect(this._superStageCaptureId);
            this._superStageCaptureId = 0;
        }
        this._superPressedWhileOpen = false;
        if (this._customOverlayKeyId) {
            global.display.disconnect(this._customOverlayKeyId);
            this._customOverlayKeyId = 0;
        }
        if (this._overlayKeyBlocked && this._defaultOverlayKeyId) {
            GObject.signal_handler_unblock(global.display, this._defaultOverlayKeyId);
            this._overlayKeyBlocked = false;
        }
    }

    _toggleActiveStartMenu() {
        if (this._settings.get_string('super-key-action') === 'overview') {
            for (const p of this._panels || []) {
                if (p.startMenu && p.startMenu.isOpen) p.startMenu.close(true);
                if (p.rightMenu) p.rightMenu.close();
            }
            Main.overview.toggle();
            return;
        }
        const currentMon = global.display.get_current_monitor();
        let target = this._panels.find(p => p.monitorIndex === currentMon && p.startMenu);
        if (!target) target = this._panels.find(p => p.startMenu);

        if (!target) {
            Main.overview.toggle();
            return;
        }

        const anyOpen = this._panels.some(p => p.startMenu && p.startMenu.isOpen);
        for (const p of this._panels) {
            if (p.startMenu && p.startMenu.isOpen) p.startMenu.close(true);
            if (p.rightMenu) p.rightMenu.close();
        }
        if (!anyOpen)
            target.startMenu.open(true);
    }

    _hasOpenOverlayMenu() {
        if ((this._panels || []).some(p => p.startMenu?.isOpen || p.rightMenu?.isOpen))
            return true;
        if (Main.panel?.statusArea?.quickSettings?.menu?.isOpen)
            return true;
        if (Main.panel?.statusArea?.dateMenu?.menu?.isOpen)
            return true;
        return false;
    }

    _applyFullscreenPanelReveal(reveal) {
        for (const p of this._panels || []) {
            const container = p.container;
            if (!container) continue;
            const idx = Main.layoutManager._findActor?.(container) ?? -1;
            if (idx !== -1 && Main.layoutManager._trackedActors?.[idx])
                Main.layoutManager._trackedActors[idx].trackFullscreen = !reveal;
            if (reveal)
                container.show();
        }
        Main.layoutManager._updateVisibility?.();
    }

    _scheduleFullscreenRevealSync() {
        if (this._fullscreenRevealTimerId) {
            GLib.Source.remove(this._fullscreenRevealTimerId);
            this._fullscreenRevealTimerId = 0;
        }
        if (this._hasOpenOverlayMenu()) {
            this._applyFullscreenPanelReveal(true);
            return;
        }
        this._fullscreenRevealTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 180, () => {
            this._fullscreenRevealTimerId = 0;
            this._applyFullscreenPanelReveal(this._hasOpenOverlayMenu());
            return GLib.SOURCE_REMOVE;
        });
    }

    _connectSignal(obj, signal, callback) {
        const id = obj.connect(signal, callback);
        this._signals.push({ obj, id });
    }

    _watchWindow(win) {
        if (win._ecwsWatched) return;
        win._ecwsWatched = true;
        win.connect('notify::title', () => this._refreshAllTasks());
        win.connect('notify::minimized', () => this._refreshAllTasks());
        win.connect('unmanaged', () => this._refreshAllTasks());
    }

    _applyTopPanelVisibility() {
        this._restoreTopPanel();
        if (!this._settings.get_boolean('hide-top-panel')) return;

        const targets = new Set();
        if (Main.layoutManager?.panelBox) targets.add(Main.layoutManager.panelBox);
        if (Main.panel) targets.add(Main.panel);

        for (const child of Main.uiGroup.get_children()) {
            const name = (child.name || '').toLowerCase();
            const cls = (child.style_class || '').toLowerCase();
            if (cls.includes('ecws-')) continue;
            if (name === 'panelbox' || cls.includes('panel-box')) {
                targets.add(child);
            }
        }

        for (const actor of targets) {
            this._hiddenPanelActors.push(actor);
            actor.set_height(0);
            actor.opacity = 0;
            actor.hide();
            const id = actor.connect('notify::visible', () => {
                if (this._settings?.get_boolean('hide-top-panel') && actor.visible) {
                    actor.set_height(0);
                    actor.opacity = 0;
                    actor.hide();
                }
            });
            this._panelGuardIds.push({ actor, id });
        }
    }

    _restoreTopPanel() {
        for (const { actor, id } of this._panelGuardIds || []) {
            try { actor.disconnect(id); } catch (_e) {}
        }
        this._panelGuardIds = [];
        for (const actor of this._hiddenPanelActors || []) {
            try {
                actor.set_height(-1);
                actor.opacity = 255;
                actor.show();
            } catch (_e) {}
        }
        this._hiddenPanelActors = [];
    }

    _getMonitorConfigs() {
        try {
            return JSON.parse(this._settings.get_string('monitor-config') || '{}');
        } catch (_e) {
            return {};
        }
    }

    _getPinnedApps() {
        return this._settings.get_strv('pinned-apps') || [];
    }

    _togglePinApp(appId) {
        const pinned = new Set(this._getPinnedApps());
        if (pinned.has(appId)) pinned.delete(appId);
        else pinned.add(appId);
        this._settings.set_strv('pinned-apps', Array.from(pinned));
    }

    _publishDetectedMonitors() {
        const list = Main.layoutManager.monitors.map((m, idx) => ({
            index: idx,
            connector: getConnectorForMonitorIndex(idx),
                                                                  width: m.width,
                                                                  height: m.height,
                                                                  primary: idx === Main.layoutManager.primaryIndex,
        }));
        const serialized = JSON.stringify(list);
        if (this._settings.get_string('detected-monitors') !== serialized) {
            this._settings.set_string('detected-monitors', serialized);
        }
        return list;
    }

    _destroyPanels() {
        for (const panelObj of this._panels) {
            for (const menu of panelObj.menus) menu.destroy();
            for (const menu of panelObj.staticMenus) menu.destroy();
            Main.layoutManager.removeChrome(panelObj.container);
            if (panelObj.menuAnchor) panelObj.menuAnchor.destroy();
            panelObj.container.destroy();
        }
        this._panels = [];
    }

    _createStartIconWidget(iconSize) {
        const type = this._settings.get_string('start-icon-type');

        if (type === 'flower') {
            return new St.Label({
                text: '🌸',
                y_align: Clutter.ActorAlign.CENTER,
                style: `font-size: ${Math.max(14, iconSize - 2)}px;`,
            });
        }

        if (type === 'orb') {
            const orb = new St.Bin({
                style_class: 'ecws-orb',
                y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({
                    icon_name: 'start-here-symbolic',
                    icon_size: Math.max(12, iconSize - 6),
                                   style: 'color: #ffffff;',
                }),
            });
            return orb;
        }

        if (type === 'custom') {
            const path = (this._settings.get_string('custom-start-icon') || '').trim();
            if (path.length > 0 && GLib.file_test(path, GLib.FileTest.EXISTS)) {
                const fileIcon = Gio.FileIcon.new(Gio.File.new_for_path(path));
                return new St.Icon({ gicon: fileIcon, icon_size: iconSize });
            }
        }

        if (type === 'distro') {
            const candidates = [];
            if (this._distro.id === 'fedora') candidates.push('fedora-logo-icon', 'distributor-logo-fedora');
            else if (this._distro.id === 'ubuntu') candidates.push('ubuntu-logo-icon', 'distributor-logo-ubuntu');
            else if (this._distro.id === 'debian') candidates.push('debian-swirl', 'distributor-logo-debian');
            candidates.push('distributor-logo', 'distributor-logo-symbolic', 'start-here-symbolic');

            return new St.Icon({
                gicon: Gio.ThemedIcon.new_from_names(candidates),
                               icon_size: iconSize,
            });
        }

        return new St.Icon({
            icon_name: 'start-here-symbolic',
            icon_size: iconSize,
        });
    }

    _createUserAvatarIcon() {
        const username = GLib.get_user_name();
        const paths = [
            `/var/lib/AccountsService/icons/${username}`,
            GLib.build_filenamev([GLib.get_home_dir(), '.face']),
        ];
        for (const p of paths) {
            if (GLib.file_test(p, GLib.FileTest.EXISTS)) {
                return new St.Icon({
                    gicon: Gio.FileIcon.new(Gio.File.new_for_path(p)),
                                   icon_size: 40,
                });
            }
        }
        return new St.Icon({
            icon_name: 'avatar-default-symbolic',
            icon_size: 32,
        });
    }

    _animateMenuOpen(menuActor, position) {
        if (!this._settings.get_boolean('enable-animations')) return;
        if (!St.Settings.get().enable_animations) return;

        menuActor.opacity = 0;
        menuActor.translation_y = position === 'top' ? -14 : 14;
        menuActor.ease({
            opacity: 255,
            translation_y: 0,
            duration: 180,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
    }

    _wrapResizable(menu, contentBox, defaultW, defaultH) {
        const isTop = menu._arrowSide === St.Side.TOP;

        const applySize = (w, h) => {
            const parts = [];
            if (w > 0) parts.push(`width: ${w}px;`);
            if (h > 0) parts.push(`height: ${h}px;`);
            contentBox.set_style(parts.length ? parts.join(' ') : null);
        };

        const syncFromSettings = () => {
            applySize(this._settings.get_int('menu-width'), this._settings.get_int('menu-height'));
        };
        syncFromSettings();

        const outer = new St.BoxLayout({ x_expand: true, y_expand: true });
        outer.layout_manager.orientation = Clutter.Orientation.VERTICAL;
        const midRow = new St.BoxLayout({ x_expand: true, y_expand: true });
        const edgeRow = new St.BoxLayout({ x_expand: true });

        const edgeH = new St.Widget({
            style_class: 'ecws-resize-edge-h',
            reactive: true,
            track_hover: true,
            can_focus: false,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            height: 8,
        });
        const edgeV = new St.Widget({
            style_class: 'ecws-resize-edge-v',
            reactive: true,
            track_hover: true,
            can_focus: false,
            x_expand: false,
            y_expand: true,
            y_align: Clutter.ActorAlign.FILL,
            width: 10,
        });
        const corner = new St.Widget({
            style_class: 'ecws-resize-corner',
            reactive: true,
            track_hover: true,
            can_focus: false,
            width: 12,
            height: 8,
        });

        edgeRow.add_child(edgeH);
        edgeRow.add_child(corner);

        contentBox.x_expand = true;
        contentBox.y_expand = true;
        midRow.add_child(contentBox);
        midRow.add_child(edgeV);

        if (isTop) {
            outer.add_child(midRow);
            outer.add_child(edgeRow);
        } else {
            outer.add_child(edgeRow);
            outer.add_child(midRow);
        }

        const cursorNames = {
            NS: ['NS_RESIZE', 'N_RESIZE', 'NORTH_SOUTH'],
            EW: ['EW_RESIZE', 'E_RESIZE', 'EAST_WEST'],
            NESW: ['NESW_RESIZE', 'NE_RESIZE', 'NORTH_EAST_SOUTH_WEST'],
            NWSE: ['NWSE_RESIZE', 'SE_RESIZE', 'NORTH_WEST_SOUTH_EAST'],
        };

        const applyActorCursor = (actor, kind) => {
            if (typeof actor.set_cursor_type === 'function' && Clutter.CursorType) {
                for (const n of (cursorNames[kind] || [])) {
                    if (Clutter.CursorType[n] !== undefined) {
                        try {
                            actor.set_cursor_type(Clutter.CursorType[n]);
                            return;
                        } catch (_e) {}
                    }
                }
            }
        };

        let pollId = 0;
        let releaseGuardId = 0;
        let activeHandle = null;
        let curW = 0;
        let curH = 0;
        let moved = false;

        const stopDrag = (save) => {
            if (pollId) {
                GLib.Source.remove(pollId);
                pollId = 0;
            }
            if (releaseGuardId) {
                global.stage.disconnect(releaseGuardId);
                releaseGuardId = 0;
            }
            if (activeHandle) {
                activeHandle.remove_style_class_name('dragging');
                activeHandle = null;
            }
            if (save && moved) {
                if (curW > 0) this._settings.set_int('menu-width', curW);
                if (curH > 0) this._settings.set_int('menu-height', curH);
            }
            moved = false;
        };

        const attachHandle = (handle, resizeX, resizeY, cursorKind) => {
            applyActorCursor(handle, cursorKind);

            let lastClickUs = 0;
            handle.connect('button-press-event', (_actor, event) => {
                if (event.get_button() !== 1) return Clutter.EVENT_PROPAGATE;
                stopDrag(false);

                const nowUs = GLib.get_monotonic_time();
                if (nowUs - lastClickUs < 350000) {
                    lastClickUs = 0;
                    this._settings.set_int('menu-width', 0);
                    this._settings.set_int('menu-height', 0);
                    applySize(0, 0);
                    return Clutter.EVENT_STOP;
                }
                lastClickUs = nowUs;

                const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;
                const [startX, startY] = global.get_pointer();
                const savedW = this._settings.get_int('menu-width');
                const savedH = this._settings.get_int('menu-height');
                let rawW = contentBox.width;
                let rawH = contentBox.height;
                try {
                    const cBox = contentBox.get_theme_node().get_content_box(contentBox.get_allocation_box());
                    if (cBox.get_width() > 0) rawW = cBox.get_width();
                    if (cBox.get_height() > 0) rawH = cBox.get_height();
                } catch (_e) {}
                const startW = Math.round(rawW / scale) || savedW || defaultW;
                const startH = Math.round(rawH / scale) || savedH || defaultH;

                const mon = Main.layoutManager.findMonitorForActor(menu.actor) || Main.layoutManager.primaryMonitor;
                const maxW = Math.max(startW, Math.round(((mon ? mon.width : 1280) - 48) / scale));
                const maxH = Math.max(startH, Math.round(((mon ? mon.height : 800) - 96) / scale));
                const minW = Math.min(360, startW);
                const minH = Math.min(300, startH);
                const dirY = isTop ? 1 : -1;

                curW = savedW;
                curH = savedH;
                moved = false;
                activeHandle = handle;
                handle.add_style_class_name('dragging');

                releaseGuardId = global.stage.connect('captured-event', (_stage, ev) => {
                    if (ev.type() === Clutter.EventType.BUTTON_RELEASE) {
                        stopDrag(true);
                        return Clutter.EVENT_STOP;
                    }
                    return Clutter.EVENT_PROPAGATE;
                });

                pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
                    const [cx, cy, mods] = global.get_pointer();
                    const leftHeld = (mods & Clutter.ModifierType.BUTTON1_MASK) !== 0;
                    const dx = (cx - startX) / scale;
                    const dy = (cy - startY) / scale;

                    if (!moved && (Math.abs(dx) > 2 || Math.abs(dy) > 2))
                        moved = true;

                    if (moved) {
                        if (resizeX) curW = Math.max(minW, Math.min(maxW, Math.round(startW + dx)));
                        if (resizeY) curH = Math.max(minH, Math.min(maxH, Math.round(startH + dy * dirY)));
                        applySize(curW, curH);
                    }

                    if (!leftHeld) {
                        stopDrag(true);
                        return GLib.SOURCE_REMOVE;
                    }
                    return GLib.SOURCE_CONTINUE;
                });

                return Clutter.EVENT_STOP;
            });
        };

        attachHandle(edgeH, false, true, 'NS');
        attachHandle(edgeV, true, false, 'EW');
        attachHandle(corner, true, true, isTop ? 'NWSE' : 'NESW');

        const subW = this._settings.connect('changed::menu-width', () => {
            if (!pollId) syncFromSettings();
        });
        const subH = this._settings.connect('changed::menu-height', () => {
            if (!pollId) syncFromSettings();
        });

        if (!this._openStartMenus)
            this._openStartMenus = new Set();

        menu.connect('open-state-changed', (_m, isOpen) => {
            if (isOpen) {
                this._openStartMenus.add(menu);
            } else {
                this._openStartMenus.delete(menu);
                stopDrag(false);
            }
        });
        outer.connect('destroy', () => {
            if (this._openStartMenus)
                this._openStartMenus.delete(menu);
            stopDrag(false);
            if (this._settings) {
                this._settings.disconnect(subW);
                this._settings.disconnect(subH);
            }
        });

        return outer;
    }

    _toggleAnchoredSystemMenu(indicator, anchorBtn) {
        const menu = indicator?.menu;
        if (!menu) return;

        const panelActor = anchorBtn.get_parent() || anchorBtn;
        const mon = Main.layoutManager.findMonitorForActor(panelActor) || Main.layoutManager.primaryMonitor;
        const [, panelY] = panelActor.get_transformed_position();
        const side = (mon && (panelY - mon.y) < (mon.height / 2)) ? St.Side.TOP : St.Side.BOTTOM;

        if (!this._savedSystemMenus)
            this._savedSystemMenus = new Map();

        if (!this._savedSystemMenus.has(menu)) {
            const bp = menu._boxPointer;
            this._savedSystemMenus.set(menu, {
                sourceActor: menu.sourceActor,
                arrowAlignment: menu._arrowAlignment,
                bpArrowAlignment: bp ? bp._arrowAlignment : 0.5,
                bpSourceAlignment: bp ? bp._sourceAlignment : 0.5,
                userArrowSide: bp ? bp._userArrowSide : St.Side.TOP,
            });
        }

        for (const other of [Main.panel?.statusArea?.quickSettings?.menu, Main.panel?.statusArea?.dateMenu?.menu]) {
            if (other && other !== menu && other.isOpen)
                other.close(false);
        }

        if (menu.isOpen && menu._ecwsLastBtn === anchorBtn) {
            menu.close(true);
            return;
        }

        if (menu.isOpen)
            menu.close(false);

        menu._ecwsLastBtn = anchorBtn;
        menu.sourceActor = panelActor;
        menu._arrowAlignment = 1.0;

        if (menu._boxPointer) {
            menu._boxPointer._userArrowSide = side;
            menu._boxPointer._arrowSide = side;
            menu._boxPointer._arrowAlignment = 1.0;
            if (typeof menu._boxPointer.setSourceAlignment === 'function')
                menu._boxPointer.setSourceAlignment(1.0);
            else
                menu._boxPointer._sourceAlignment = 1.0;
            menu._boxPointer.setPosition(panelActor, 1.0);
        }

        menu.open(true);
    }

    _restoreSystemMenus() {
        if (!this._savedSystemMenus) return;
        for (const [menu, orig] of this._savedSystemMenus.entries()) {
            try {
                if (menu.isOpen) menu.close(false);
                delete menu._ecwsLastBtn;
                menu.sourceActor = orig.sourceActor;
                menu._arrowAlignment = orig.arrowAlignment;
                if (menu._boxPointer) {
                    menu._boxPointer._userArrowSide = orig.userArrowSide;
                    menu._boxPointer._arrowSide = orig.userArrowSide;
                    menu._boxPointer._arrowAlignment = orig.bpArrowAlignment;
                    if (typeof menu._boxPointer.setSourceAlignment === 'function')
                        menu._boxPointer.setSourceAlignment(orig.bpSourceAlignment);
                    else
                        menu._boxPointer._sourceAlignment = orig.bpSourceAlignment;
                    if (orig.sourceActor)
                        menu._boxPointer.setPosition(orig.sourceActor, orig.arrowAlignment);
                }
            } catch (_e) {}
        }
        this._savedSystemMenus.clear();
    }

    _makeAppButton(appInfo, menu, isPinned, onPinChanged) {
        const name = appInfo.get_display_name() || appInfo.get_name() || '';
        const appId = appInfo.get_id();

        const btn = new St.Button({
            style_class: 'ecws-app-item',
            reactive: true,
            track_hover: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });

        const row = new St.BoxLayout({
            style: 'spacing: 8px;',
            x_expand: true,
            x_align: Clutter.ActorAlign.FILL,
        });

        const icon = appInfo.get_icon();
        if (icon) row.add_child(new St.Icon({ gicon: icon, icon_size: 22 }));

        const lbl = new St.Label({
            text: name,
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
        });
        lbl.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        row.add_child(lbl);

        if (isPinned) {
            row.add_child(new St.Label({
                text: '📌',
                style_class: 'ecws-pin-badge',
                y_align: Clutter.ActorAlign.CENTER,
            }));
        }

        btn.set_child(row);

        btn.connect('button-press-event', (_actor, event) => {
            const button = event.get_button();
            if (button === 3) {
                this._togglePinApp(appId);
                if (onPinChanged) onPinChanged();
                return Clutter.EVENT_STOP;
            }
            if (button === 1) {
                menu.close();
                const shellApp = this._appSystem.lookup_app(appId);
                if (shellApp) shellApp.activate();
                else appInfo.launch([], null);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        return btn;
    }

    _buildStartMenu(startBtn, position, themeKey) {
        const layout = this._settings.get_string('menu-layout');
        const side = position === 'top' ? St.Side.TOP : St.Side.BOTTOM;
        const themeDef = THEMES[themeKey] || THEMES['aero-glass'];
        const alpha = Math.max(0.45, Math.min(1.0, this._settings.get_int('panel-opacity') / 100));

        const menu = new PopupMenu.PopupMenu(startBtn, 0.0, side);
        menu.actor.add_style_class_name('ecws-menu-popup');
        menu.actor.add_style_class_name(`theme-${themeKey}`);
        if (this._settings.get_boolean('compact-menu-icons'))
            menu.actor.add_style_class_name('ecws-opt-compact');
        if (this._settings.get_boolean('enable-text-glow'))
            menu.actor.add_style_class_name('ecws-opt-glow');
        if (this._settings.get_boolean('floating-borders'))
            menu.actor.add_style_class_name('ecws-opt-floating');
        menu.box.set_style(`background-color: rgba(${themeDef.menuRgb}, ${alpha});`);
        Main.uiGroup.add_child(menu.actor);
        menu.actor.hide();
        menu.connect('open-state-changed', (_m, isOpen) => {
            if (!isOpen)
                this._lastMenuClosedAt = GLib.get_monotonic_time();
        });

        const rootItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'ecws-menu-root',
        });
        menu.addMenuItem(rootItem);

        if (layout === 'win7') {
            this._populateWin7Menu(rootItem, menu, position);
        } else {
            this._populateClassicMenu(rootItem, menu, position);
        }

        return menu;
    }

    _populateWin7Menu(rootItem, menu, position) {
        const shellBox = new St.BoxLayout({ style_class: 'ecws-win7-shell' });
        rootItem.add_child(this._wrapResizable(menu, shellBox, 540, 490));

        // --- VERTICAL DISTRO BANNER ---
        if (this._settings.get_boolean('show-distro-banner')) {
            const customText = (this._settings.get_string('distro-banner-text') || '').trim();
            const distroPretty = (this._distro?.pretty || 'Linux').split('(')[0].trim();
            const bannerText = customText || distroPretty;

            const banner = new St.DrawingArea({
                style_class: 'ecws-distro-banner',
                width: 34,
                y_expand: true,
            });
            banner.connect('repaint', area => {
                const cr = area.get_context();
                const [w, h] = area.get_surface_size();
                const fg = area.get_theme_node().get_foreground_color();
                cr.save();
                cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, 0.16);
                cr.rectangle(w - 1, 0, 1, h);
                cr.fill();

                cr.selectFontFace('Sans', 0, 1);
                let fontSize = 15;
                cr.setFontSize(fontSize);
                const maxLen = Math.max(80, h - 16);
                while (fontSize > 11 && cr.textExtents(bannerText).width > maxLen) {
                    fontSize -= 0.5;
                    cr.setFontSize(fontSize);
                }
                cr.setSourceRGBA(fg.red / 255, fg.green / 255, fg.blue / 255, 0.92);
                cr.translate(w / 2 + Math.round(fontSize * 0.36), h - 8);
                cr.rotate(-Math.PI / 2);
                cr.showText(bannerText);
                cr.restore();
                cr.$dispose();
            });
            shellBox.add_child(banner);
        }

        // --- LEFT COLUMN: PINNED / ALL PROGRAMS + SEARCH ---
        const leftCol = new St.BoxLayout({
            style_class: 'ecws-win7-left',
            x_expand: true,
            orientation: Clutter.Orientation.VERTICAL,
            y_expand: true,
        });
        shellBox.add_child(leftCol);

        const appsScroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            y_expand: true,
        });
        const appsList = new St.BoxLayout({
            style_class: 'ecws-apps-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        appsScroll.add_child(appsList);
        leftCol.add_child(appsScroll);

        let showAllPrograms = false;
        const toggleBtn = new St.Button({
            style_class: 'ecws-all-programs-btn',
            reactive: true,
            track_hover: true,
            x_expand: true,
        });
        const toggleLbl = new St.Label({
            text: '▸ All Programs',
            x_align: Clutter.ActorAlign.START,
        });
        toggleBtn.set_child(toggleLbl);
        leftCol.add_child(toggleBtn);

        const searchEntry = new St.Entry({
            style_class: 'ecws-search-entry',
            hint_text: 'Search programs...',
            can_focus: true,
            x_expand: true,
        });
        leftCol.add_child(searchEntry);

        let topMatch = null;
        const populateLeft = () => {
            appsList.destroy_all_children();
            topMatch = null;
            const query = searchEntry.get_text().trim().toLowerCase();
            const pinnedIds = this._getPinnedApps();
            const pinnedSet = new Set(pinnedIds);

            const allApps = this._appSystem.get_installed()
            .filter(info => info.should_show())
            .sort((a, b) => (a.get_display_name() || '').localeCompare(b.get_display_name() || ''));

            if (query.length > 0) {
                toggleBtn.hide();
                const matches = allApps.filter(info => {
                    const n = (info.get_display_name() || '').toLowerCase();
                    const d = (info.get_description() || '').toLowerCase();
                    return n.includes(query) || d.includes(query);
                });
                topMatch = matches.length > 0 ? matches[0] : null;
                for (const appInfo of matches) {
                    appsList.add_child(this._makeAppButton(appInfo, menu, pinnedSet.has(appInfo.get_id()), populateLeft));
                }
                return;
            }

            toggleBtn.show();

            if (showAllPrograms) {
                toggleLbl.set_text('◂ Back to Pinned');
                appsList.add_child(new St.Label({
                    text: 'ALL PROGRAMS (Right-click to Pin)',
                                                style_class: 'ecws-section-label',
                }));
                for (const appInfo of allApps) {
                    appsList.add_child(this._makeAppButton(appInfo, menu, pinnedSet.has(appInfo.get_id()), populateLeft));
                }
            } else {
                toggleLbl.set_text('▸ All Programs');

                const pinnedApps = pinnedIds
                .map(id => allApps.find(a => a.get_id() === id))
                .filter(Boolean);

                if (pinnedApps.length > 0) {
                    appsList.add_child(new St.Label({
                        text: 'PINNED (Right-click to Unpin)',
                                                    style_class: 'ecws-section-label',
                    }));
                    for (const appInfo of pinnedApps) {
                        appsList.add_child(this._makeAppButton(appInfo, menu, true, populateLeft));
                    }
                    appsList.add_child(new St.Widget({ style_class: 'ecws-places-sep' }));
                }

                appsList.add_child(new St.Label({
                    text: 'QUICK LAUNCH (Right-click to Pin)',
                                                style_class: 'ecws-section-label',
                }));
                const quickApps = allApps.filter(a => !pinnedSet.has(a.get_id())).slice(0, 12);
                for (const appInfo of quickApps) {
                    appsList.add_child(this._makeAppButton(appInfo, menu, false, populateLeft));
                }
            }
        };

        toggleBtn.connect('clicked', () => {
            showAllPrograms = !showAllPrograms;
            populateLeft();
        });

        searchEntry.clutter_text.connect('text-changed', () => populateLeft());
        searchEntry.clutter_text.connect('activate', () => {
            if (!topMatch) return;
            menu.close();
            const shellApp = this._appSystem.lookup_app(topMatch.get_id());
            if (shellApp) shellApp.activate();
            else topMatch.launch([], null);
        });
        searchEntry.clutter_text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                menu.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // --- RIGHT COLUMN: USER AVATAR + PLACES + POWER BAR ---
        const rightCol = new St.BoxLayout({
            style_class: 'ecws-win7-right',
            orientation: Clutter.Orientation.VERTICAL,
            y_expand: true,
        });
        shellBox.add_child(rightCol);

        if (this._settings.get_boolean('show-user-avatar')) {
            const userCard = new St.BoxLayout({ style_class: 'ecws-user-card' });
            const avatarBin = new St.Bin({
                style_class: 'ecws-avatar-frame',
                child: this._createUserAvatarIcon(),
            });
            const userText = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                y_align: Clutter.ActorAlign.CENTER,
            });
            userText.add_child(new St.Label({
                text: GLib.get_real_name() || GLib.get_user_name(),
                                            style_class: 'ecws-user-name',
            }));
            userText.add_child(new St.Label({
                text: this._distro.pretty.split('(')[0].trim(),
                                            style_class: 'ecws-user-distro',
            }));
            userCard.add_child(avatarBin);
            userCard.add_child(userText);
            rightCol.add_child(userCard);
        }

        const openUri = uri => {
            try {
                Gio.AppInfo.launch_default_for_uri(uri, null);
            } catch (_e) {
                runCommand(`xdg-open ${uri}`);
            }
        };

        const addPlace = (label, iconName, callback) => {
            const btn = new St.Button({
                style_class: 'ecws-place-item',
                reactive: true,
                track_hover: true,
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
            });
            const row = new St.BoxLayout({ style: 'spacing: 8px;', x_expand: true, x_align: Clutter.ActorAlign.START });
            row.add_child(new St.Icon({ icon_name: iconName, icon_size: 18 }));
            row.add_child(new St.Label({ text: label, y_align: Clutter.ActorAlign.CENTER }));
            btn.set_child(row);
            btn.connect('clicked', () => {
                menu.close();
                callback();
            });
            rightCol.add_child(btn);
        };

        const home = GLib.get_home_dir();
        const sidebarCatalog = {
            'home': () => addPlace('Home', 'user-home-symbolic', () => openDirectory(home)),
            'documents': () => addPlace('Documents', 'folder-documents-symbolic', () => openDirectory(GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOCUMENTS) || home)),
            'downloads': () => addPlace('Downloads', 'folder-download-symbolic', () => openDirectory(GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) || home)),
            'recent': () => addPlace('Recent Files', 'document-open-recent-symbolic', () => openUri('recent:///')),
            'sep': () => rightCol.add_child(new St.Widget({ style_class: 'ecws-places-sep' })),
            'sysmon': () => addPlace('System Monitor', 'utilities-system-monitor-symbolic', () => runFirstAvailable(['gnome-system-monitor', 'missioncenter', 'resources'])),
            'software': () => addPlace('Software', 'system-software-install-symbolic', () => runFirstAvailable(['gnome-software', 'bazaar', 'snap-store'])),
            'settings': () => addPlace('System Settings', 'emblem-system-symbolic', () => runFirstAvailable(['gnome-control-center'])),
            'terminal': () => addPlace('Terminal', 'utilities-terminal-symbolic', () => runFirstAvailable(['ptyxis', 'gnome-terminal', 'kgx', 'x-terminal-emulator'])),
            'quickrun': () => addPlace('Quick Run...', 'system-run-symbolic', () => Main.openRunDialog()),
            'winstart-settings': () => addPlace('WinStart Settings', 'preferences-desktop-symbolic', () => this.openPreferences()),
        };
        const defaultSidebar = Object.keys(sidebarCatalog).map(id => ({ id, visible: true }));
        let sidebarItems = defaultSidebar;
        try {
            const parsed = JSON.parse(this._settings.get_string('sidebar-items'));
            if (Array.isArray(parsed) && parsed.length > 0)
                sidebarItems = parsed;
        } catch (_e) {
            sidebarItems = defaultSidebar;
        }
        const addCustomPlace = entry => {
            const btn = new St.Button({
                style_class: 'ecws-place-item',
                reactive: true,
                track_hover: true,
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
            });
            const row = new St.BoxLayout({ style: 'spacing: 8px;', x_expand: true, x_align: Clutter.ActorAlign.START });
            const iconVal = (entry.icon || 'application-x-executable-symbolic').trim();
            if (/^[a-z0-9-]+$/i.test(iconVal)) {
                row.add_child(new St.Icon({ icon_name: iconVal, icon_size: 18 }));
            } else {
                row.add_child(new St.Label({
                    text: iconVal,
                    style: 'font-size: 14px; min-width: 18px;',
                    y_align: Clutter.ActorAlign.CENTER,
                }));
            }
            row.add_child(new St.Label({ text: entry.label || 'Shortcut', y_align: Clutter.ActorAlign.CENTER }));
            btn.set_child(row);
            btn.connect('clicked', () => {
                menu.close();
                const rawCmd = (entry.command || '').trim();
                if (!rawCmd) return;
                if (/^(https?|file):\/\//i.test(rawCmd)) {
                    openUri(rawCmd);
                    return;
                }
                const expanded = rawCmd.startsWith('~/') ? `${home}/${rawCmd.slice(2)}` : rawCmd;
                if (expanded.startsWith('/') && GLib.file_test(expanded, GLib.FileTest.IS_DIR)) {
                    openDirectory(expanded);
                    return;
                }
                runCommand(rawCmd);
            });
            rightCol.add_child(btn);
        };

        for (const entry of sidebarItems) {
            if (!entry || entry.visible === false) continue;
            if (entry.type === 'divider' || entry.id === 'sep' || (entry.id && entry.id.startsWith('sep-'))) {
                rightCol.add_child(new St.Widget({ style_class: 'ecws-places-sep' }));
            } else if (entry.type === 'custom') {
                addCustomPlace(entry);
            } else if (sidebarCatalog[entry.id]) {
                sidebarCatalog[entry.id]();
            }
        }

        // Spacer pushes Power Bar cleanly to the bottom
        rightCol.add_child(new St.Widget({ y_expand: true }));

        if (this._settings.get_boolean('show-power-bar')) {
            const powerTooltip = new St.Label({
                text: ' ',
                style_class: 'ecws-power-tooltip',
                x_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
            });
            rightCol.add_child(powerTooltip);

            const powerBar = new St.BoxLayout({ style_class: 'ecws-power-bar' });
            const addPower = (iconName, hoverText, action) => {
                const btn = new St.Button({
                    style_class: 'ecws-power-btn',
                    reactive: true,
                    track_hover: true,
                    x_expand: true,
                    accessible_name: hoverText,
                });
                btn.set_child(new St.Icon({ icon_name: iconName, icon_size: 16 }));
                btn.connect('notify::hover', () => {
                    if (btn.hover) {
                        powerTooltip.set_text(hoverText);
                        powerTooltip.add_style_class_name('visible');
                    } else {
                        powerTooltip.set_text(' ');
                        powerTooltip.remove_style_class_name('visible');
                    }
                });
                btn.connect('clicked', () => {
                    menu.close();
                    action();
                });
                powerBar.add_child(btn);
            };

            addPower('system-shutdown-symbolic', '⏻ Shutdown', () => runCommand('gnome-session-quit --power-off'));
            addPower('system-reboot-symbolic', '🔄 Reboot', () => runCommand('gnome-session-quit --reboot'));
            addPower('weather-clear-night-symbolic', '💤 Suspend', () => runCommand('systemctl suspend'));
            addPower('system-lock-screen-symbolic', '🔒 Lock', () => {
                if (Main.screenShield) Main.screenShield.lock(true);
                else runCommand('loginctl lock-session');
            });
            addPower('system-log-out-symbolic', '🚪 Logoff', () => runCommand('gnome-session-quit --logout'));
            rightCol.add_child(powerBar);
        }

        menu.connect('open-state-changed', (_m, isOpen) => {
            if (isOpen) {
                showAllPrograms = false;
                searchEntry.set_text('');
                populateLeft();
                this._animateMenuOpen(menu.actor, position);
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {
                    if (menu.isOpen) {
                        searchEntry.grab_key_focus();
                        global.stage.set_key_focus(searchEntry.clutter_text);
                    }
                    return GLib.SOURCE_REMOVE;
                });
            }
        });
    }

    _populateClassicMenu(rootItem, menu, position) {
        const mainBox = new St.BoxLayout({
            style_class: 'ecws-start-menu-box',
            orientation: Clutter.Orientation.VERTICAL,
        });
        rootItem.add_child(this._wrapResizable(menu, mainBox, 520, 460));

        const searchEntry = new St.Entry({
            style_class: 'ecws-search-entry',
            hint_text: 'Search apps...',
            can_focus: true,
            x_expand: true,
        });
        mainBox.add_child(searchEntry);

        const columnsBox = new St.BoxLayout({
            style_class: 'ecws-menu-columns',
            y_expand: true,
        });
        mainBox.add_child(columnsBox);

        const catCol = new St.BoxLayout({
            style_class: 'ecws-categories-col',
            orientation: Clutter.Orientation.VERTICAL,
        });
        columnsBox.add_child(catCol);

        const appsScroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            x_expand: true,
            y_expand: true,
        });
        const appsList = new St.BoxLayout({
            style_class: 'ecws-apps-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        appsScroll.add_child(appsList);
        columnsBox.add_child(appsScroll);

        let selectedCategory = 'all';
        const catButtons = new Map();

        let topMatch = null;
        const populateApps = () => {
            appsList.destroy_all_children();
            topMatch = null;
            const query = searchEntry.get_text().trim().toLowerCase();
            const catObj = APP_CATEGORIES.find(c => c.id === selectedCategory);
            const pinnedSet = new Set(this._getPinnedApps());
            const allApps = this._appSystem.get_installed()
            .filter(info => info.should_show())
            .sort((a, b) => (a.get_display_name() || '').localeCompare(b.get_display_name() || ''));

            for (const appInfo of allApps) {
                const name = appInfo.get_display_name() || appInfo.get_name() || '';
                const desc = appInfo.get_description() || '';

                if (query.length > 0) {
                    if (!name.toLowerCase().includes(query) && !desc.toLowerCase().includes(query)) continue;
                } else if (catObj && catObj.match.length > 0) {
                    const cats = (appInfo.get_categories() || '').split(';');
                    if (!catObj.match.some(m => cats.includes(m))) continue;
                }

                if (query.length > 0 && !topMatch) topMatch = appInfo;
                appsList.add_child(this._makeAppButton(appInfo, menu, pinnedSet.has(appInfo.get_id()), populateApps));
            }
        };

        for (const cat of APP_CATEGORIES) {
            const cBtn = new St.Button({
                style_class: `ecws-cat-button${cat.id === 'all' ? ' active' : ''}`,
                reactive: true,
                track_hover: true,
                x_expand: true,
                x_align: Clutter.ActorAlign.FILL,
            });
            cBtn.set_child(new St.Label({
                text: cat.label,
                x_align: Clutter.ActorAlign.START,
                y_align: Clutter.ActorAlign.CENTER,
            }));
            cBtn.connect('clicked', () => {
                selectedCategory = cat.id;
                for (const [id, b] of catButtons.entries()) {
                    if (id === cat.id) b.add_style_class_name('active');
                    else b.remove_style_class_name('active');
                }
                populateApps();
            });
            catButtons.set(cat.id, cBtn);
            catCol.add_child(cBtn);
        }

        searchEntry.clutter_text.connect('text-changed', () => populateApps());
        searchEntry.clutter_text.connect('activate', () => {
            if (!topMatch) return;
            menu.close();
            const shellApp = this._appSystem.lookup_app(topMatch.get_id());
            if (shellApp) shellApp.activate();
            else topMatch.launch([], null);
        });
        searchEntry.clutter_text.connect('key-press-event', (_actor, event) => {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                menu.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        menu.connect('open-state-changed', (_m, isOpen) => {
            if (isOpen) {
                searchEntry.set_text('');
                populateApps();
                this._animateMenuOpen(menu.actor, position);
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 40, () => {
                    if (menu.isOpen) {
                        searchEntry.grab_key_focus();
                        global.stage.set_key_focus(searchEntry.clutter_text);
                    }
                    return GLib.SOURCE_REMOVE;
                });
            }
        });
    }

    _buildRightClickStartMenu(startBtn, position) {
        const side = position === 'top' ? St.Side.TOP : St.Side.BOTTOM;
        const menu = new PopupMenu.PopupMenu(startBtn, 0.0, side);
        Main.uiGroup.add_child(menu.actor);
        menu.actor.hide();

        const addEntry = (label, callback) => {
            const item = new PopupMenu.PopupMenuItem(label);
            item.connect('activate', () => {
                menu.close();
                callback();
            });
            menu.addMenuItem(item);
        };

        addEntry('Elsa-Cute-WinStart Settings', () => this.openPreferences());
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        addEntry('Terminal', () => runFirstAvailable(['ptyxis', 'gnome-terminal', 'kgx', 'x-terminal-emulator']));
        addEntry('Files', () => runFirstAvailable(['nautilus', 'nemo', 'thunar']));
        addEntry('System Settings', () => runFirstAvailable(['gnome-control-center']));
        addEntry('System Monitor', () => runFirstAvailable(['gnome-system-monitor']));
        addEntry('Disks', () => runFirstAvailable(['gnome-disks']));
        addEntry('Software', () => runFirstAvailable(['gnome-software', 'bazaar', 'snap-store']));

        return menu;
    }

    _rebuildPanels() {
        this._destroyPanels();

        const detected = this._publishDetectedMonitors();
        const configs = this._getMonitorConfigs();
        const themeKey = this._settings.get_string('theme');
        const themeDef = THEMES[themeKey] || THEMES['aero-glass'];
        const style = this._settings.get_string('panel-style');
        const opacity = Math.max(0.4, Math.min(1.0, this._settings.get_int('panel-opacity') / 100));
        const height = this._settings.get_int('panel-height');
        const fontSize = this._settings.get_int('font-size');
        const iconSize = this._settings.get_int('icon-size');
        const showStart = this._settings.get_boolean('show-start-button');
        const startLabel = this._settings.get_string('start-button-label');
        const showTray = this._settings.get_boolean('show-system-tray');
        const showClock = this._settings.get_boolean('show-clock');

        // Auto-fallback: never leave the user without a taskbar when undocked
        const anyEnabled = detected.some(monInfo => {
            const cfg = configs[monInfo.connector];
            return cfg ? cfg.enabled !== false : true;
        });

        let fallbackIndex = -1;
        if (detected.length === 1 || !anyEnabled) {
            const primaryMon = detected.find(m => m.primary) || detected[0];
            if (primaryMon) fallbackIndex = primaryMon.index;
        }

        for (const monInfo of detected) {
            const cfg = Object.assign(
                { enabled: true, position: 'bottom', taskSource: 'this', customSources: [] },
                configs[monInfo.connector] || {}
            );

            const isFallback = monInfo.index === fallbackIndex;
            if (!cfg.enabled && !isFallback) continue;
            if (isFallback && !cfg.enabled) cfg.taskSource = 'all';

            const monitor = Main.layoutManager.monitors[monInfo.index];
            const yPos = cfg.position === 'top' ? monitor.y : monitor.y + monitor.height - height;

            const glossHighlight = themeDef.isGlossy
            ? ' box-shadow: inset 0 1px 0 rgba(255,255,255,0.42), 0 -2px 14px rgba(0,0,0,0.32);'
            : '';

            const container = new St.BoxLayout({
                style_class: `ecws-panel theme-${themeKey} style-${style}${this._settings.get_boolean('compact-menu-icons') ? ' ecws-opt-compact' : ''}${this._settings.get_boolean('enable-text-glow') ? ' ecws-opt-glow' : ''}${this._settings.get_boolean('floating-borders') ? ' ecws-opt-floating' : ''}`,
                x: monitor.x,
                y: yPos,
                width: monitor.width,
                height: height,
                reactive: true,
                style: `font-size: ${fontSize}pt; background-color: rgba(${themeDef.panelRgb}, ${opacity});${glossHighlight}`,
            });

            const staticMenus = [];
            const menuManager = new PopupMenu.PopupMenuManager(container);
            let startMenu = null;
            let menuAnchor = null;
            let rightMenu = null;

            if (showStart) {
                const startBtn = new St.Button({
                    style_class: 'ecws-start-button',
                    reactive: true,
                    can_focus: true,
                    track_hover: true,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                const startBox = new St.BoxLayout({ style: 'spacing: 6px;' });
                startBox.add_child(this._createStartIconWidget(iconSize));
                if (startLabel.trim().length > 0) {
                    startBox.add_child(new St.Label({
                        text: startLabel,
                        y_align: Clutter.ActorAlign.CENTER,
                    }));
                }
                startBtn.set_child(startBox);

                menuAnchor = new St.Widget({
                    x: monitor.x,
                    y: yPos,
                    width: 1,
                    height: height,
                    reactive: false,
                });
                Main.uiGroup.add_child(menuAnchor);
                startMenu = this._buildStartMenu(menuAnchor, cfg.position, themeKey);
                rightMenu = this._buildRightClickStartMenu(startBtn, cfg.position);
                staticMenus.push(startMenu, rightMenu);
                menuManager.addMenu(startMenu);
                menuManager.addMenu(rightMenu);
                startMenu.connect('open-state-changed', () => this._scheduleFullscreenRevealSync());
                rightMenu.connect('open-state-changed', () => this._scheduleFullscreenRevealSync());

                startBtn.connect('button-press-event', (_actor, event) => {
                    const button = event.get_button();
                    if (button === 3) {
                        startMenu.close();
                        rightMenu.toggle();
                        return Clutter.EVENT_STOP;
                    }
                    if (button === 1) {
                        rightMenu.close();
                        const isShift = (event.get_state() & Clutter.ModifierType.SHIFT_MASK) !== 0;
                        const action = this._settings.get_string(isShift ? 'start-shift-click-action' : 'start-click-action');
                        if (action === 'overview') {
                            if (startMenu.isOpen) startMenu.close(true);
                            Main.overview.toggle();
                        } else {
                            startMenu.toggle();
                        }
                        return Clutter.EVENT_STOP;
                    }
                    return Clutter.EVENT_PROPAGATE;
                });

                container.add_child(startBtn);
            }

            const tasksBox = new St.BoxLayout({
                style_class: 'ecws-tasks-box',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            container.add_child(tasksBox);

            if (showTray) {
                const trayBtn = new St.Button({
                    style_class: 'ecws-button ecws-tray',
                    reactive: true,
                    track_hover: true,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                const trayBox = new St.BoxLayout({ style: 'spacing: 8px;' });
                const trayIconSize = Math.max(14, iconSize - 3);
                trayBox.add_child(new St.Icon({ icon_name: 'network-wireless-symbolic', icon_size: trayIconSize }));
                trayBox.add_child(new St.Icon({ icon_name: 'bluetooth-active-symbolic', icon_size: trayIconSize }));
                trayBox.add_child(new St.Icon({ icon_name: 'audio-volume-high-symbolic', icon_size: trayIconSize }));
                trayBox.add_child(new St.Icon({ icon_name: 'battery-good-symbolic', icon_size: trayIconSize }));
                trayBtn.set_child(trayBox);

                trayBtn.connect('clicked', () => {
                    this._toggleAnchoredSystemMenu(Main.panel?.statusArea?.quickSettings, trayBtn);
                });
                container.add_child(trayBtn);
            }

            let clockLabel = null;
            if (showClock) {
                const clockBtn = new St.Button({
                    style_class: 'ecws-clock',
                    reactive: true,
                    track_hover: true,
                    y_align: Clutter.ActorAlign.CENTER,
                });
                clockLabel = new St.Label({
                    text: this._formatTime(),
                                          y_align: Clutter.ActorAlign.CENTER,
                });
                clockBtn.set_child(clockLabel);
                clockBtn.connect('clicked', () => {
                    this._toggleAnchoredSystemMenu(Main.panel?.statusArea?.dateMenu, clockBtn);
                });
                container.add_child(clockBtn);
            }

            Main.layoutManager.addChrome(container, {
                affectsStruts: true,
                trackFullscreen: true,
            });

            this._panels.push({
                monitorIndex: monInfo.index,
                connector: monInfo.connector,
                config: cfg,
                container,
                tasksBox,
                clockLabel,
                startMenu,
                menuAnchor,
                rightMenu,
                menus: [],
                staticMenus,
                menuManager,
            });
        }

        this._refreshAllTasks();
    }

    _getFilteredWindowsForPanel(panelObj) {
        const allWindows = global.get_window_actors()
        .map(a => a.meta_window)
        .filter(w => w && !w.is_skip_taskbar() && w.get_window_type() === Meta.WindowType.NORMAL);

        const source = panelObj.config.taskSource || 'this';
        if (source === 'all') return allWindows;

        if (source === 'custom') {
            const allowed = new Set(panelObj.config.customSources || []);
            return allWindows.filter(w => allowed.has(getConnectorForMonitorIndex(w.get_monitor())));
        }

        return allWindows.filter(w => w.get_monitor() === panelObj.monitorIndex);
    }

    _activateOrMinimizeWindow(win) {
        const focusWin = global.display.focus_window;
        if (focusWin === win && !win.minimized) {
            win.minimize();
        } else {
            if (win.minimized) win.unminimize();
            win.activate(global.get_current_time());
        }
    }

    _refreshAllTasks() {
        const mode = this._settings.get_string('task-mode');
        const iconSize = this._settings.get_int('icon-size');
        const focusWin = global.display.focus_window;

        for (const panelObj of this._panels) {
            for (const menu of panelObj.menus) menu.destroy();
            panelObj.menus = [];
            panelObj.tasksBox.destroy_all_children();

            const windows = this._getFilteredWindowsForPanel(panelObj);

            if (mode === 'grouped') {
                const groups = new Map();
                for (const win of windows) {
                    const app = this._windowTracker.get_window_app(win);
                    const key = app ? app.get_id() : (win.get_wm_class() || 'unknown');
                    if (!groups.has(key)) groups.set(key, { app, windows: [] });
                    groups.get(key).windows.push(win);
                }

                for (const { app, windows: groupWins } of groups.values()) {
                    const isActive = groupWins.some(w => w === focusWin);
                    const btn = new St.Button({
                        style_class: `ecws-button ecws-task-button${isActive ? ' active' : ''}`,
                        reactive: true,
                        track_hover: true,
                        y_align: Clutter.ActorAlign.CENTER,
                    });

                    const box = new St.BoxLayout({ style: 'spacing: 6px;' });
                    if (app) box.add_child(app.create_icon_texture(iconSize));
                    const label = new St.Label({
                        text: app ? app.get_name() : (groupWins[0].get_title() || 'Window'),
                                               y_align: Clutter.ActorAlign.CENTER,
                    });
                    label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                    box.add_child(label);

                    if (groupWins.length > 1) {
                        box.add_child(new St.Label({
                            text: `${groupWins.length}`,
                            style_class: 'ecws-badge',
                            y_align: Clutter.ActorAlign.CENTER,
                        }));
                    }

                    btn.set_child(box);

                    btn.connect('button-press-event', (_actor, event) => {
                        if (event.get_button() === 2 && this._settings.get_boolean('middle-click-close')) {
                            const targetWin = groupWins[0];
                            if (targetWin) targetWin.delete(global.get_current_time());
                            return Clutter.EVENT_STOP;
                        }
                        return Clutter.EVENT_PROPAGATE;
                    });

                    if (groupWins.length === 1) {
                        btn.connect('clicked', () => this._activateOrMinimizeWindow(groupWins[0]));
                    } else {
                        const side = panelObj.config.position === 'top' ? St.Side.TOP : St.Side.BOTTOM;
                        const menu = new PopupMenu.PopupMenu(btn, 0.5, side);
                        Main.uiGroup.add_child(menu.actor);
                        menu.actor.hide();
                        for (const w of groupWins) {
                            const item = new PopupMenu.PopupMenuItem(w.get_title() || 'Untitled');
                            item.connect('activate', () => this._activateOrMinimizeWindow(w));
                            menu.addMenuItem(item);
                        }
                        panelObj.menus.push(menu);
                        panelObj.menuManager.addMenu(menu);
                        btn.connect('clicked', () => menu.toggle());
                    }

                    panelObj.tasksBox.add_child(btn);
                }
            } else {
                for (const win of windows) {
                    const app = this._windowTracker.get_window_app(win);
                    const isActive = win === focusWin && !win.minimized;
                    const classes = ['ecws-button', 'ecws-task-button'];
                    if (mode === 'compact') classes.push('compact');
                    if (isActive) classes.push('active');
                    if (win.minimized) classes.push('minimized');

                    const btn = new St.Button({
                        style_class: classes.join(' '),
                                              reactive: true,
                                              track_hover: true,
                                              y_align: Clutter.ActorAlign.CENTER,
                    });

                    const box = new St.BoxLayout({ style: 'spacing: 6px;' });
                    if (app) box.add_child(app.create_icon_texture(iconSize));

                    if (mode === 'separate') {
                        const label = new St.Label({
                            text: win.get_title() || (app ? app.get_name() : 'Window'),
                                                   y_align: Clutter.ActorAlign.CENTER,
                        });
                        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                        box.add_child(label);
                    }

                    btn.set_child(box);
                    btn.connect('clicked', () => this._activateOrMinimizeWindow(win));
                    panelObj.tasksBox.add_child(btn);
                }
            }
        }
    }

    _formatTime() {
        const use24h = this._settings.get_boolean('clock-24h');
        const showDate = this._settings.get_boolean('clock-show-date');
        const timeFmt = use24h ? '%H:%M' : '%I:%M %p';
        const fmt = showDate ? `%a %b %e  ${timeFmt}` : timeFmt;
        return GLib.DateTime.new_now_local().format(fmt);
    }

    _startClock() {
        this._clockTimerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
            const now = this._formatTime();
            for (const panelObj of this._panels) {
                if (panelObj.clockLabel) panelObj.clockLabel.set_text(now);
            }
            return GLib.SOURCE_CONTINUE;
        });
    }
}
