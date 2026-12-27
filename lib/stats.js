import os from "node:os";
import fs from "node:fs";
import { spawn } from "node:child_process";

const EVERY = 2000;
const KEEP = 60; // two minutes of history

/** CIM class names are the same in every Windows language, unlike performance counter names. */
const WATCH = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$name = (Get-CimInstance Win32_VideoController | Sort-Object AdapterRAM -Descending | Select-Object -First 1).Name
while ($true) {
  $gpu = $null
  $e = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine -Filter "Name LIKE '%engtype_3D%'"
  if ($e) { $gpu = [double]($e | Measure-Object UtilizationPercentage -Sum).Sum }
  $n = Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface
  $down = [double]($n | Measure-Object BytesReceivedPersec -Sum).Sum
  $up = [double]($n | Measure-Object BytesSentPersec -Sum).Sum
  [Console]::Out.WriteLine((@{ gpuName = $name; gpu = $gpu; down = $down; up = $up } | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
  Start-Sleep -Seconds 2
}`;

const cpuTimes = () =>
  os.cpus().reduce(
    (sum, c) => {
      const all = Object.values(c.times).reduce((a, b) => a + b, 0);
      return { all: sum.all + all, idle: sum.idle + c.times.idle };
    },
    { all: 0, idle: 0 },
  );

/** Live readings. CPU and memory are always on because they cost nothing; the rest only while watched. */
export class PcStats {
  constructor({ onSample, drive = os.homedir(), command = null }) {
    this.onSample = onSample;
    this.drive = drive;
    this.command =
      command ??
      (process.platform === "win32"
        ? ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WATCH]]
        : null);
    this.last = cpuTimes();
    this.history = { cpu: [], ram: [], gpu: [], down: [], up: [] };
    this.extra = null;
    this.child = null;
    this.now = null;
  }

  start() {
    this.timer = setInterval(() => this.sample(), EVERY);
  }

  sample() {
    const t = cpuTimes();
    const all = t.all - this.last.all;
    const cpu = all > 0 ? Math.round(100 * (1 - (t.idle - this.last.idle) / all)) : 0;
    this.last = t;
    const total = os.totalmem();
    const used = total - os.freemem();
    let disk = null;
    if (this.child)
      try {
        const s = fs.statfsSync(this.drive);
        disk = { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
      } catch {
        // drive not readable; shown as unavailable
      }
    this.now = {
      cpu,
      cpuName: os.cpus()[0]?.model.replace(/\s+/g, " ").trim() ?? "",
      threads: os.cpus().length,
      ram: { used, total },
      disk,
      uptime: os.uptime(),
      gpu: this.extra?.gpu ?? null,
      gpuName: this.extra?.gpuName ?? null,
      down: this.extra?.down ?? null,
      up: this.extra?.up ?? null,
      waiting: !!this.child && !this.extra,
    };
    const add = (k, v) => {
      if (v == null) return;
      this.history[k].push(v);
      if (this.history[k].length > KEEP) this.history[k].shift();
    };
    add("cpu", cpu);
    add("ram", Math.round((100 * used) / total));
    if (this.extra) for (const k of ["gpu", "down", "up"]) add(k, this.extra[k]);
    this.onSample({ ...this.now, history: this.history });
  }

  /** @param {boolean} on true while the PC tab is on screen */
  watch(on) {
    if (on && !this.child && this.command) {
      const child = spawn(this.command[0], this.command[1], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
      this.child = child;
      let rest = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        const lines = (rest + chunk).split("\n");
        rest = lines.pop();
        for (const l of lines)
          try {
            const r = JSON.parse(l);
            const num = (v) => (Number.isFinite(v) ? v : null);
            this.extra = {
              gpu: num(r.gpu) == null ? null : Math.min(100, Math.round(r.gpu)),
              gpuName: typeof r.gpuName === "string" ? r.gpuName : null,
              down: num(r.down),
              up: num(r.up),
            };
          } catch {
            // not a reading
          }
      });
      const gone = () => {
        if (this.child === child) this.child = this.extra = null;
      };
      child.on("error", gone);
      child.on("exit", gone);
    } else if (!on && this.child) {
      const child = this.child;
      this.child = this.extra = null;
      this.history.gpu = [];
      this.history.down = [];
      this.history.up = [];
      child.kill();
    }
  }

  stop() {
    clearInterval(this.timer);
    this.watch(false);
  }
}
