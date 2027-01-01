# Installs @command@, the command line of @name@, for you alone: nothing here asks for an administrator.
#
#   irm @address@/install.ps1 | iex                                            install it, or bring it up to date
#   & ([scriptblock]::Create((irm @address@/install.ps1))) -Remove             take it away again
#
# What it writes:
#   %LOCALAPPDATA%\@command@         the program with everything it needs: nothing is built, and no package is fetched
#   %LOCALAPPDATA%\@command@\bin     what you type, put on your own PATH
#
# It runs on the Node.js you have (@needs@ or later). Where there is none, it fetches one for itself from nodejs.org,
# checks it against the sums published there, and keeps it in the folder above.
param([switch]$Remove)

function Install-CommandLine([switch]$Remove) {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'  # Windows PowerShell draws its progress bar slower than it downloads
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $command = '@command@'
  $address = '@address@'
  $archive = '@archive@'
  $sha256 = '@sha256@'
  $release = '@release@'
  $needs = '@needs@'
  $program = '@bin@'.Replace('/', '\')
  $nodeRelease = '@node@'

  # .NET's own, which is there however PowerShell was started: a command of a module is not
  function Get-Sum([string]$file) {
    $stream = [IO.File]::OpenRead($file)
    try { -join ([Security.Cryptography.SHA256]::Create().ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) } finally { $stream.Dispose() }
  }

  $kept = Join-Path $env:LOCALAPPDATA $command
  $bin = Join-Path $kept 'bin'
  $onPath = @([Environment]::GetEnvironmentVariable('Path', 'User') -split ';' | Where-Object { $_ })

  if ($Remove) {
    [Environment]::SetEnvironmentVariable('Path', (($onPath | Where-Object { $_ -ne $bin }) -join ';'), 'User')
    if (Test-Path $kept) { Remove-Item -Recurse -Force $kept }
    Write-Host "$command is removed. What it kept of your projects is yours: @folder@ in each of them, and in $HOME."
    return
  }

  $cpu = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
  $cpu = switch ($cpu) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { throw "There is no build of $command for $cpu." } }

  New-Item -ItemType Directory -Force (Join-Path $kept 'versions'), $bin | Out-Null
  $work = Join-Path $kept ("work." + [IO.Path]::GetRandomFileName())
  New-Item -ItemType Directory $work | Out-Null
  try {
    # The file node itself is, when it is recent enough: a version manager's stand-in answers by the folder it is called from
    $node = $null
    $here = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($here) {
      $is, $at = & $here.Source -p 'process.versions.node + String.fromCharCode(10) + process.execPath'
      if ($is -and [version]$is -ge [version]$needs) { $node = $at }
    }
    if (-not $node) {
      $node = Join-Path $kept "node\$nodeRelease\node.exe"
      if (-not (Test-Path $node)) {
        $mirror = if ($env:NODEJS_ORG_MIRROR) { $env:NODEJS_ORG_MIRROR } else { 'https://nodejs.org/dist' }
        $name = "node-v$nodeRelease-win-$cpu"
        $from = "$mirror/v$nodeRelease"
        Write-Host "Node.js $needs or later is not here: fetching $nodeRelease from $mirror, for $command alone."
        Invoke-WebRequest -UseBasicParsing "$from/$name.zip" -OutFile "$work\node.zip"
        Invoke-WebRequest -UseBasicParsing "$from/SHASUMS256.txt" -OutFile "$work\sums"
        $sum = [regex]::Match([IO.File]::ReadAllText("$work\sums"), "(?m)^([0-9a-f]{64})  $([regex]::Escape("$name.zip"))\r?$")
        if (-not $sum.Success -or (Get-Sum "$work\node.zip") -ne $sum.Groups[1].Value) {
          throw "What came from $from is not what its sums say. Nothing was installed."
        }
        & "$env:SystemRoot\System32\tar.exe" -xf "$work\node.zip" -C $work "$name/node.exe" "$name/LICENSE"
        if ($LASTEXITCODE -ne 0) { throw 'Node.js could not be unpacked. Nothing was installed.' }
        if (Test-Path "$kept\node") { Remove-Item -Recurse -Force "$kept\node" }
        New-Item -ItemType Directory -Force (Join-Path $kept 'node') | Out-Null
        Move-Item "$work\$name" (Join-Path $kept "node\$nodeRelease")
      }
    }

    $place = Join-Path $kept "versions\$($archive -replace '\.tgz$', '')"
    if (-not (Test-Path $place)) {
      Invoke-WebRequest -UseBasicParsing "$address/install/$archive" -OutFile "$work\$archive"
      if ((Get-Sum "$work\$archive") -ne $sha256) {
        throw "What came from $address is not what it says it gives. Nothing was installed: try again."
      }
      New-Item -ItemType Directory "$work\new" | Out-Null
      & "$env:SystemRoot\System32\tar.exe" -xzf "$work\$archive" -C "$work\new"
      if ($LASTEXITCODE -ne 0) { throw "$command could not be unpacked. Nothing was installed." }
      # What a computer may be too old for is loaded once, before anything is put in place of what works
      & $node "$work\new\check.cjs"
      if ($LASTEXITCODE -ne 0) { throw "$command does not run on this computer, so nothing was changed." }
      Move-Item "$work\new" $place
    }

    # Written the way cmd.exe reads it: a folder can be named in any language
    Set-Content -Encoding Oem -Path (Join-Path $bin "$command.cmd") -Value "@`"$node`" `"$place\$program`" %*"
    # The version before this one may still be running somewhere: it goes with the next
    Get-ChildItem (Join-Path $kept 'versions') -Directory |
      Where-Object { $_.FullName -ne $place -and $_.LastWriteTime -lt (Get-Date).AddDays(-1) } |
      ForEach-Object { Remove-Item -Recurse -Force $_.FullName -ErrorAction SilentlyContinue }

    Write-Host "$command $release is installed."
    if ($env:GITHUB_PATH) { Add-Content -Encoding utf8 $env:GITHUB_PATH $bin }
    elseif ($onPath -notcontains $bin) { [Environment]::SetEnvironmentVariable('Path', ((@($bin) + $onPath) -join ';'), 'User') }
    if (($env:Path -split ';') -notcontains $bin) { $env:Path = "$bin;$env:Path" }
    Write-Host ''
    Write-Host "Next, in a repository of yours:  $command open"
    Write-Host "Or without a browser:            $command analyze"
  } finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
  }
}

# Nothing runs before the whole of it has arrived
Install-CommandLine -Remove:$Remove
