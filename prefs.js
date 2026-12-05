import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { THEMES, STYLES, TASK_MODES, MENU_LAYOUTS, START_ICON_TYPES } from './themes.js';

function addCuteHeader(page) {
    const group = new Adw.PreferencesGroup();
    const label = new Gtk.Label({
        use_markup: true,
        label: '<span size="x-large" weight="bold">🌸 Elsa-Cute-WinStart ✨ v2.0</span>',
        halign: Gtk.Align.CENTER,
        margin_top: 4,
        margin_bottom: 4,
    });
    group.add(label);
    page.add(group);
}

function addCuteFooter(page) {
    const group = new Adw.PreferencesGroup();
    const label = new Gtk.Label({
        use_markup: true,
        label: '🌸 Made with 💖 by <a href="https://elsaballerina.github.io">Elsa Ballerina</a> 🌸',
        halign: Gtk.Align.CENTER,
        margin_top: 8,
        margin_bottom: 4,
    });
    group.add(label);
    page.add(group);
}

export default class ElsaCuteWinStartPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_title('🌸 Elsa-Cute-WinStart ✨ v2.0');
        window.set_default_size(680, 660);

        const bindSwitch = (group, title, key, subtitle = null) => {
            const opts = { title };
            if (subtitle) opts.subtitle = subtitle;
            const row = new Adw.SwitchRow(opts);
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
            return row;
        };

        const addCombo = (group, title, mapObj, settingKey, labelFn = v => v) => {
            const keys = Object.keys(mapObj);
            const model = new Gtk.StringList();
            keys.forEach(k => model.append(labelFn(mapObj[k])));
            const row = new Adw.ComboRow({
                title,
                model,
                selected: Math.max(0, keys.indexOf(settings.get_string(settingKey))),
            });
            row.connect('notify::selected', () => {
                settings.set_string(settingKey, keys[row.selected]);
            });
            group.add(row);
            return row;
        };

        // =====================================================
        // PAGE 1: APPEARANCE & GLOSS
        // =====================================================
        const appearancePage = new Adw.PreferencesPage({
            title: 'Appearance',
            icon_name: 'applications-graphics-symbolic',
        });
        window.add(appearancePage);
        addCuteHeader(appearancePage);

        const themeGroup = new Adw.PreferencesGroup({
            title: 'Skins, Glass & Motion',
            description: 'Glossy Aero glass and calm pastel themes with live transparency.',
        });
        appearancePage.add(themeGroup);

        addCombo(themeGroup, 'Color Theme / Skin', THEMES, 'theme', v => v.label);
        addCombo(themeGroup, 'Panel Style', STYLES, 'panel-style');

        // Transparency / Opacity Slider
        const opacityRow = new Adw.ActionRow({
            title: 'Glass Opacity (%)',
                                             subtitle: 'Adjust translucency of the taskbar and Start Menu',
        });
        const opacityScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            adjustment: new Gtk.Adjustment({
                lower: 45,
                upper: 100,
                step_increment: 1,
                value: settings.get_int('panel-opacity'),
            }),
            draw_value: true,
            digits: 0,
            hexpand: true,
            width_request: 180,
            valign: Gtk.Align.CENTER,
        });
        opacityScale.connect('value-changed', () => {
            settings.set_int('panel-opacity', Math.round(opacityScale.get_value()));
        });
        opacityRow.add_suffix(opacityScale);
        themeGroup.add(opacityRow);

        bindSwitch(
            themeGroup,
            'Smooth Menu Animations',
            'enable-animations',
            'Automatically respects GNOME Reduced Motion'
        );

        bindSwitch(
            themeGroup,
            'Compact Start Menu Items',
            'compact-menu-icons',
            'Tighten app row spacing to fit more items in view'
        );
        bindSwitch(
            themeGroup,
            'Subtle Text Glow',
            'enable-text-glow',
            'Add a soft halo behind taskbar and menu text for readability'
        );
        bindSwitch(
            themeGroup,
            'Floating Border Accent',
            'floating-borders',
            'Highlight the Start Menu and taskbar edge with a soft accent outline'
        );
        bindSwitch(
            themeGroup,
            'Show Vertical Distro Caption',
            'show-distro-banner',
            'Display a vertical Linux distro banner along the Start Menu edge'
        );
        const bannerTextRow = new Adw.EntryRow({
            title: 'Custom Vertical Banner Text (5-6 words, blank = auto-detect)',
            text: settings.get_string('distro-banner-text'),
        });
        bannerTextRow.connect('changed', () => {
            settings.set_string('distro-banner-text', bannerTextRow.text);
        });
        settings.bind('show-distro-banner', bannerTextRow, 'sensitive', Gio.SettingsBindFlags.GET);
        themeGroup.add(bannerTextRow);

        const sizeGroup = new Adw.PreferencesGroup({ title: 'Sizing & Desktop Integration' });
        appearancePage.add(sizeGroup);

        const addSpinRow = (title, key, min, max, step = 1) => {
            const row = new Adw.SpinRow({
                title,
                adjustment: new Gtk.Adjustment({
                    lower: min,
                    upper: max,
                    step_increment: step,
                    value: settings.get_int(key),
                }),
            });
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            sizeGroup.add(row);
        };

        addSpinRow('Taskbar Height (px)', 'panel-height', 28, 64, 2);
        addSpinRow('Icon Size (px)', 'icon-size', 14, 36, 2);
        addSpinRow('Font Size (pt)', 'font-size', 9, 18, 1);

        bindSwitch(
            sizeGroup,
            'Hide Default GNOME Top Bar',
            'hide-top-panel',
            'Turn off anytime to bring the standard top bar back'
        );
        bindSwitch(
            sizeGroup,
            'Hide Ubuntu Built-in Dock',
            'hide-ubuntu-dock',
            'Prevents overlapping bars on Ubuntu Desktop'
        );

        addCuteFooter(appearancePage);

        // =====================================================
        // PAGE 2: START MENU & TASKBAR
        // =====================================================
        const tasksPage = new Adw.PreferencesPage({
            title: 'Start & Tasks',
            icon_name: 'view-list-symbolic',
        });
        window.add(tasksPage);
        addCuteHeader(tasksPage);

        const menuSizeGroup = new Adw.PreferencesGroup({
            title: '📐 Start Menu Size',
            description: 'Adjust the Start Menu width and height to see more apps at once.',
        });
        tasksPage.add(menuSizeGroup);

        let isResettingSize = false;

        const savedW = settings.get_int('menu-width');
        const savedH = settings.get_int('menu-height');

        const widthRow = new Adw.ActionRow({
            title: 'Menu Width',
            subtitle: 'Widen the menu to give app names more breathing room',
        });
        const widthValLabel = new Gtk.Label({
            label: savedW > 0 ? `${savedW}px` : 'Default',
            width_chars: 7,
            valign: Gtk.Align.CENTER,
        });
        const widthScale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 440, 1000, 10);
        widthScale.set_size_request(180, -1);
        widthScale.set_valign(Gtk.Align.CENTER);
        widthScale.set_draw_value(false);
        widthScale.set_value(savedW > 0 ? savedW : 540);
        widthScale.connect('value-changed', () => {
            if (isResettingSize) return;
            const v = Math.round(widthScale.get_value());
            widthValLabel.set_label(`${v}px`);
            settings.set_int('menu-width', v);
        });
        widthRow.add_suffix(widthValLabel);
        widthRow.add_suffix(widthScale);
        menuSizeGroup.add(widthRow);

        const heightRow = new Adw.ActionRow({
            title: 'Menu Height',
            subtitle: 'Make the menu taller to see more programs without scrolling',
        });
        const heightValLabel = new Gtk.Label({
            label: savedH > 0 ? `${savedH}px` : 'Default',
            width_chars: 7,
            valign: Gtk.Align.CENTER,
        });
        const heightScale = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 360, 920, 10);
        heightScale.set_size_request(180, -1);
        heightScale.set_valign(Gtk.Align.CENTER);
        heightScale.set_draw_value(false);
        heightScale.set_value(savedH > 0 ? savedH : 490);
        heightScale.connect('value-changed', () => {
            if (isResettingSize) return;
            const v = Math.round(heightScale.get_value());
            heightValLabel.set_label(`${v}px`);
            settings.set_int('menu-height', v);
        });
        heightRow.add_suffix(heightValLabel);
        heightRow.add_suffix(heightScale);
        menuSizeGroup.add(heightRow);

        const resetSizeRow = new Adw.ActionRow({
            title: 'Reset Start Menu Size',
            subtitle: 'Restore the Start Menu back to its default width and height',
        });
        const resetSizeBtn = new Gtk.Button({
            label: '↺ Reset',
            valign: Gtk.Align.CENTER,
        });
        resetSizeBtn.connect('clicked', () => {
            isResettingSize = true;
            settings.set_int('menu-width', 0);
            settings.set_int('menu-height', 0);
            widthScale.set_value(540);
            heightScale.set_value(490);
            widthValLabel.set_label('Default');
            heightValLabel.set_label('Default');
            isResettingSize = false;
            window.add_toast(new Adw.Toast({ title: '✨ Start Menu size reset to default!', timeout: 3 }));
        });
        resetSizeRow.add_suffix(resetSizeBtn);
        menuSizeGroup.add(resetSizeRow);

        const menuGroup = new Adw.PreferencesGroup({
            title: 'Open-Shell Start Menu',
            description: 'Right-click any app inside the Start Menu to Pin or Unpin it.',
        });
        tasksPage.add(menuGroup);

        addCombo(menuGroup, 'Menu Layout', MENU_LAYOUTS, 'menu-layout');
        bindSwitch(menuGroup, 'Show User Avatar and Distro Badge', 'show-user-avatar');
        bindSwitch(menuGroup, 'Show Power Bar (Shutdown, Reboot, Lock, Logoff)', 'show-power-bar');

        const startGroup = new Adw.PreferencesGroup({ title: 'Start Button Customization' });
        tasksPage.add(startGroup);

        bindSwitch(startGroup, 'Show Start Button', 'show-start-button');
        bindSwitch(startGroup, 'Open Start Menu with Super (Win) Key', 'override-super-key');

        const startLabelRow = new Adw.EntryRow({
            title: 'Start Button Text',
            text: settings.get_string('start-button-label'),
        });
        startLabelRow.connect('changed', () => {
            settings.set_string('start-button-label', startLabelRow.text);
        });
        startGroup.add(startLabelRow);

        const iconTypeRow = addCombo(startGroup, 'Start Button Icon Style', START_ICON_TYPES, 'start-icon-type');

        const customIconRow = new Adw.ActionRow({
            title: 'Custom Start Icon (.png / .svg)',
                                                subtitle: settings.get_string('custom-start-icon') || 'No image selected',
                                                visible: settings.get_string('start-icon-type') === 'custom',
        });
        const browseBtn = new Gtk.Button({
            label: 'Choose Image...',
            valign: Gtk.Align.CENTER,
        });
        browseBtn.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({ title: 'Select Start Button Icon' });
            const filter = new Gtk.FileFilter();
            filter.set_name('Images (PNG, SVG)');
            filter.add_mime_type('image/png');
            filter.add_mime_type('image/svg+xml');
            const filters = new Gio.ListStore({ item_type: Gtk.FileFilter });
            filters.append(filter);
            dialog.set_filters(filters);

            dialog.open(window, null, (dlg, res) => {
                try {
                    const file = dlg.open_finish(res);
                    if (file) {
                        const path = file.get_path();
                        settings.set_string('custom-start-icon', path);
                        customIconRow.set_subtitle(path);
                    }
                } catch (_e) {
                    // User cancelled
                }
            });
        });
        customIconRow.add_suffix(browseBtn);
        startGroup.add(customIconRow);

        iconTypeRow.connect('notify::selected', () => {
            customIconRow.visible = settings.get_string('start-icon-type') === 'custom';
        });

        const taskGroup = new Adw.PreferencesGroup({ title: 'Taskbar, Tray & Clock' });
        tasksPage.add(taskGroup);

        addCombo(taskGroup, 'Task Grouping Mode', TASK_MODES, 'task-mode');
        bindSwitch(taskGroup, 'Show System Tray (Sound, Network, Bluetooth, Power)', 'show-system-tray');
        bindSwitch(taskGroup, 'Show Clock', 'show-clock');

        addCuteFooter(tasksPage);

        // =====================================================
        // PAGE 3: MONITORS (PER-SCREEN CONTROL)
        // =====================================================
        const monitorsPage = new Adw.PreferencesPage({
            title: 'Monitors',
            icon_name: 'video-display-symbolic',
        });
        window.add(monitorsPage);
        addCuteHeader(monitorsPage);

        // --- DOCK & LOCK SCREEN PROTECTION ---
        const dockGroup = new Adw.PreferencesGroup({
            title: '🌸 Dock and Lock Screen Protection',
            description: 'Keep USB-C DisplayLink docks and external monitors awake when locking your screen.',
        });
        monitorsPage.add(dockGroup);

        const showToast = msg => {
            window.add_toast(new Adw.Toast({ title: msg, timeout: 3 }));
        };

        const runAdminCmd = (cmd, onDone) => {
            try {
                const proc = Gio.Subprocess.new(
                    ['pkexec', 'sh', '-c', cmd],
                    Gio.SubprocessFlags.NONE
                );
                proc.wait_check_async(null, (p, res) => {
                    try {
                        p.wait_check_finish(res);
                        onDone(true);
                    } catch (_e) {
                        onDone(false);
                    }
                });
            } catch (_e) {
                onDone(false);
            }
        };

        // Switch 1: Prevent DisplayLink USB Sleep (udev rule)
        const rulePath = '/etc/udev/rules.d/99-displaylink-no-suspend.rules';
        let udevBusy = false;
        const usbSleepRow = new Adw.SwitchRow({
            title: '🔌 Prevent DisplayLink USB Sleep',
            subtitle: 'Keeps DisplayLink USB-C docks awake so external screens stay connected on lock (asks for admin permission)',
            active: GLib.file_test(rulePath, GLib.FileTest.EXISTS),
        });
        usbSleepRow.connect('notify::active', () => {
            if (udevBusy) return;
            const wantOn = usbSleepRow.active;
            const cmd = wantOn
                ? `printf '%s\\n' 'ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="17e9", ATTR{power/control}="on", ATTR{power/autosuspend}="-1"' > ${rulePath} && udevadm control --reload-rules && udevadm trigger`
                : `rm -f ${rulePath} && udevadm control --reload-rules && udevadm trigger`;

            udevBusy = true;
            usbSleepRow.sensitive = false;
            runAdminCmd(cmd, ok => {
                const actual = GLib.file_test(rulePath, GLib.FileTest.EXISTS);
                usbSleepRow.active = actual;
                usbSleepRow.sensitive = true;
                udevBusy = false;
                if (ok) {
                    showToast(actual ? '✨ DisplayLink USB sleep disabled!' : '🌸 DisplayLink USB sleep restored!');
                } else {
                    showToast('Cancelled — no changes made.');
                }
            });
        });
        dockGroup.add(usbSleepRow);

        // Switch 2: Prevent Screen Blank on Idle (GNOME idle-delay)
        const sessionSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.session' });
        const blankRow = new Adw.SwitchRow({
            title: '🌙 Prevent Screen Blank on Idle',
            subtitle: 'Stops GNOME from turning off displays while idle or locked. Turning this off restores your previous timer.',
            active: sessionSettings.get_uint('idle-delay') === 0,
        });
        blankRow.connect('notify::active', () => {
            if (blankRow.active) {
                const current = sessionSettings.get_uint('idle-delay');
                if (current > 0) settings.set_int('saved-idle-delay', current);
                sessionSettings.set_uint('idle-delay', 0);
                showToast('✨ Screen blanking disabled!');
            } else {
                const saved = settings.get_int('saved-idle-delay');
                sessionSettings.set_uint('idle-delay', saved > 0 ? saved : 300);
                showToast('🌙 Previous screen blank timer restored!');
            }
        });
        dockGroup.add(blankRow);

        // Action Row: One-Click Wake External Monitors
        const wakeRow = new Adw.ActionRow({
            title: '🖥️ Wake External Monitors',
            subtitle: 'Restarts the DisplayLink driver if your dock ever drops external displays (no unplugging needed!)',
        });
        const wakeBtn = new Gtk.Button({
            label: '✨ Wake Now',
            valign: Gtk.Align.CENTER,
        });
        wakeBtn.connect('clicked', () => {
            wakeBtn.sensitive = false;
            runAdminCmd('systemctl restart displaylink-driver.service', ok => {
                wakeBtn.sensitive = true;
                showToast(ok ? '✨ DisplayLink monitors woken up!' : 'Could not restart DisplayLink service.');
            });
        });
        wakeRow.add_suffix(wakeBtn);
        dockGroup.add(wakeRow);

        let detected = [];
        try {
            detected = JSON.parse(settings.get_string('detected-monitors') || '[]');
        } catch (_e) {
            detected = [];
        }

        let configs = {};
        try {
            configs = JSON.parse(settings.get_string('monitor-config') || '{}');
        } catch (_e) {
            configs = {};
        }

        const saveConfigs = () => {
            settings.set_string('monitor-config', JSON.stringify(configs));
        };

        if (detected.length === 0) {
            const emptyGroup = new Adw.PreferencesGroup({
                title: 'No Monitors Detected Yet',
                description: 'Enable the extension first so it can detect your connected displays.',
            });
            monitorsPage.add(emptyGroup);
            addCuteFooter(monitorsPage);
            return;
        }

        const sourceKeys = ['this', 'all', 'custom'];
        const sourceLabels = ['This Screen Only', 'All Screens', 'Custom Screen Selection'];

        for (const mon of detected) {
            if (!configs[mon.connector]) {
                configs[mon.connector] = {
                    enabled: true,
                    position: 'bottom',
                    taskSource: 'this',
                    customSources: [mon.connector],
                };
            }
            const monCfg = configs[mon.connector];

            const group = new Adw.PreferencesGroup({
                title: `${mon.connector}${mon.primary ? ' (Primary)' : ''}`,
                                                   description: `Resolution: ${mon.width} × ${mon.height}`,
            });
            monitorsPage.add(group);

            const enableRow = new Adw.SwitchRow({
                title: 'Show Taskbar on This Screen',
                subtitle: 'Auto-fallback keeps a taskbar visible on your primary screen when undocked',
                active: monCfg.enabled,
            });
            enableRow.connect('notify::active', () => {
                monCfg.enabled = enableRow.active;
                saveConfigs();
            });
            group.add(enableRow);

            const posModel = new Gtk.StringList();
            posModel.append('Bottom');
            posModel.append('Top');
            const posRow = new Adw.ComboRow({
                title: 'Position',
                model: posModel,
                selected: monCfg.position === 'top' ? 1 : 0,
            });
            posRow.connect('notify::selected', () => {
                monCfg.position = posRow.selected === 1 ? 'top' : 'bottom';
                saveConfigs();
            });
            group.add(posRow);

            const srcModel = new Gtk.StringList();
            sourceLabels.forEach(l => srcModel.append(l));
            const srcRow = new Adw.ComboRow({
                title: 'Show Tasks From',
                model: srcModel,
                selected: Math.max(0, sourceKeys.indexOf(monCfg.taskSource || 'this')),
            });
            group.add(srcRow);

            const customExpander = new Adw.ExpanderRow({
                title: 'Custom Source Screens',
                subtitle: 'Choose which screens feed tasks into this taskbar',
                visible: monCfg.taskSource === 'custom',
            });

            for (const other of detected) {
                const checkRow = new Adw.SwitchRow({
                    title: other.connector,
                    active: (monCfg.customSources || []).includes(other.connector),
                });
                checkRow.connect('notify::active', () => {
                    const set = new Set(monCfg.customSources || []);
                    if (checkRow.active) set.add(other.connector);
                    else set.delete(other.connector);
                    monCfg.customSources = Array.from(set);
                    saveConfigs();
                });
                customExpander.add_row(checkRow);
            }
            group.add(customExpander);

            srcRow.connect('notify::selected', () => {
                monCfg.taskSource = sourceKeys[srcRow.selected];
                customExpander.visible = monCfg.taskSource === 'custom';
                saveConfigs();
            });
        }

        addCuteFooter(monitorsPage);
    }
}
