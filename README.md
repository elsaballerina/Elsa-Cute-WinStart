# 🌸 Elsa-Cute-WinStart ✨ v2.0

A cute, glossy, **Open-Shell & Windows 7-inspired** multi-monitor taskbar and Start Menu for GNOME Shell (46–51) on **Fedora, Ubuntu, and Debian**.

Built with 💖 by [Elsa Ballerina](https://elsaballerina.github.io/).

---

## ✨ What's New in v2.0

* **Open-Shell / Windows 7 Two-Column Start Menu:**
  * **Left Column:** Pinned Favorites (right-click any app to Pin/Unpin), Quick Launch, **All Programs** toggle, and instant **type-to-search** (press `Super/Win`, start typing right away, and hit `Enter` to launch).
  * **Right Column:** Linux **User Avatar & Distro Badge**, left-aligned **Places** (*Home, Documents, Downloads, Pictures, Music, System Settings, Terminal, Software, WinStart Settings*), and a 4-button **Power Bar** (*Shutdown, Reboot, Lock, Logoff*) with cute hover labels.
  * Switchable back to the **Classic Categories** layout anytime in Settings.
* **Glossy Aero Glass & Pastel Skins:**
  * 4 new glossy themes (**Aero Glass**, **Win7 Midnight**, **Sakura Gloss**, **Lavender Glass**) alongside the 5 calm v1.0 themes (**Dark**, **Light**, **Sakura Pink**, **Pastel Lavender**, **Mint Cream**).
  * Live **Glass Opacity** slider, specular highlights, smooth slide/fade animations (respects GNOME Reduced Motion), and 4 panel styles (*Aero Glossy Pill, Soft Cute, Classic 98 Bevel, Compact Minimal*).
* **Custom Start Button:**
  * Auto-detects **Fedora, Ubuntu, or Debian** for a native distro logo, or choose the **Glossy Start Orb**, **Cute Blossom 🌸**, default system icon, or **any custom `.png`/`.svg` image**.
* **Cross-Distro Polish & True Bar Hiding:**
  * Compatible with **GNOME 46–51** (Fedora Workstation, Ubuntu 24.04/26.04, Debian 13).
  * Smart app fallbacks (`ptyxis` / `gnome-terminal` / `kgx`, `gnome-software` / `bazaar` / `snap-store`).
  * Truly hides the default **GNOME Top Bar** and **Ubuntu Built-in Dock** across all monitors, and restores them cleanly when toggled off.
* **🌸 Dock and Lock Screen Protection (Multi-Monitor):**
  * **Prevent DisplayLink USB Sleep:** One-click toggle to stop USB-C DisplayLink docks from dropping external monitors when locking the screen.
  * **Prevent Screen Blank on Idle:** Disables GNOME display blanking and remembers your previous timer to restore it later.
  * **✨ Wake External Monitors:** One-click button to restart `displaylink-driver.service` without unplugging your dock.
  * **Auto-Fallback:** Automatically keeps a taskbar visible on your primary screen when undocked.

---

## 🚀 Installation

```bash
git clone https://github.com/elsaballerina/Elsa-Cute-WinStart.git
cd Elsa-Cute-WinStart
./install.sh
```

After installing, **log out and log back in** (required on Wayland to load GNOME Shell extensions).

### Open Settings
```bash
gnome-extensions prefs elsa-cute-winstart@elsaballerina.github.io
```
Or right-click the **Start** button and select **Elsa-Cute-WinStart Settings**.

---

## 🧹 Uninstall

```bash
cd Elsa-Cute-WinStart
./uninstall.sh
```

---

## 💜 Credits & License

Created by **Elsa Ballerina** — [https://elsaballerina.github.io/](https://elsaballerina.github.io/)  
Released under the MIT License.
