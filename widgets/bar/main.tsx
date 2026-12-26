import app from "ags/gtk4/app";
import { For, createBinding, createComputed, createState, onCleanup } from "ags";
import { Astal, Gdk, Gtk } from "ags/gtk4";
import GLib from "gi://GLib?version=2.0";
import { SysTray, hasTrayItems } from "./modules/SysTray.tsx";
import Separator from "./modules/Separator.tsx";
import { HyprlandWorkspaces } from "./modules/Workspaces.tsx";
import Volume from "./modules/Volume.tsx";
import NotificationButton from "./modules/NotificationButton.tsx";
import Hardware from "./modules/Hardware.tsx";
import SystemInfo from "./modules/SystemInfo/main.tsx";
import Time from "./modules/Time.tsx";
import OsIcon from "./modules/OsIcon.tsx";
import Media, { hasMediaPlayer } from "./modules/Media.tsx";
import options from "options.ts";
import { compositor } from "utils/compositor/detector";

const HIDE_DELAY_MS = 320;
const HOTSPOT_THICKNESS_PX = 3;

function hasOpenBarPopup(): boolean {
  return Boolean(
    app.get_window("system-menu")?.visible ||
      app.get_window("logout-menu")?.visible,
  );
}

function Bar({ gdkmonitor, ...props }: any) {
  const { TOP, LEFT, RIGHT, BOTTOM } = Astal.WindowAnchor;
  const monitorName: string = gdkmonitor?.get_connector?.() ?? "";

  const [hovered, setHovered] = createState(false);
  let hideTimerId = 0;

  const cancelHideTimer = () => {
    if (hideTimerId !== 0) {
      GLib.source_remove(hideTimerId);
      hideTimerId = 0;
    }
  };

  const revealOnHover = () => {
    cancelHideTimer();
    if (!hovered.get()) setHovered(true);
  };

  const scheduleHide = () => {
    cancelHideTimer();
    hideTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HIDE_DELAY_MS, () => {
      if (hasOpenBarPopup()) {
        return GLib.SOURCE_CONTINUE;
      }
      hideTimerId = 0;
      setHovered(false);
      return GLib.SOURCE_REMOVE;
    });
  };

  onCleanup(() => {
    cancelHideTimer();
  });

  // Smart visibility: always visible when auto-hide is off, on an empty
  // workspace, or while the pointer is hovering the top edge / bar.
  const isWorkspaceEmpty = createComputed(
    [compositor.focusedWorkspace, compositor.workspaces],
    (fw, wss) => {
      if (fw && (!monitorName || !fw.monitor || fw.monitor === monitorName)) {
        return !fw.occupied;
      }
      if (monitorName) {
        const monWs = wss.find((w) => w.monitor === monitorName && w.focused);
        if (monWs) return !monWs.occupied;
      }
      return fw ? !fw.occupied : true;
    },
  );

  const barVisible = createComputed(
    [options["bar.auto-hide"], isWorkspaceEmpty, hovered],
    (autoHide, empty, isHovered) => !autoHide || empty || isHovered,
  );

  const hotspotVisible = createComputed(
    [options["bar.auto-hide"], barVisible],
    (autoHide, visible) => Boolean(autoHide && !visible),
  );

  const anchor = options["bar.position"]((pos) => {
    switch (pos) {
      case "bottom":
        return BOTTOM | LEFT | RIGHT;
      case "top":
      default:
        return TOP | LEFT | RIGHT;
    }
  });

  const marginTop = createComputed(
    [options["bar.style"], options["bar.position"]],
    (style, position) => {
      if (style === "corners") return 0;
      return position === "top" ? 6 : 0;
    },
  );

  const marginBottom = createComputed(
    [options["bar.style"], options["bar.position"]],
    (style, position) => {
      if (style === "corners") return 0;
      return position === "bottom" ? 6 : 0;
    },
  );

  const horizontalMargin = createComputed([options["bar.style"]], (style) =>
    style === "corners" ? 0 : 6,
  );

  // Use IGNORE exclusivity in auto-hide mode so windows never resize/jump when
  // the bar slides in and out.
  const exclusivity = options["bar.auto-hide"]((autoHide) =>
    autoHide ? Astal.Exclusivity.IGNORE : Astal.Exclusivity.EXCLUSIVE,
  );

  const barWin = (
    <window
      visible={barVisible}
      name="bar"
      namespace="bar"
      cssClasses={createComputed(
        [options["bar.style"], options["bar.ink"]],
        (style, ink) => [
          "Bar",
          `bar-style-${style ?? "expanded"}`,
          `bar-ink-${ink ?? "auto"}`,
        ],
      )}
      gdkmonitor={gdkmonitor}
      layer={Astal.Layer.TOP}
      exclusivity={exclusivity}
      application={app}
      anchor={anchor}
      marginTop={marginTop}
      marginLeft={horizontalMargin}
      marginRight={horizontalMargin}
      marginBottom={marginBottom}
      $={(self: Gtk.Window) => {
        const motion = new Gtk.EventControllerMotion();
        const enterId = motion.connect("enter", revealOnHover);
        const motionId = motion.connect("motion", revealOnHover);
        const leaveId = motion.connect("leave", scheduleHide);
        self.add_controller(motion);
        onCleanup(() => {
          motion.disconnect(enterId);
          motion.disconnect(motionId);
          motion.disconnect(leaveId);
          self.remove_controller(motion);
        });
      }}
      {...props}
    >
      <overlay>
        <centerbox hexpand cssClasses={["centerbox"]}>
          {/* Left: App Context, Media & Hardware Telemetry */}
          <box halign={Gtk.Align.START} valign={Gtk.Align.CENTER} $type="start" spacing={4}>
            <box valign={Gtk.Align.CENTER} visible={options["bar.modules.os-icon.enable"]}>
              <OsIcon />
            </box>
            <Separator visible={options["bar.modules.os-icon.enable"]} />
            <Media />
            <Separator visible={hasMediaPlayer} />
            <Hardware />
          </box>

          {/* Center: Standalone Workspace Pill Island (Zero jitter, pure fluid sliding) */}
          <box $type="center" halign={Gtk.Align.CENTER} valign={Gtk.Align.CENTER}>
            <HyprlandWorkspaces />
          </box>

          {/* Right: Apps Tray, Quick Controls & Time */}
          <box halign={Gtk.Align.END} valign={Gtk.Align.CENTER} $type="end" spacing={2}>
            <SysTray />
            <Separator visible={hasTrayItems} />
            <Volume />
            <NotificationButton />
            <SystemInfo />
            <Separator />
            <Time />
          </box>
        </centerbox>
      </overlay>
    </window>
  ) as Gtk.Window;

  // Invisible 3px top-edge hover trigger strip (active only while bar is hidden).
  const hotspotWin = (
    <window
      visible={hotspotVisible}
      name={`bar-hotspot-${monitorName || "default"}`}
      namespace="bar-hotspot"
      cssClasses={["bar-hotspot"]}
      gdkmonitor={gdkmonitor}
      layer={Astal.Layer.TOP}
      exclusivity={Astal.Exclusivity.IGNORE}
      application={app}
      anchor={anchor}
      $={(self: Gtk.Window) => {
        const motion = new Gtk.EventControllerMotion();
        const enterId = motion.connect("enter", revealOnHover);
        const motionId = motion.connect("motion", revealOnHover);
        self.add_controller(motion);
        onCleanup(() => {
          motion.disconnect(enterId);
          motion.disconnect(motionId);
          self.remove_controller(motion);
        });
      }}
    >
      <box hexpand cssClasses={["bar-hotspot-hit"]} heightRequest={HOTSPOT_THICKNESS_PX} />
    </window>
  ) as Gtk.Window;

  barWin.connect("destroy", () => {
    hotspotWin.destroy();
  });

  return barWin;
}

function MonitorSetup({ monitor }: { monitor: Gdk.Monitor }) {
  return <Bar gdkmonitor={monitor} />;
}

export default function () {
  const monitors = createBinding(app, "monitors");
  return (
    <For each={monitors} cleanup={(win) => (win as Gtk.Window).destroy()}>
      {(monitor) => <MonitorSetup monitor={monitor} />}
    </For>
  );
}
