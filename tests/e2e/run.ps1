$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$cargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
if (Test-Path $cargoBin) {
    $env:Path = "$cargoBin;$env:Path"
}

if (-not (Get-Command "cl.exe" -ErrorAction SilentlyContinue)) {
    throw "Run this command from the Visual Studio Developer PowerShell so MSVC and the Windows SDK are available."
}

$tauriDriver = Join-Path $cargoBin "tauri-driver.exe"
if (-not (Test-Path $tauriDriver)) {
    throw "Install the official Tauri WebDriver with: cargo install tauri-driver --locked"
}

$edgePaths = @(
    (Join-Path ${env:ProgramFiles(x86)} "Microsoft\Edge\Application\msedge.exe"),
    (Join-Path $env:ProgramFiles "Microsoft\Edge\Application\msedge.exe")
)
$edgeExecutable = $edgePaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edgeExecutable) {
    throw "Microsoft Edge was not found. Install the stable Edge browser first."
}

$edgeVersion = (Get-Item $edgeExecutable).VersionInfo.ProductVersion
if ($edgeVersion -notmatch "^\d+\.\d+\.\d+\.\d+$") {
    throw "Could not determine the Microsoft Edge version."
}

$driverDirectory = Join-Path $env:LOCALAPPDATA "NewSiacDbManager\E2E\EdgeDriver\$edgeVersion"
$driverExecutable = Join-Path $driverDirectory "msedgedriver.exe"
$downloadDriver = -not (Test-Path $driverExecutable)
if (-not $downloadDriver) {
    $cachedSignature = Get-AuthenticodeSignature $driverExecutable
    $cachedVersion = (Get-Item $driverExecutable).VersionInfo.ProductVersion
    if (($cachedSignature.Status -ne "Valid") -or
        ($cachedSignature.SignerCertificate.Subject -notmatch "Microsoft") -or
        ($cachedVersion -ne $edgeVersion)) {
        throw "The cached EdgeDriver failed signature or version validation."
    }
}

if ($downloadDriver) {
    $workDirectory = Join-Path $env:TEMP "NewSiacDbManager-E2E-$edgeVersion-$PID"
    if (Test-Path $workDirectory) {
        throw "Temporary EdgeDriver path already exists; refusing to overwrite it."
    }

    New-Item -ItemType Directory -Path $workDirectory | Out-Null
    try {
        $archive = Join-Path $workDirectory "edgedriver.zip"
        $downloadUrl = "https://msedgedriver.microsoft.com/$edgeVersion/edgedriver_win64.zip"
        Invoke-WebRequest -Uri $downloadUrl -OutFile $archive
        Expand-Archive -LiteralPath $archive -DestinationPath $workDirectory

        $candidate = Get-ChildItem -LiteralPath $workDirectory -Filter "msedgedriver.exe" -File -Recurse |
            Select-Object -First 1 -ExpandProperty FullName
        if (-not (Test-Path $candidate)) {
            throw "The Microsoft EdgeDriver archive did not contain msedgedriver.exe."
        }

        $signature = Get-AuthenticodeSignature $candidate
        if (($signature.Status -ne "Valid") -or ($signature.SignerCertificate.Subject -notmatch "Microsoft")) {
            throw "The EdgeDriver signature could not be verified; refusing to use it."
        }

        New-Item -ItemType Directory -Path $driverDirectory -Force | Out-Null
        Copy-Item -LiteralPath $candidate -Destination $driverExecutable
    }
    finally {
        if (Test-Path $workDirectory) {
            Remove-Item -LiteralPath $workDirectory -Recurse -Force
        }
    }
}

$env:Path = "$cargoBin;$driverDirectory;$env:Path"

# TASK-015: diretório de dados isolado do app para o E2E. `LOCALAPPDATA`
# não isola o SQLite porque o Tauri resolve `%LOCALAPPDATA%\<identifier>`
# via `FOLDERID_LocalAppData` (API do Windows, não segue a variável do
# processo filho do tauri-driver). O app aceita override explícito via
# `NEW_SIAC_DATA_DIR` (perfil temporário, criado e removido aqui).
$e2eDataDir = Join-Path $env:TEMP "NewSiacDbManager-E2E-Data-$PID"
New-Item -ItemType Directory -Path $e2eDataDir -Force | Out-Null
$previousDataDir = $env:NEW_SIAC_DATA_DIR
$env:NEW_SIAC_DATA_DIR = $e2eDataDir

Push-Location $projectRoot
try {
    npm run tauri:app
    if ($LASTEXITCODE -ne 0) {
        throw "Tauri executable build failed with exit code $LASTEXITCODE."
    }

    node --test tests/e2e/diagnostics.e2e.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "Desktop E2E tests failed with exit code $LASTEXITCODE."
    }

    node --test tests/e2e/agenda.e2e.mjs
    if ($LASTEXITCODE -ne 0) {
        throw "Agenda E2E tests failed with exit code $LASTEXITCODE."
    }
}
finally {
    Pop-Location
    if ($null -eq $previousDataDir) {
        Remove-Item Env:NEW_SIAC_DATA_DIR -ErrorAction SilentlyContinue
    }
    else {
        $env:NEW_SIAC_DATA_DIR = $previousDataDir
    }
    if (Test-Path $e2eDataDir) {
        Remove-Item -LiteralPath $e2eDataDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
