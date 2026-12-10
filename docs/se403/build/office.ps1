<#
.SYNOPSIS
  Word / PowerPoint helpers (COM).
  -UpdateToc <docx> [-PdfOut <pdf>]     update all fields (TOC), save, export PDF
                                        (default: docs/se403/build/out/<docx name>.pdf)
  -ExportSlides <pptx> -OutDir <dir>    export every slide as 1280x720 PNG (opened read-only)
#>
param(
  [string]$UpdateToc,
  [string]$ExportSlides,
  [string]$OutDir,
  [string]$PdfOut
)
$ErrorActionPreference = 'Stop'

if ($UpdateToc) {
  $path = (Resolve-Path -LiteralPath $UpdateToc).Path
  if ($PdfOut) { $pdf = [IO.Path]::GetFullPath($PdfOut) }
  else { $pdf = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ('out\' + [IO.Path]::GetFileNameWithoutExtension($path) + '.pdf'))) }
  New-Item -ItemType Directory -Force -Path (Split-Path $pdf) | Out-Null
  $word = $null; $doc = $null
  try {
    $word = New-Object -ComObject Word.Application
    $word.Visible = $false
    $word.DisplayAlerts = 0
    $doc = $word.Documents.Open($path, $false, $false)
    $doc.Repaginate()
    [void]$doc.Fields.Update()   # SEQ captions, TOC, list of figures, list of tables
    # TOC and lists change the page count, which moves the page numbers they print: update until the count settles
    $pages = 0
    for ($pass = 0; $pass -lt 4; $pass++) {
      foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
      foreach ($tof in $doc.TablesOfFigures) { $tof.Update() }
      $doc.Repaginate()
      $now = $doc.ComputeStatistics(2)
      if ($now -eq $pages) { break }
      $pages = $now
    }
    $doc.Save()
    $doc.ExportAsFixedFormat($pdf, 17)  # wdExportFormatPDF
    Write-Host "Updated $path ($($doc.ComputeStatistics(2)) pages); PDF: $pdf"
  }
  finally {
    try { if ($doc) { $doc.Close(0) } } catch {}
    try { if ($word) { $word.Quit() } } catch {}
    foreach ($o in @($doc, $word)) { if ($o) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($o) } }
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
    try { if ($pres) { $pres.Close() } } catch {}
    try { if ($ppt) { $ppt.Quit() } } catch {}
    foreach ($o in @($pres, $ppt)) { if ($o) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($o) } }
  }
}
