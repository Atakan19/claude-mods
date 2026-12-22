# Builds the Claude plugin on Windows and opens it: the Stream Deck app then asks whether to install it.
param([switch]$BuildOnly)
$ErrorActionPreference = 'Stop'
$name = 'com.atakan19.claude.sdPlugin'
$source = Join-Path $PSScriptRoot $name
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'

# The helper is compiled here, with what Windows brings along: no program from elsewhere is run.
$bin = Join-Path $source 'bin'
New-Item -ItemType Directory -Force $bin | Out-Null
& "$framework\csc.exe" /nologo /optimize /target:exe "/out:$bin\claude-window.exe" "/reference:$framework\WPF\UIAutomationClient.dll" "/reference:$framework\WPF\UIAutomationTypes.dll" "/reference:$framework\WPF\WindowsBase.dll" (Join-Path $PSScriptRoot 'helper\claude-window.cs')
if ($LASTEXITCODE -ne 0) { throw 'The helper did not compile.' }

$package = Join-Path $PSScriptRoot 'com.atakan19.claude.streamDeckPlugin'
if (Test-Path $package) { Remove-Item $package }
# Compress-Archive of Windows PowerShell writes backslashes into the names, which the app does not read.
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open($package, 'Create')
try {
    foreach ($file in Get-ChildItem -Recurse -File $source) {
        $entry = $name + $file.FullName.Substring($source.Length).Replace('\', '/')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $entry)
    }
} finally { $zip.Dispose() }
Write-Output "Built: $package"
if (-not $BuildOnly) { Start-Process $package }
