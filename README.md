# 🌸 Elsa-Cute-WinStart ✨ v3.0

A cute, glossy, Open-Shell & Windows 7-inspired multi-monitor taskbar and Start Menu for GNOME Shell (46–51) on **Fedora**, **Ubuntu**, and **Debian**.

Built with 💖 by [Elsa Ballerina](https://elsaballerina.github.io/).

---

## ✨ What's New in v3.0

* **🐧 Linux-First Start Menu & Identity:**
  * **Vertical Distro Banner:** Auto-detects your Linux distribution (e.g., *Fedora Workstation*) along the left edge of the Start Menu, or displays your own custom phrase with auto-fit sizing.
  * **Refined Linux Sidebar:** Quick access to *Home, Documents, Downloads, Recent Files, System Monitor, Software, System Settings, Terminal, Quick Run...,* and *WinStart Settings*.
  * **5-Button Power Bar:** Added **💤 Suspend** alongside *Shutdown, Reboot, Lock,* and *Logoff* with cute hover labels.
* **🛠️ New `Customize` Tab & Sidebar Builder:**
  * **Right Sidebar Customizer:** Reorder (`↑` / `↓`), toggle visibility, or reset the sidebar to default anytime.
  * **Dynamic Dividers:** Add (`+ Add Divider`), move, or delete as many horizontal separators as you want.
  * **✨ Custom Sidebar Shortcuts:** Create custom sidebar buttons with a name, icon preset or emoji, and smart launcher (folders open in Files, URLs open in your browser, commands run directly).
  * **Start & Super Key Controls:** Choose whether Left-Click, Shift + Click, or the Super (Win) key opens **WinStart Menu** or **GNOME Activities Overview**.
* **❄️ Glossy Aero Glass & Pastel Skins:**
  * Added **Neon Frost** alongside *Aero Glass, Win7 Midnight, Sakura Gloss, Lavender Glass* and the 5 calm v1.0 themes (*Dark, Light, Sakura Pink, Pastel Lavender, Mint Cream*).
  * Live Glass Opacity slider, specular highlights, smooth animations (respects GNOME Reduced Motion), and 4 panel styles (*Aero Glossy Pill, Soft Cute, Classic 98 Bevel, Compact Minimal*).
* **⏱️ Clock Format & Taskbar Upgrades:**
  * Toggle **24-Hour / 12-Hour (AM/PM)** time and optionally show the short weekday and date beside the clock.
  * **Middle-Click to Close:** Close any open application window by middle-clicking its taskbar button.
* **💾 Backup, Restore & Safe Exit:**
  * **Export / Import JSON Backup:** Save and restore your skins, pinned apps, custom shortcuts, sidebar layout, and monitor settings.
  * **Return to Default GNOME (Cold Switch):** One-click button to safely restore the standard GNOME top bar, dock, and Super key, then disable Elsa-Cute-WinStart.
* **🌸 Dock & Lock Screen Protection (Multi-Monitor):**
  * **Prevent DisplayLink USB Sleep**, **Prevent Screen Blank on Idle**, **✨ Wake External Monitors**, and **Auto-Fallback** when undocked.
  * Compatible with GNOME 46–51 with native Fedora, Ubuntu, and Debian Start logos or custom `.png`/`.svg` icons.

---

## 🚀 Installation

```bash
git clone [https://github.com/elsaballerina/Elsa-Cute-WinStart.git](https://github.com/elsaballerina/Elsa-Cute-WinStart.git)
cd Elsa-Cute-WinStart
./install.sh
```

After installing, **log out and log back in** (required on Wayland to load GNOME Shell extensions).

### Open Settings

```bash
gnome-extensions prefs elsa-cute-winstart@elsaballerina.github.io
```

Or right-click the Start button and select **Elsa-Cute-WinStart Settings**.

---

## 🧹 Uninstall

```bash
cd Elsa-Cute-WinStart
./uninstall.sh
```

---

## 💜 Credits & License

Created by **Elsa Ballerina** — https://elsaballerina.github.io/  
Released under the **MIT License**.
