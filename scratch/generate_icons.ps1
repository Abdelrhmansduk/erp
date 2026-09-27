Add-Type -AssemblyName System.Drawing

$srcPath = "C:\Users\abdo1\.gemini\antigravity-ide\brain\a85bcc6c-639b-46d7-a15c-d806f78dfd0d\.user_uploaded\media_1790509537020.jpg"
$baseRes = "c:\Users\abdo1\OneDrive - University of the People\erp\erp_mobile\android\app\src\main\res"

$sizes = [ordered]@{
    "mipmap-mdpi" = 48
    "mipmap-hdpi" = 72
    "mipmap-xhdpi" = 96
    "mipmap-xxhdpi" = 144
    "mipmap-xxxhdpi" = 192
}

$img = [System.Drawing.Image]::FromFile($srcPath)

foreach ($folder in $sizes.Keys) {
    $dim = $sizes[$folder]
    $destDir = Join-Path $baseRes $folder
    if (-not (Test-Path $destDir)) { 
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null 
    }
    $destFile = Join-Path $destDir "ic_launcher.png"
    
    $bmp = New-Object System.Drawing.Bitmap $dim, $dim
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.DrawImage($img, 0, 0, $dim, $dim)
    $g.Dispose()
    
    $bmp.Save($destFile, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    Write-Host "Generated: $destFile ($dim x $dim)"
}

# Assets icon 512x512
$assetsDir = "c:\Users\abdo1\OneDrive - University of the People\erp\erp_mobile\assets\icons"
if (-not (Test-Path $assetsDir)) { 
    New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null 
}
$bmp512 = New-Object System.Drawing.Bitmap 512, 512
$g512 = [System.Drawing.Graphics]::FromImage($bmp512)
$g512.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g512.DrawImage($img, 0, 0, 512, 512)
$g512.Dispose()
$bmp512.Save((Join-Path $assetsDir "app_icon.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp512.Dispose()

# Web favicon and icon
$publicDir = "c:\Users\abdo1\OneDrive - University of the People\erp\public"
$bmpWeb = New-Object System.Drawing.Bitmap 192, 192
$gWeb = [System.Drawing.Graphics]::FromImage($bmpWeb)
$gWeb.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$gWeb.DrawImage($img, 0, 0, 192, 192)
$gWeb.Dispose()
$bmpWeb.Save((Join-Path $publicDir "icon-192.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmpWeb.Dispose()

$img.Dispose()
Write-Host "SUCCESS: All icons generated!"
