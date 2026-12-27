# Sets up this repo on Windows. Safe to run again at any time.
#
#   powershell -ExecutionPolicy Bypass -File .\setup.ps1
#
# It changes two things outside this folder, both for the current user only: it installs mise
# (https://mise.jdx.dev), which downloads Bun and Node.js, and it adds mise's folders to Path.
# It also offers Microsoft's Visual C++ Redistributable when that is missing.

$ErrorActionPreference = 'Stop'
# Invoke-Step reads exit codes itself, so that it can print a hint.
$PSNativeCommandUseErrorActionPreference = $false
Set-Location -LiteralPath $PSScriptRoot

function Stop-Setup([string] $Problem, [string] $Fix) {
    Write-Host "`nSetup stopped: $Problem" -ForegroundColor Red
    Write-Host "Fix: $Fix"
    Write-Host 'Then run this script again.'
    exit 1
}

function Invoke-Step([string] $Name, [string] $Fix, [scriptblock] $Command) {
    Write-Host "`n> $Name" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) { Stop-Setup "'$Name' failed with exit code $LASTEXITCODE." $Fix }
}

function Test-VisualCpp {
    $key = 'HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64'
    return (Get-ItemProperty -Path $key -ErrorAction SilentlyContinue).Installed -eq 1
}

# mise runs our bash tasks with the Git Bash that comes with Git for Windows.
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Stop-Setup 'git is not on Path.' 'Run "winget install Git.Git", then open a new terminal.'
}

# Cloudflare's local runtime, workerd.exe, crashes on startup without this.
if (-not (Test-VisualCpp)) {
    Write-Host "`n> Install the Visual C++ Redistributable (Windows asks for permission)" -ForegroundColor Cyan
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install --exact --id Microsoft.VCRedist.2015+.x64
    }
    if (-not (Test-VisualCpp)) {
        Stop-Setup 'The Visual C++ Redistributable is missing.' 'Install https://aka.ms/vc14/vc_redist.x64.exe'
    }
}

# The official installer checks the download, updates an older mise, and skips what is already done.
# With the shims folder on Path, bun and node work in every terminal and editor, so this needs no
# line in a PowerShell profile. https://mise.jdx.dev/shell-setup.html#windows
$mise = Get-Command mise -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($mise -and $mise.Source -ne (Join-Path $HOME '.local\bin\mise.exe')) {
    Write-Host "`n> Keep the mise you already have: $($mise.Source)" -ForegroundColor Cyan
} else {
    Write-Host "`n> Install or update mise" -ForegroundColor Cyan
    $env:MISE_INSTALL_SHIMS_PATH = '1'
    $env:MISE_INSTALL_HELP = '0'
    try {
        Invoke-RestMethod https://mise.run/powershell | Invoke-Expression
    } catch {
        Stop-Setup "mise did not install. $_" 'Check your internet connection, or see https://mise.jdx.dev/installing-mise.html#windows'
    }
}

Invoke-Step 'Trust mise.toml' 'Read the message above.' { mise trust }
Invoke-Step 'Install Bun and Node.js' 'Check your internet connection.' { mise install }
# mise install already does this, but only warns when it fails.
Invoke-Step 'Install dependencies' 'Read the message above. If a file is in use, stop "mise run dev" first.' {
    mise exec -- bun install --frozen-lockfile
}
Invoke-Step 'Download the Effect and Alchemy source into reference-repos' 'Check your internet connection.' {
    mise run sync-repos
}

Write-Host "`nReady." -ForegroundColor Green
Write-Host 'Open a new terminal in this folder, so that it finds mise (restart VS Code if you use its terminal). Then run:'
Write-Host "`n    mise run dev`n" -ForegroundColor Green
Write-Host 'Open http://localhost:1337 and log in as dev@example.com with the password local-dev-password.'
