# Local Windows stdio launcher. No profile, persistent environment or client config edits.
[CmdletBinding()]
param([switch]$LocalQwen, [switch]$LowMemory)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).ProviderPath
$entry = Join-Path $root 'dist\index.js'
if (!(Test-Path -LiteralPath $entry -PathType Leaf)) { throw 'Run npm run build in this checkout first.' }
$start = [System.Diagnostics.ProcessStartInfo]::new()
$start.UseShellExecute = $false
$start.WorkingDirectory = $root
$start.FileName = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$start.Arguments = '"dist\index.js"'
if ($LocalQwen -or $LowMemory) { throw 'Local inference is retired. Only archived fixture replay is supported.' }
$vars = $start.EnvironmentVariables
$directory = Join-Path $env:LOCALAPPDATA 'Alexandria\credentials'
$sources = @('openalex','exa')
if (Test-Path -LiteralPath (Join-Path $directory 'firecrawl.dpapi') -PathType Leaf) { $sources += 'firecrawl' }
foreach ($source in $sources) {
    $path = Join-Path $directory "$source.dpapi"
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing encrypted $source key for this user." }
    $secure = ConvertTo-SecureString -String ([IO.File]::ReadAllText($path))
    try {
        if (!$secure.Length) { throw "Empty $source credential" }
        $vars[($source.ToUpperInvariant() + '_API_KEY')] = [System.Net.NetworkCredential]::new('', $secure).Password
    } finally { $secure.Dispose() }
}
$vars['TRANSPORT'] = 'stdio'
$vars['ALEXANDRIA_WEB_SEARCH'] = 'exa'
$vars['ALEXANDRIA_OPEN_WEB'] = '1'
$vars['ALEXANDRIA_STATE_DB'] = ':memory:'
$vars['DOTENV_CONFIG_PATH'] = 'NUL'
$vars.Remove('TROVE_API_KEY')
$child = [System.Diagnostics.Process]::Start($start)
$vars.Clear()
try {
    $child.WaitForExit()
    exit $child.ExitCode
} finally { $child.Dispose() }
