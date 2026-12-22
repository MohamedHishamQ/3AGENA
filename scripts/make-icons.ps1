# Generate Agina POS icons from assets/images/logo.jpg
# - assets/icon.png : 256x256 PNG (runtime window icon)
# - build/icon.ico  : multi-size ICO for the NSIS installer / EXE (electron-builder)

Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'assets\images\logo.jpg'
if (!(Test-Path $src)) { $src = Join-Path $root 'assets\images\logo.png' }
if (!(Test-Path $src)) { Write-Error 'assets/images/logo.(jpg|png) not found'; exit 1 }

$bytes = [System.IO.File]::ReadAllBytes($src)
$ms = New-Object System.IO.MemoryStream(,$bytes)
$source = [System.Drawing.Image]::FromStream($ms)

# Square crop centered
$side = [Math]::Min($source.Width, $source.Height)
$cropRect = New-Object System.Drawing.Rectangle ((($source.Width - $side) / 2), (($source.Height - $side) / 2), $side, $side)

$buildDir = Join-Path $root 'build'
New-Item -ItemType Directory -Force -Path $buildDir | Out-Null

function New-IconBitmap([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($source, (New-Object System.Drawing.Rectangle 0,0,$size,$size), $cropRect, 'Pixel')
  $g.Dispose()
  return $bmp
}

# 1) PNG 256x256
$png256 = New-IconBitmap 256
$pngPath = Join-Path $root 'assets\icon.png'
if ([System.IO.File]::Exists($pngPath)) { Remove-Item $pngPath -Force }
$png256.Save($pngPath, [System.Drawing.Imaging.ImageFormat]::Png)
$png256.Dispose()

# 2) Multi-size ICO
$sizes = 16, 32, 48, 64, 128, 256
$bitmaps = @{}
foreach ($s in $sizes) { $bitmaps[$s] = New-IconBitmap $s }

$icoPath = Join-Path $buildDir 'icon.ico'
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)

# ICONDIR
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)
$offset = 6 + ($sizes.Count * 16)
$entries = @()
foreach ($s in $sizes) {
  $pngStream = New-Object System.IO.MemoryStream
  $bmp = $bitmaps[$s]
  $bmp.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngBytes = $pngStream.ToArray()
  $pngStream.Dispose()
  $entries += ,@($s, $pngBytes, $offset)
  $offset += $pngBytes.Length
}
# ICONDIRENTRY for each (256 is encoded as 0)
foreach ($e in $entries) {
  $s = $e[0]
  $encoded = $(if ($s -ge 256) { 0 } else { $s })
  $bw.Write([Byte]$encoded)
  $bw.Write([Byte]$encoded)
  $bw.Write([Byte]0); $bw.Write([Byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$e[1].Length)
  $bw.Write([UInt32]$e[2])
}
foreach ($e in $entries) { $bw.Write($e[1]) }

$bw.Dispose(); $fs.Dispose()
foreach ($k in $sizes) { $bitmaps[$k].Dispose() }
$source.Dispose(); $ms.Dispose()

Write-Host "Wrote $pngPath and $icoPath"
