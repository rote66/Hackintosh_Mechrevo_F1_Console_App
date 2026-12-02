param(
  [string]$Output,
  [string]$BuildRoot = 'build',
  [switch]$RestoreF12
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$python=Get-Command python3 -ErrorAction SilentlyContinue
if(-not $python){$python=Get-Command python -ErrorAction SilentlyContinue}
if(-not $python){throw 'Python 3 is required to package a full release archive'}
$args=@((Join-Path $PSScriptRoot 'build-release.py'),'--root',$root,'--build-root',$BuildRoot)
if($Output){
  $absOut=if([IO.Path]::IsPathRooted($Output)){$Output}else{[IO.Path]::GetFullPath((Join-Path (Get-Location).Path $Output))}
  $args += @('--output',$absOut)
}
if($RestoreF12){$args += @('--variant','rescue-f12')}
& $python.Source @args
if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
