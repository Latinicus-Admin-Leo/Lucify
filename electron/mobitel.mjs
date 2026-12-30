/**
 * Mobitel spojen USB-om, kako ga vidi Windows.
 *
 * Mobitel nije disk nego uređaj (MTP), pa do njega ne vodi nijedna putanja i
 * Node ga ne zna otvoriti. Zna ga Explorer, a do Explorera se dolazi kroz
 * `Shell.Application`, iz PowerShella: isti onaj popis koji se vidi pod „Ovo
 * računalo”. Otud dvije kratke skripte: jedna pita što je u mapi Lucifyja na
 * mobitelu, a druga otvori dva prozora, jedan uz drugi.
 *
 * Ništa se na mobitel ne piše odavde. Pjesme povuče čovjek.
 */

import { spawn } from "node:child_process";

/** Mapa koju Lucify na mobitelu čita (`LucifyMapaPlugin.java`). */
const MAPA = "hr.lucify.svirac";

/* Nađe mapu Lucifyja na prvom spojenom uređaju koji je ima. Imena spremišta
   („Interna memorija”) ovise o jeziku i proizvođaču, pa se ne traže imenom. */
const NADI = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$ljuska = New-Object -ComObject Shell.Application
function Find-Child($roditelj, $ime) {
  foreach ($s in $roditelj.GetFolder.Items()) { if ($s.Name -eq $ime) { return $s } }
  return $null
}
$mapa = $null
$uredaja = 0
foreach ($u in $ljuska.Namespace(17).Items()) {
  if ($u.IsFileSystem -or -not $u.IsFolder) { continue }
  $uredaja++
  foreach ($spremiste in $u.GetFolder.Items()) {
    if (-not $spremiste.IsFolder) { continue }
    $x = Find-Child $spremiste 'Android'
    if ($x) { $x = Find-Child $x 'media' }
    if ($x) { $x = Find-Child $x '${MAPA}' }
    if ($x) { $mapa = $x; $uredaj = $u.Name; break }
  }
  if ($mapa) { break }
}
`;

const POPIS = `${NADI}
if (-not $mapa) {
  ConvertTo-Json @{ nadeno = $false; uredaja = $uredaja } -Compress
  exit
}
$imena = New-Object System.Collections.ArrayList
function Add-Names($m, $dubina) {
  foreach ($s in $m.GetFolder.Items()) {
    if ($s.IsFolder) { if ($dubina -lt 3) { Add-Names $s ($dubina + 1) } }
    else { [void]$imena.Add($s.Name) }
  }
}
Add-Names $mapa 0
ConvertTo-Json @{ nadeno = $true; uredaj = $uredaj; imena = @($imena) } -Compress
`;

/* Prozori se slažu tek kad se oba pojave: Explorer ih otvara kad stigne. */
const OTVORI = `${NADI}
if (-not $mapa) { exit 1 }
$prije = @($ljuska.Windows() | ForEach-Object { $_.HWND })
Start-Process explorer.exe -ArgumentList ('"' + $env:LUCIFY_IZVOR + '"')
$lijevi = $null
for ($i = 0; $i -lt 40 -and -not $lijevi; $i++) {
  Start-Sleep -Milliseconds 200
  $lijevi = $ljuska.Windows() | Where-Object { $prije -notcontains $_.HWND } | Select-Object -First 1
}
if ($lijevi) { $prije += $lijevi.HWND }
$mapa.InvokeVerb()
$desni = $null
for ($i = 0; $i -lt 40 -and -not $desni; $i++) {
  Start-Sleep -Milliseconds 200
  $desni = $ljuska.Windows() | Where-Object { $prije -notcontains $_.HWND } | Select-Object -First 1
}
Add-Type -Namespace Lucify -Name Prozor -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int s, int v, bool r);
'@
[void][Lucify.Prozor]::SetProcessDPIAware()
Add-Type -AssemblyName System.Windows.Forms
$p = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$pola = [int]($p.Width / 2)
if ($lijevi) {
  [void][Lucify.Prozor]::ShowWindow([IntPtr]$lijevi.HWND, 9)
  [void][Lucify.Prozor]::MoveWindow([IntPtr]$lijevi.HWND, $p.X, $p.Y, $pola, $p.Height, $true)
}
if ($desni) {
  [void][Lucify.Prozor]::ShowWindow([IntPtr]$desni.HWND, 9)
  [void][Lucify.Prozor]::MoveWindow([IntPtr]$desni.HWND, $p.X + $pola, $p.Y, $pola, $p.Height, $true)
  [void][Lucify.Prozor]::SetForegroundWindow([IntPtr]$desni.HWND)
}
if ($lijevi) { [void][Lucify.Prozor]::SetForegroundWindow([IntPtr]$lijevi.HWND) }
`;

/** @param {string} skripta @param {Record<string, string>} [okolina] @returns {Promise<string>} */
function powershell(skripta, okolina = {}) {
  return new Promise((vrati, pukni) => {
    /* `-Sta`, jer Explorerovi predmeti traže jednonitni stan, i kodirano, da se
       navodnici ne raspadnu putem. */
    const p = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Sta", "-EncodedCommand", Buffer.from(skripta, "utf16le").toString("base64")],
      { windowsHide: true, env: { ...process.env, ...okolina } },
    );
    let van = "";
    let greska = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => (van += d));
    p.stderr.on("data", (d) => (greska += d));
    p.on("error", pukni);
    p.on("close", (kod) => (kod ? pukni(new Error(greska.trim().slice(0, 400) || "PowerShell: " + kod)) : vrati(van)));
  });
}

/**
 * Što je u mapi Lucifyja na spojenom mobitelu.
 * @returns {Promise<{ nadeno: boolean, uredaja?: number, uredaj?: string, imena?: string[] }>}
 */
export async function procitajMobitel() {
  const van = await powershell(POPIS);
  return JSON.parse(van.slice(van.indexOf("{")));
}

/** Mapa s novim pjesmama lijevo, mobitel desno. @param {string} izvor */
export async function otvoriProzore(izvor) {
  await powershell(OTVORI, { LUCIFY_IZVOR: izvor });
}
