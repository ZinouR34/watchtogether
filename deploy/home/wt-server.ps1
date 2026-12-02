<#
WatchTogether home server: runs the whole WatchTogether server on this Windows PC
(until you have a VPS). Friends' apps connect to https://<name>.duckdns.org.

  npm run server:setup      once: creates D:\WatchTogether-Server\.env (DuckDNS name, token, secrets)
  npm run server:start      starts Docker Desktop if needed, then the server; waits until it is up
  npm run server:stop       stops the server (accounts, groups and messages are kept)
  npm run server:status     what is running + checks (DuckDNS, HTTPS certificate, public IP)
  npm run server:logs       live logs; one service: npm run server:logs -- media
  npm run server:backup     database backup now (into D:\WatchTogether-Server\backups)
  npm run server:update     backup, rebuild from this folder's code, restart
  npm run server:shortcut   Desktop icon "WatchTogether Server": starts the server, then opens the app

Or: powershell -ExecutionPolicy Bypass -File deploy\home\wt-server.ps1 <command>
Server folder: D:\WatchTogether-Server (another one: set WT_SERVER_DIR). Guide: docs/HOME-SERVER.md
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('setup', 'start', 'stop', 'status', 'logs', 'backup', 'update', 'shortcut')]
  [string]$Command = 'status',
  [Parameter(Position = 1)]
  [string]$Service = '',
  [string]$ServerDir = '',
  [string]$Subdomain = '',
  [string]$Email = '',
  [switch]$OpenApp,
  [switch]$PauseOnExit
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $ServerDir) {
  if ($env:WT_SERVER_DIR) { $ServerDir = $env:WT_SERVER_DIR } else { $ServerDir = 'D:\WatchTogether-Server' }
}
$EnvFile = Join-Path $ServerDir '.env'
$BackupDir = Join-Path $ServerDir 'backups'
$Project = 'watchtogether-home'
$ComposeFiles = @(
  '-f', (Join-Path $RepoRoot 'deploy\oracle\docker-compose.yml'),
  '-f', (Join-Path $RepoRoot 'deploy\home\docker-compose.home.yml')
)

function Write-Step([string]$Text) { Write-Host "> $Text" -ForegroundColor Cyan }
function Write-Ok([string]$Text) { Write-Host "  OK  $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  !!  $Text" -ForegroundColor Yellow }

# Runs a program and returns its exit code and output (stderr dropped). Never throws.
function Get-NativeOutput([string]$Exe, [string[]]$ArgList) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = & $Exe @ArgList 2>$null } finally { $ErrorActionPreference = $previous }
  return @{ Code = $LASTEXITCODE; Output = (($out | ForEach-Object { "$_" }) -join "`n").Trim() }
}

# docker compose for the home server (all arguments are passed through).
function Invoke-Compose {
  $all = @('compose', '-p', $Project, '--env-file', $EnvFile) + $ComposeFiles + $args
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { & docker @all | Out-Host } finally { $ErrorActionPreference = $previous }
  if ($LASTEXITCODE -ne 0) { throw "docker compose $($args -join ' ') failed (exit code $LASTEXITCODE)." }
}

function Read-Settings {
  if (-not (Test-Path -LiteralPath $EnvFile)) {
    throw "No server settings yet ($EnvFile). Run first: npm run server:setup"
  }
  $settings = @{}
  foreach ($line in Get-Content -LiteralPath $EnvFile) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') { $settings[$Matches[1]] = $Matches[2].Trim() }
  }
  foreach ($key in 'APP_DOMAIN', 'MEDIA_DOMAIN', 'DUCKDNS_SUBDOMAIN') {
    if (-not $settings[$key]) { throw "$key is missing in $EnvFile" }
  }
  return $settings
}

function Find-Docker {
  if (Get-Command docker -ErrorAction SilentlyContinue) { return }
  foreach ($bin in @((Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\resources\bin'), (Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin'))) {
    if (Test-Path (Join-Path $bin 'docker.exe')) { $env:Path = "$bin;$env:Path"; return }
  }
  throw 'Docker Desktop is not installed (https://www.docker.com/products/docker-desktop/).'
}

function Test-Docker {
  Find-Docker
  return (Get-NativeOutput 'docker' @('info', '--format', '{{.ServerVersion}}')).Code -eq 0
}

function Start-Docker {
  if (Test-Docker) { return }
  $exe = @((Join-Path $env:LOCALAPPDATA 'Programs\DockerDesktop\Docker Desktop.exe'), (Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe')) |
    Where-Object { Test-Path $_ } | Select-Object -First 1
  if (-not $exe) { throw 'Docker Desktop is not installed (https://www.docker.com/products/docker-desktop/).' }
  Write-Step 'Starting Docker Desktop (up to 3 minutes)...'
  Start-Process -FilePath $exe
  $deadline = (Get-Date).AddMinutes(3)
  while (-not (Test-Docker)) {
    if ((Get-Date) -gt $deadline) { throw 'Docker Desktop did not start within 3 minutes. Open it, wait for "Engine running", then try again.' }
    Start-Sleep -Seconds 3
  }
  Write-Ok 'Docker Desktop is running.'
}

function New-Secret([int]$Length) {
  $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $buffer = New-Object byte[] 64
  $text = New-Object Text.StringBuilder
  try {
    while ($text.Length -lt $Length) {
      $rng.GetBytes($buffer)
      # 248 = 4 x 62: dropping bytes above it keeps every character equally likely.
      foreach ($b in $buffer) { if ($b -lt 248 -and $text.Length -lt $Length) { [void]$text.Append($alphabet[$b % 62]) } }
    }
  } finally { $rng.Dispose() }
  return $text.ToString()
}

# This PC's addresses on the home network (what the router must forward to).
function Get-LanAddresses {
  return @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | ForEach-Object {
      [pscustomobject]@{ Adapter = $_.InterfaceAlias; Address = $_.IPv4Address.IPAddress; Router = $_.IPv4DefaultGateway.NextHop }
    })
}

# Public IPv4 of this internet connection, asked from a STUN server (what the media server does).
function Get-PublicAddress {
  foreach ($server in @(@('stun.cloudflare.com', 3478), @('stun.l.google.com', 19302))) {
    $udp = New-Object System.Net.Sockets.UdpClient
    try {
      $udp.Client.ReceiveTimeout = 3000
      $request = New-Object byte[] 20
      $request[1] = 1; $request[4] = 0x21; $request[5] = 0x12; $request[6] = 0xA4; $request[7] = 0x42
      $id = New-Object byte[] 12
      [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($id)
      [Array]::Copy($id, 0, $request, 8, 12)
      [void]$udp.Send($request, 20, $server[0], $server[1])
      $from = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
      $answer = $udp.Receive([ref]$from)
      $i = 20
      while ($i + 4 -le $answer.Length) {
        $type = $answer[$i] * 256 + $answer[$i + 1]
        $length = $answer[$i + 2] * 256 + $answer[$i + 3]
        if ($type -eq 0x20 -and $answer[$i + 5] -eq 1) {
          return '{0}.{1}.{2}.{3}' -f ($answer[$i + 8] -bxor 0x21), ($answer[$i + 9] -bxor 0x12), ($answer[$i + 10] -bxor 0xA4), ($answer[$i + 11] -bxor 0x42)
        }
        $i += 4 + $length + ((4 - $length % 4) % 4)
      }
    } catch {
      # try the next server
    } finally { $udp.Close() }
  }
  return $null
}

# GET https://<host>/api/health. -Local sends it to this PC directly (127.0.0.1) instead
# of the public address, which tests Caddy + certificate without the router.
function Test-Https([string]$HostName, [switch]$Local) {
  $curlArgs = @('-sS', '--ssl-no-revoke', '--max-time', '8', '-o', 'NUL', '-w', '%{http_code}')
  if ($Local) { $curlArgs += @('--resolve', "${HostName}:443:127.0.0.1") }
  $result = Get-NativeOutput 'curl.exe' ($curlArgs + "https://$HostName/api/health")
  return ($result.Code -eq 0 -and $result.Output -eq '200')
}

function Get-AppHealth {
  return (Get-NativeOutput 'docker' @('inspect', '--format', '{{.State.Health.Status}}', "$Project-app-1")).Output
}

function Wait-Ready($Settings) {
  Write-Step 'Waiting for the app (database + voice server)...'
  $deadline = (Get-Date).AddMinutes(5)
  while ((Get-AppHealth) -ne 'healthy') {
    if ((Get-Date) -gt $deadline) { throw 'The app is not ready after 5 minutes. See: npm run server:logs -- app' }
    Start-Sleep -Seconds 3
  }
  Write-Ok 'The app is running.'

  Write-Step "Checking HTTPS for $($Settings.APP_DOMAIN) (the first time Caddy gets a certificate: up to 2 minutes)..."
  $deadline = (Get-Date).AddMinutes(2)
  while (-not (Test-Https $Settings.APP_DOMAIN -Local)) {
    if ((Get-Date) -gt $deadline) {
      Write-Warn 'No valid HTTPS certificate yet, so friends can NOT connect. Usually: the router does not'
      Write-Warn 'forward TCP 80 + 443 to this PC yet, or DuckDNS does not point at this connection.'
      Write-Warn 'Run "npm run server:status" for details, and see docs/HOME-SERVER.md.'
      return $false
    }
    Start-Sleep -Seconds 5
  }
  Write-Ok "HTTPS certificate OK: https://$($Settings.APP_DOMAIN)"
  return $true
}

function Open-App {
  $shortcut = Join-Path ([Environment]::GetFolderPath('Desktop')) 'WatchTogether.lnk'
  $electron = Join-Path $RepoRoot 'desktop\node_modules\electron\dist\electron.exe'
  if (Test-Path $shortcut) {
    Invoke-Item $shortcut
  } elseif (Test-Path $electron) {
    $desktopDir = Join-Path $RepoRoot 'desktop'
    Start-Process -FilePath $electron -ArgumentList "`"$desktopDir`"" -WorkingDirectory $desktopDir
  } else {
    Write-Warn 'WatchTogether app not found: run "npm run desktop:install", then "npm run desktop:shortcut".'
    return
  }
  Write-Ok 'Opening WatchTogether.'
}

function Invoke-Setup {
  if (Test-Path -LiteralPath $EnvFile) {
    throw "$EnvFile already exists - not overwriting it (it holds the database password)."
  }
  Write-Host ''
  Write-Host 'WatchTogether home server - setup' -ForegroundColor Cyan
  Write-Host 'You need a free DuckDNS name: open https://www.duckdns.org, sign in, type a name under'
  Write-Host '"sub domain", click "add domain", and copy the "token" shown at the top of the page.'
  Write-Host ''

  $name = $Subdomain
  if (-not $name) { $name = Read-Host 'Your DuckDNS name (for example zwatch, without .duckdns.org)' }
  $name = ($name.Trim().ToLowerInvariant()) -replace '\.duckdns\.org$', ''
  if ($name -notmatch '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$') { throw "'$name' is not a valid DuckDNS name." }

  $token = $env:WT_DUCKDNS_TOKEN
  if (-not $token) {
    $secure = Read-Host 'Your DuckDNS token (stays hidden while you paste it)' -AsSecureString
    $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $token = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  }
  $token = $token.Trim()
  if ($token -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') {
    throw 'That is not a DuckDNS token (it looks like 1a2b3c4d-1a2b-1a2b-1a2b-1a2b3c4d5e6f).'
  }

  $mail = $Email
  if (-not $mail) { $mail = Read-Host 'Your email (Let''s Encrypt writes there if the HTTPS certificate has a problem)' }
  $mail = $mail.Trim()
  if ($mail -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { throw "'$mail' is not an email address." }

  if (-not $env:WT_SKIP_DUCKDNS_CHECK) {
    Write-Step "Pointing $name.duckdns.org at this internet connection..."
    $answer = (Invoke-RestMethod -UseBasicParsing -TimeoutSec 20 -Uri "https://www.duckdns.org/update?domains=$name&token=$token&verbose=true").ToString()
    if (-not $answer.StartsWith('OK')) { throw 'DuckDNS refused the name or the token (answer: KO). Check both on duckdns.org.' }
    Write-Ok "$name.duckdns.org -> $(($answer -split "`n")[1])"
  }

  New-Item -ItemType Directory -Force -Path $ServerDir, $BackupDir | Out-Null
  $lines = @(
    '# WatchTogether home server settings, written by deploy/home/wt-server.ps1 setup',
    "# on $(Get-Date -Format 'yyyy-MM-dd'). KEEP THIS FILE PRIVATE AND SAFE: it holds the database",
    '# password and the keys that sign everyone in. Keep a copy in your password manager; it moves',
    '# to the VPS later together with a backup (docs/HOME-SERVER.md, "Moving to a VPS").',
    '',
    '# Free address from duckdns.org. The app is https://<name>.duckdns.org (built into the desktop app).',
    "DUCKDNS_SUBDOMAIN=$name",
    "DUCKDNS_TOKEN=$token",
    "APP_DOMAIN=$name.duckdns.org",
    "MEDIA_DOMAIN=live.$name.duckdns.org",
    "ACME_EMAIL=$mail",
    '',
    '# Secrets (random, generated on this PC)',
    "POSTGRES_PASSWORD=$(New-Secret 40)",
    "AUTH_SECRET=$(New-Secret 48)",
    "MEDIA_SECRET=$(New-Secret 48)",
    "CRON_SECRET=$(New-Secret 40)",
    '',
    '# Database backups: every hour (kept 48 h) and one per day (kept 30 days), on this drive.',
    "BACKUP_DIR=$($BackupDir -replace '\\', '/')",
    'BACKUP_KEEP_HOURS=48',
    'BACKUP_KEEP_DAYS=30',
    "BACKUP_PASSPHRASE=$(New-Secret 40)",
    'BACKUP_OFFSITE=',
    '',
    '# Voice + video. The router forwards these to this PC: TCP 7891 and UDP 7892.',
    'MEDIA_TCP_PORT=7891',
    'MEDIA_UDP_PORT=7892',
    '# Empty = found automatically, and checked again every 5 minutes (home IPs change).',
    'MEDIA_ANNOUNCED_ADDRESS='
  )
  [IO.File]::WriteAllText($EnvFile, ($lines -join "`n") + "`n", (New-Object Text.UTF8Encoding $false))
  # Readable by you only.
  [void](Get-NativeOutput 'icacls.exe' @($EnvFile, '/inheritance:r', '/grant:r', "$($env:USERDOMAIN)\$($env:USERNAME):(F)"))
  Write-Ok "Settings saved: $EnvFile (copy it into your password manager)"

  Write-Host ''
  Write-Host 'Next: in your router, forward these ports to this PC' -ForegroundColor Cyan
  foreach ($lan in Get-LanAddresses) { Write-Host "  this PC = $($lan.Address) ($($lan.Adapter)); router page: http://$($lan.Router)" }
  Write-Host '  TCP 80, TCP 443, TCP 7891, UDP 7892'
  Write-Host 'Then: npm run server:start'
}

function Invoke-Start {
  $settings = Read-Settings
  Start-Docker
  New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
  if ((Get-NativeOutput 'docker' @('image', 'inspect', "watchtogether-home-app:$($settings.MEDIA_DOMAIN)")).Code -ne 0) {
    Write-Step 'First start: building the server (about 5-10 minutes)...'
    Invoke-Compose up -d --build --remove-orphans
  } else {
    Write-Step 'Starting the server...'
    Invoke-Compose up -d --remove-orphans
  }
  $reachable = Wait-Ready $settings
  Write-Host ''
  if ($reachable) {
    Write-Host "WatchTogether server is ON: https://$($settings.APP_DOMAIN)" -ForegroundColor Green
  } else {
    Write-Host 'WatchTogether server is running on this PC, but friends cannot reach it yet (see above).' -ForegroundColor Yellow
  }
  Write-Host 'It keeps running while this PC is on and Docker Desktop is open (stop: npm run server:stop).'
  if ($OpenApp) { Open-App }
}

function Invoke-Update {
  $settings = Read-Settings
  Start-Docker
  if ((Get-AppHealth) -eq 'healthy') {
    Write-Step 'Backing up the database first...'
    Invoke-Compose exec -T backup wt-backup now
  }
  Write-Step 'Rebuilding from the code in this folder (a few minutes)...'
  Invoke-Compose build
  Invoke-Compose up -d --remove-orphans
  [void](Wait-Ready $settings)
}

function Invoke-Status {
  $settings = Read-Settings
  $app = $settings.APP_DOMAIN
  if (-not (Test-Docker)) { Write-Warn 'Docker Desktop is not running, so the server is OFF (npm run server:start).'; return }
  Invoke-Compose ps --format 'table {{.Service}}\t{{.Status}}'

  Write-Step 'Checks'
  $health = Get-AppHealth
  if ($health -eq 'healthy') { Write-Ok 'App, database and voice server are healthy.' } else { Write-Warn "App: $(if ($health) { $health } else { 'not running' })" }

  $public = Get-PublicAddress
  $dns = $null
  try { $dns = (Resolve-DnsName -Name $app -Type A -DnsOnly -NoHostsFile -ErrorAction Stop | Where-Object { $_.Type -eq 'A' } | Select-Object -First 1).IPAddress } catch { }
  if (-not $public) { Write-Warn 'Could not find this connection''s public IP (no internet?).' }
  elseif ($dns -eq $public) { Write-Ok "$app -> $public (this connection)" }
  else { Write-Warn "$app -> $(if ($dns) { $dns } else { 'nothing' }), but this connection is $public. The duckdns container fixes it within 5 minutes; check: npm run server:logs -- duckdns" }

  if (Test-Https $app -Local) { Write-Ok "HTTPS certificate is valid (Caddy)." }
  else { Write-Warn 'No valid HTTPS certificate: the router must forward TCP 80 + 443 to this PC (see: npm run server:logs -- caddy).' }

  if (Test-Https $app) { Write-Ok "This PC reaches https://$app through the internet address." }
  else { Write-Warn "This PC cannot open https://$app through its internet address (ports not forwarded, or the router has no 'NAT loopback'). Test from a phone on mobile data." }

  foreach ($lan in Get-LanAddresses) { Write-Host "  this PC on the home network: $($lan.Address) ($($lan.Adapter)), router http://$($lan.Router)" }
  Write-Host "  router must forward to it: TCP 80, TCP 443, TCP $($settings.MEDIA_TCP_PORT), UDP $($settings.MEDIA_UDP_PORT)"
  Write-Host "  real test: on a phone using mobile data (Wi-Fi off), open https://$app - you should see the sign-in page."
}

function Invoke-Shortcut {
  $shell = New-Object -ComObject WScript.Shell
  $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
  $icon = Join-Path $RepoRoot 'desktop\static\icon.ico'
  $startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
  foreach ($dir in @([Environment]::GetFolderPath('Desktop'), $startMenu)) {
    $link = $shell.CreateShortcut((Join-Path $dir 'WatchTogether Server.lnk'))
    $link.TargetPath = $powershell
    $link.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" start -OpenApp -PauseOnExit"
    $link.WorkingDirectory = $RepoRoot
    $link.Description = 'Start the WatchTogether server on this PC, then open WatchTogether'
    if (Test-Path $icon) { $link.IconLocation = "$icon,0" }
    $link.Save()
    Write-Ok "Shortcut: $($link.FullName)"
  }
}

$failed = $false
try {
  switch ($Command) {
    'setup' { Invoke-Setup }
    'start' { Invoke-Start }
    'stop' {
      [void](Read-Settings)
      if (Test-Docker) { Invoke-Compose down; Write-Ok 'Server stopped. Friends see "Can''t connect" until you start it again.' }
      else { Write-Ok 'Docker Desktop is not running: the server is already off.' }
    }
    'status' { Invoke-Status }
    'logs' {
      [void](Read-Settings)
      Find-Docker
      if ($Service) { Invoke-Compose logs -f --tail 100 $Service } else { Invoke-Compose logs -f --tail 100 }
    }
    'backup' { [void](Read-Settings); Find-Docker; Invoke-Compose exec -T backup wt-backup now; Write-Ok "Backups: $BackupDir" }
    'update' { Invoke-Update }
    'shortcut' { Invoke-Shortcut }
  }
} catch {
  $failed = $true
  Write-Host ''
  Write-Host "ERROR: $($_.Exception.Message)" -ForegroundColor Red
} finally {
  if ($PauseOnExit) {
    if ($failed) { [void](Read-Host 'Press Enter to close') } else { Start-Sleep -Seconds 8 }
  }
}
if ($failed) { exit 1 }
