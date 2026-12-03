@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "REHA_BAT=%~f0"
title 家屋調査報告書

echo 家屋調査報告書アプリ（reha-home-visit）を起動しています。アプリ使用中は、この画面を閉じないでください。
echo 終了するときは、この画面を閉じてください。
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$raw = [System.IO.File]::ReadAllText($env:REHA_BAT, [System.Text.Encoding]::GetEncoding(932)); $mark = '### REHA-SERVER-SCRIPT ###'; $i = $raw.LastIndexOf($mark); if ($i -lt 0) { Write-Host 'server script not found'; exit 1 }; & ([scriptblock]::Create($raw.Substring($i)))"
set "REHA_ERR=%ERRORLEVEL%"
echo.
if not "%REHA_ERR%"=="0" (
  echo サーバーの起動に失敗しました。上のメッセージを確認してから、何かキーを押すとこの画面を閉じます。
) else (
  echo サーバーが停止しました。何かキーを押すとこの画面を閉じます。
)
pause >nul
exit /b %REHA_ERR%

### REHA-SERVER-SCRIPT ###
$ErrorActionPreference = 'Continue'

$root = [System.IO.Path]::GetFullPath((Get-Location).Path)
if (-not $root.EndsWith('\')) { $root += '\' }

if (-not (Test-Path -LiteralPath ($root + 'index.html'))) {
  Write-Host 'index.html が見つかりません。解凍した reha-home-visit フォルダの中にある アプリ起動.bat を実行してください。'
  exit 1
}

function Test-FreePort {
  param([int]$Port)
  $listener = $null
  try {
    $listener = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback, $Port)
    $listener.Start()
    return $true
  } catch {
    return $false
  } finally {
    if ($null -ne $listener) {
      try { $listener.Stop() } catch {}
    }
  }
}

function Get-RealCommand {
  param([string]$Name)
  $cmd = Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $cmd) { return $null }
  $src = [string]$cmd.Source
  if ($src -match '\\WindowsApps\\') { return $null }
  if (-not $src) { return $null }
  return $src
}

function Open-AppBrowser {
  param([string]$Url)
  $escaped = $Url.Replace("'", "''")
  $command = @"
`$u = '$escaped'
Start-Sleep -Seconds 2
try { Start-Process `$u; exit 0 } catch {}
`$edges = @((Join-Path `$env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
`$pf86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')
if (`$pf86) { `$edges += (Join-Path `$pf86 'Microsoft\Edge\Application\msedge.exe') }
foreach (`$edge in `$edges) {
  if (`$edge -and (Test-Path -LiteralPath `$edge)) {
    Start-Process -FilePath `$edge -ArgumentList `$u
    exit 0
  }
}
exit 1
"@
  try {
    Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList @(
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $command
    ) | Out-Null
  } catch {
    try { Start-Process $Url } catch {
      Write-Host "ブラウザを自動で開けませんでした。次のアドレスを開いてください: $Url"
    }
  }
}

function Start-StaticServer {
  param([int]$ListenPort)
  $sets = @(
    @("http://localhost:$ListenPort/", "http://127.0.0.1:$ListenPort/"),
    @("http://localhost:$ListenPort/"),
    @("http://127.0.0.1:$ListenPort/")
  )
  $listener = $null
  foreach ($set in $sets) {
    $candidate = New-Object System.Net.HttpListener
    $added = $false
    foreach ($prefix in $set) {
      try {
        $candidate.Prefixes.Add($prefix)
        $added = $true
      } catch {}
    }
    if (-not $added) {
      try { $candidate.Close() } catch {}
      continue
    }
    try {
      $candidate.Start()
      $listener = $candidate
      break
    } catch {
      try { $candidate.Close() } catch {}
    }
  }
  if ($null -eq $listener) {
    Write-Host 'PowerShell でサーバーを開始できませんでした。セキュリティ設定でローカル待受が止められている可能性があります。'
    exit 1
  }

  $mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'text/javascript; charset=utf-8'
    '.mjs'  = 'text/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.gif'  = 'image/gif'
    '.svg'  = 'image/svg+xml'
    '.webp' = 'image/webp'
    '.ico'  = 'image/x-icon'
    '.txt'  = 'text/plain; charset=utf-8'
    '.map'  = 'application/json; charset=utf-8'
    '.woff' = 'font/woff'
    '.woff2' = 'font/woff2'
  }

  $url = "http://localhost:$ListenPort/index.html"
  Write-Host 'Windows 標準の PowerShell で起動します。'
  Write-Host $url
  Open-AppBrowser $url

  try {
    while ($listener.IsListening) {
      $async = $listener.BeginGetContext($null, $null)
      while (-not $async.AsyncWaitHandle.WaitOne(400)) {}
      $context = $null
      try { $context = $listener.EndGetContext($async) } catch { continue }
      if ($null -eq $context) { continue }
      try {
        $request = $context.Request
        $response = $context.Response
        $method = $request.HttpMethod
        if ($method -ne 'GET' -and $method -ne 'HEAD') {
          $response.StatusCode = 405
          $response.Close()
          continue
        }
        $relative = [System.Uri]::UnescapeDataString($request.Url.AbsolutePath)
        if ([string]::IsNullOrEmpty($relative) -or $relative -eq '/') { $relative = '/index.html' }
        $relative = $relative.TrimStart('/')
        $relative = $relative -replace '/', [System.IO.Path]::DirectorySeparatorChar
        if ($relative.Contains(':') -or $relative.Contains([char]0)) {
          $response.StatusCode = 400
          $response.Close()
          continue
        }
        $full = [System.IO.Path]::GetFullPath((Join-Path $root $relative))
        if (-not $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)) {
          $response.StatusCode = 403
          $response.Close()
          continue
        }
        if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
          $missing = [System.Text.Encoding]::UTF8.GetBytes('Not Found')
          $response.StatusCode = 404
          $response.ContentType = 'text/plain; charset=utf-8'
          $response.ContentLength64 = $missing.Length
          if ($method -eq 'GET') { $response.OutputStream.Write($missing, 0, $missing.Length) }
          $response.Close()
          continue
        }
        $extension = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
        if ($mime.ContainsKey($extension)) {
          $response.ContentType = $mime[$extension]
        } else {
          $response.ContentType = 'application/octet-stream'
        }
        $bytes = [System.IO.File]::ReadAllBytes($full)
        $response.StatusCode = 200
        $response.ContentLength64 = $bytes.Length
        $response.KeepAlive = $false
        if ($method -eq 'GET' -and $bytes.Length -gt 0) {
          $response.OutputStream.Write($bytes, 0, $bytes.Length)
        }
        $response.Close()
      } catch {
        try { $context.Response.Abort() } catch {}
      }
    }
  } finally {
    try { $listener.Stop() } catch {}
    try { $listener.Close() } catch {}
  }
}

$port = $null
foreach ($candidatePort in 8080..8090) {
  if (Test-FreePort $candidatePort) {
    $port = $candidatePort
    break
  }
}
if ($null -eq $port) {
  Write-Host 'ポート 8080 から 8090 まで、すべて使用中です。さきに開いた起動画面を閉じてから、もう一度実行してください。'
  exit 1
}

$python = Get-RealCommand 'python'
$pythonArgs = @('-m', 'http.server')
if ($python) {
  & $python -c "import http.server" 2>$null
  if ($LASTEXITCODE -ne 0) { $python = $null }
}
if (-not $python) {
  $pyLauncher = Get-RealCommand 'py'
  if ($pyLauncher) {
    & $pyLauncher -3 -c "import http.server" 2>$null
    if ($LASTEXITCODE -eq 0) {
      $python = $pyLauncher
      $pythonArgs = @('-3', '-m', 'http.server')
    }
  }
}

if ($python) {
  $openUrl = "http://localhost:$port/index.html"
  Write-Host 'Python で起動します。'
  Write-Host $openUrl
  Open-AppBrowser $openUrl
  & $python @pythonArgs $port --bind 127.0.0.1
  exit $LASTEXITCODE
}

$node = Get-RealCommand 'node'
$npx = Get-RealCommand 'npx'
if ($node -and $npx) {
  Write-Host 'Node.js で起動できるか確認しています。'
  $env:CI = '1'
  & $npx --yes serve@14 --help 1>$null 2>$null
  if ($LASTEXITCODE -eq 0) {
    $openUrl = "http://localhost:$port/index.html"
    Write-Host 'Node.js（npx serve）で起動します。'
    Write-Host $openUrl
    Open-AppBrowser $openUrl
    & $npx --yes serve@14 . -l "127.0.0.1:$port" -n --no-port-switching
    exit $LASTEXITCODE
  }
  Write-Host 'Node.js はありましたが起動できなかったため、PowerShell で起動します。'
}

Start-StaticServer -ListenPort $port
exit 0
