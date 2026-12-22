# Builds the mouse plugin on Windows and installs it into Logi Options+.
# Without a .NET 10 SDK, Microsoft's is fetched into a temporary folder, checked and deleted again.
param([switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.IO.Compression.FileSystem

if (-not (Test-Path (Join-Path $env:ProgramFiles 'Logi\LogiPluginService\PluginApi.dll'))) { throw 'Logi Options+ with its plugin service is not installed.' }

$temp = Join-Path $env:TEMP ('cdeck-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
$dotnet = 'dotnet'
$sdks = if (Get-Command dotnet -ErrorAction SilentlyContinue) { & dotnet --list-sdks } else { @() }
New-Item -ItemType Directory $temp | Out-Null
try {
    if (-not ($sdks -match '^10\.')) {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $releases = Invoke-RestMethod -UseBasicParsing 'https://builds.dotnet.microsoft.com/dotnet/release-metadata/10.0/releases.json'
        $sdk = $releases.releases[0].sdk
        $file = $sdk.files | Where-Object { $_.name -eq 'dotnet-sdk-win-x64.zip' }
        Write-Output "Fetching the .NET SDK $($sdk.version) into $temp"
        $archive = Join-Path $temp 'sdk.zip'
        Invoke-WebRequest -UseBasicParsing $file.url -OutFile $archive
        if ((Get-FileHash $archive -Algorithm SHA512).Hash -ne $file.hash) { throw 'The SDK does not match the checksum Microsoft names.' }
        [IO.Compression.ZipFile]::ExtractToDirectory($archive, (Join-Path $temp 'sdk'))
        $dotnet = Join-Path $temp 'sdk\dotnet.exe'
        $env:DOTNET_ROOT = Join-Path $temp 'sdk'
    }
    # What the SDK would leave in the home folder goes with the temporary one.
    $env:DOTNET_CLI_HOME = $temp
    $env:NUGET_PACKAGES = Join-Path $temp 'packages'
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    $env:DOTNET_NOLOGO = '1'
    $env:DOTNET_GENERATE_ASPNET_CERTIFICATE = 'false'
    $env:DOTNET_ADD_GLOBAL_TOOLS_TO_PATH = 'false'
    & $dotnet build (Join-Path $PSScriptRoot 'src\ClaudeDeckPlugin.csproj') -c Release -nodeReuse:false -p:UseSharedCompilation=false -p:DebugType=none
    if ($LASTEXITCODE -ne 0) { throw 'The plugin did not compile.' }

    # Logi Options+ takes only packages with the checksums that Logitech's own tool writes into them.
    & $dotnet tool install LogiPluginTool --version 6.5.0.3944 --tool-path (Join-Path $temp 'tool')
    if ($LASTEXITCODE -ne 0) { throw 'Logitech''s packing tool could not be fetched.' }
    $tool = Join-Path $temp 'tool\logiplugintool.exe'
    $package = Join-Path $PSScriptRoot 'ClaudeDeck.lplug4'
    if (Test-Path $package) { Remove-Item $package }
    & $tool pack (Join-Path $PSScriptRoot 'bin') $package
    if ($LASTEXITCODE -ne 0) { throw 'The plugin could not be packed.' }
    if (-not $BuildOnly) {
        & $tool install $package
        if ($LASTEXITCODE -ne 0) { throw 'Logi Options+ did not take the plugin.' }
    }
} finally { Remove-Item -Recurse -Force $temp }
