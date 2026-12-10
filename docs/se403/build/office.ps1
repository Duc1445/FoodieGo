<#
.SYNOPSIS
  Word / PowerPoint helpers (COM).
  -UpdateToc <docx>                     update all fields (TOC), save, export <docx>.pdf
  -ExportSlides <pptx> -OutDir <dir>    export every slide as 1280x720 PNG (opened read-only)
#>
param(
  [string]$UpdateToc,
  [string]$ExportSlides,
  [string]$OutDir
)
$ErrorActionPreference = 'Stop'

if ($UpdateToc) {
  $path = (Resolve-Path -LiteralPath $UpdateToc).Path
  $pdf = [IO.Path]::ChangeExtension($path, '.pdf')
  $word = $null; $doc = $null
  try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $doc = $word.Documents.Open($path, $false, $false)
    $doc.Repaginate()
    foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
    [void]$doc.Fields.Update()
    foreach ($toc in $doc.TablesOfContents) { $toc.Update() }  # page numbers settle after the first pass
    $doc.Save()
    $doc.ExportAsFixedFormat($pdf, 17)  # wdExportFormatPDF
    Write-Host "Updated $path ($($doc.ComputeStatistics(2)) pages); PDF: $pdf"
  }
  finally {
    if ($doc) { $doc.Close(0) }
    if ($word) { $word.Quit() }
  }
}

if ($ExportSlides) {
  if (-not $OutDir) { throw '-ExportSlides needs -OutDir' }
  $path = (Resolve-Path -LiteralPath $ExportSlides).Path
  New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
  $out = (Resolve-Path -LiteralPath $OutDir).Path
  $ppt = $null; $pres = $null
  try {
    $ppt = New-Object -ComObject PowerPoint.Application
    # ReadOnly=-1, Untitled=0, WithWindow=0
    $pres = $ppt.Presentations.Open($path, -1, 0, 0)
    foreach ($s in $pres.Slides) {
      $s.Export((Join-Path $out ('slide-{0:D2}.png' -f $s.SlideIndex)), 'PNG', 1280, 720)
    }
    Write-Host "Exported $($pres.Slides.Count) slides to $out"
  }
  finally {
    if ($pres) { $pres.Close() }
    if ($ppt) { $ppt.Quit() }
  }
}
