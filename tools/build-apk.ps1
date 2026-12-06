# 二十四节气3D · 重新打包 APK
# 作用：把项目根的 index.html / css / js / vendor 全量同步进安卓壳，重新生成 APK
# 说明：assets 用 jar 以正斜杠路径写入，绕开 aapt2 在 Windows 上写反斜杠的问题
param([switch]$Quiet)

$ErrorActionPreference = 'Continue'
$proj  = Split-Path -Parent $PSScriptRoot          # 项目根目录（本脚本在 tools 下）
$b     = 'D:\android-build'
$bt    = "$b\sdk\build-tools\34.0.0"
$jar   = "$b\sdk\platforms\android-35\android.jar"
$app   = "$b\app"
$out   = "$b\out"
$stage = "$b\stage"
$ks    = "$b\htq-release.jks"
$verCode = '7'
$verName = '1.6'

function Die($msg) { Write-Host ("[失败] " + $msg) -ForegroundColor Red; exit 1 }
function Info($msg) { if (-not $Quiet) { Write-Host ("[·] " + $msg) } }

if (-not (Test-Path "$bt\aapt2.exe")) { Die '未找到构建工具，请确认 D:\android-build 未被删除' }

# 1) 全量同步前端资源（css 整个目录、js 整个目录、vendor 里的三方库）
Info '同步前端文件'
Remove-Item $stage -Recurse -Force -ErrorAction SilentlyContinue
$www = "$stage\assets\www"
New-Item -ItemType Directory -Force -Path "$www\css", "$www\js", "$www\vendor" | Out-Null
Copy-Item "$proj\index.html" "$www\index.html" -Force
Copy-Item "$proj\css\*.css" "$www\css\" -Force
Copy-Item "$proj\js\*.js"   "$www\js\"   -Force
Copy-Item "$proj\vendor\three.module.js" "$www\vendor\three.module.js" -Force

# 自检一：index.html 里引用的每个本地资源都必须在 stage 里，少一个手机上就是白屏
$html = Get-Content "$proj\index.html" -Raw -Encoding UTF8
$refs = [regex]::Matches($html, '(?:href|src)="((?:css|js|vendor)/[^"?]+)(?:\?[^"]*)?"') | ForEach-Object { $_.Groups[1].Value }
foreach ($r in $refs) {
  if (-not (Test-Path (Join-Path $www ($r -replace '/', '\')))) { Die ('漏同步：' + $r) }
}
foreach ($must in @('js\app.js', 'js\weatherfx.js', 'js\search.js', 'js\timeline.js', 'js\absorb.js', 'js\sun.js', 'vendor\three.module.js')) {
  if (-not (Test-Path (Join-Path $www $must))) { Die ('缺文件：' + $must) }
}
Info ('资源自检通过，index.html 引用 ' + $refs.Count + ' 个本地文件')

Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path "$out\classes", "$out\dex" | Out-Null

$env:JAVA_HOME = "$b\jdk"
$env:PATH = "$b\jdk\bin;$bt;$env:PATH"

# 2) 编译资源
Info '编译资源'
& "$bt\aapt2.exe" compile --dir "$app\res" -o "$out\res.zip" | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'aapt2 compile' }

# 3) 链接清单（assets 不在这里加）
#    清单里写死的 versionCode / versionName 会盖掉命令行参数，先按脚本变量回写
$mf = "$app\AndroidManifest.xml"
$mt = Get-Content $mf -Raw -Encoding UTF8
$mt = $mt -replace 'android:versionCode="\d+"', ('android:versionCode="' + $verCode + '"')
$mt = $mt -replace 'android:versionName="[^"]*"', ('android:versionName="' + $verName + '"')
[System.IO.File]::WriteAllText($mf, $mt, (New-Object System.Text.UTF8Encoding($true)))
Info '链接清单'
& "$bt\aapt2.exe" link -o "$out\base.apk" -I "$jar" --manifest "$app\AndroidManifest.xml" --min-sdk-version 24 --target-sdk-version 34 --version-code $verCode --version-name $verName "$out\res.zip" | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'aapt2 link' }

# 4) 编译 Java
Info '编译 Java'
& "$b\jdk\bin\javac.exe" -encoding UTF-8 -source 8 -target 8 -nowarn -classpath "$jar" -d "$out\classes" "$app\src\com\htq\solarterms\MainActivity.java" 2>$null
if (-not (Test-Path "$out\classes\com\htq\solarterms\MainActivity.class")) { Die 'javac' }

# 5) 转 dex
Info '生成 dex'
& "$b\jdk\bin\jar.exe" cf "$out\classes.jar" -C "$out\classes" . | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'jar 打包 class' }
& "$b\jdk\bin\java.exe" -cp "$bt\lib\d8.jar" com.android.tools.r8.D8 --lib "$jar" --min-api 24 --output "$out\dex" "$out\classes.jar" 2>$null
if (-not (Test-Path "$out\dex\classes.dex")) { Die 'd8' }
$dxText = [System.Text.Encoding]::ASCII.GetString([System.IO.File]::ReadAllBytes("$out\dex\classes.dex"))
$missing = @()
Get-ChildItem "$out\classes" -Recurse -Filter *.class | ForEach-Object {
  $rel = $_.FullName.Substring("$out\classes".Length + 1).Replace('\', '/').Replace('.class', '')
  if (-not $dxText.Contains('L' + $rel + ';')) { $missing += $rel }
}
if ($missing.Count -gt 0) { Die ('dex 缺少类，装上会闪退: ' + ($missing -join ', ')) }

# 6) 合成：assets（正斜杠）+ classes.dex
Info '打包 assets 与 dex'
Copy-Item "$out\base.apk" "$out\unsigned.apk" -Force
& "$b\jdk\bin\jar.exe" uf "$out\unsigned.apk" -C $stage assets | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'jar 写入 assets' }
& "$b\jdk\bin\jar.exe" uf "$out\unsigned.apk" -C "$out\dex" classes.dex | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'jar 写入 dex' }

# 7) 对齐 + 签名
Info '对齐'
& "$bt\zipalign.exe" -f -p 4 "$out\unsigned.apk" "$out\aligned.apk" | Out-Null
if ($LASTEXITCODE -ne 0) { Die 'zipalign' }

Info '签名'
& "$b\jdk\bin\java.exe" -jar "$bt\lib\apksigner.jar" sign --ks $ks --ks-key-alias htq --ks-pass pass:htq123456 --key-pass pass:htq123456 --out "$out\signed.apk" "$out\aligned.apk" 2>$null
if ($LASTEXITCODE -ne 0) { Die 'apksigner sign' }

& "$b\jdk\bin\java.exe" -jar "$bt\lib\apksigner.jar" verify "$out\signed.apk" 2>$null
if ($LASTEXITCODE -ne 0) { Die '签名校验未通过' }

# 8) 自检二：路径必须是正斜杠，关键资源一个都不能少
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::OpenRead("$out\signed.apk")
$names = $z.Entries | ForEach-Object { $_.FullName }
$z.Dispose()
if ($names -match '\\') { Die '安装包内仍有反斜杠路径' }
foreach ($must in @('assets/www/index.html', 'assets/www/css/style.css', 'assets/www/css/timeline.css',
                    'assets/www/css/absorb.css', 'assets/www/css/search.css', 'assets/www/css/weatherfx.css',
                    'assets/www/js/app.js', 'assets/www/js/data.js', 'assets/www/js/solar.js', 'assets/www/js/sun.js',
                    'assets/www/js/timeline.js', 'assets/www/js/absorb.js', 'assets/www/js/search.js',
                    'assets/www/js/weatherfx.js', 'assets/www/vendor/three.module.js')) {
  if (-not ($names -contains $must)) { Die ('安装包内缺少 ' + $must) }
}

$target = Join-Path $proj 'solar-terms-3d.apk'
Copy-Item "$out\signed.apk" $target -Force
Copy-Item "$out\signed.apk" (Join-Path $proj ('solar-terms-3d-v' + $verName + '.apk')) -Force
$size = [math]::Round((Get-Item $target).Length / 1KB, 1)
Write-Host ("[完成] " + $target + "   " + $size + " KB   版本 " + $verName) -ForegroundColor Green
