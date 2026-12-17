# Veyra – Fortschrittsfenster beim Update.
# Veyra startet dieses Skript beim Schließen (aus einer Kopie im Temp-Ordner, Angaben in update.json). Es wartet, bis Veyra
# ganz zu ist, startet das neue Setup still und zeigt so lange ein Fenster im Veyra-Look mit Fortschritt.
# Das Setup startet Veyra danach selbst wieder (--force-run). Fortschritt = Größe des Programmordners
# (alte Version wird erst entfernt, dann die neue entpackt); als Notlösung nach Zeit.
param(
  [string]$Setup,
  [string]$SetupArgs = '',
  [int]$WaitPid = 0,
  [string]$InstallDir,
  [string]$From = '',
  [string]$To = '',
  [string]$Font = '',
  [switch]$DryRun,
  # Alle Angaben als JSON-Datei (so startet Veyra das Fenster – keine Sonderzeichen-Probleme in der Befehlszeile)
  [string]$Config = '',
  # nur für Tests: Bild des Fensters nach 3 s hier speichern
  [string]$Snapshot = ''
)

$ErrorActionPreference = 'Stop'
if ($Config -and (Test-Path $Config)) {
  $c = Get-Content -Raw -Encoding UTF8 $Config | ConvertFrom-Json
  $Setup = $c.setup; $SetupArgs = $c.setupArgs; $WaitPid = [int]$c.waitPid; $InstallDir = $c.installDir
  $From = $c.from; $To = $c.to; $Font = $c.font; if ($c.dryRun) { $DryRun = [switch]$true }
}
# Texte in Veyras Sprache (kommen aus update.json; fehlt etwas, bleibt es deutsch)
$T = @{
  title = 'Veyra wird aktualisiert'; waiting = 'Warte, bis Veyra geschlossen ist …'; removing = 'Alte Version wird entfernt …'
  installing = 'Neue Version wird installiert …'; failedTitle = 'Update hat nicht geklappt'
  failed = 'Das Setup meldet Fehler {code}. Starte das Setup notfalls von Hand.'; done = 'Fertig – Veyra startet gleich neu …'
}
if ($Config -and $c -and $c.texts) { foreach ($p in $c.texts.PSObject.Properties) { if ($p.Value) { $T[$p.Name] = [string]$p.Value } } }
$logFile = Join-Path $PSScriptRoot 'update-window.log'
function Write-Log([string]$text) { try { Add-Content -Path $logFile -Value ("{0:s} {1}" -f (Get-Date), $text) -Encoding UTF8 } catch {} }
Write-Log "Start: $Setup $SetupArgs (warte auf $WaitPid, Ordner $InstallDir, Probelauf $DryRun)"

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Veyra wird aktualisiert" Width="440" Height="208" WindowStyle="None" AllowsTransparency="True"
        Background="Transparent" ResizeMode="NoResize" WindowStartupLocation="CenterScreen" Topmost="True" ShowInTaskbar="True">
  <Border x:Name="Card" CornerRadius="18" Background="#F20D1220" BorderBrush="#1FFFFFFF" BorderThickness="1" Margin="14">
    <Border.Effect>
      <DropShadowEffect BlurRadius="28" ShadowDepth="6" Opacity="0.55" Color="#000000"/>
    </Border.Effect>
    <Grid Margin="26,22,26,22">
      <Grid.RowDefinitions>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="*"/>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="Auto"/>
      </Grid.RowDefinitions>
      <StackPanel Orientation="Horizontal" Grid.Row="0">
        <Border Width="30" Height="30" CornerRadius="9" Background="#260A84FF" Margin="0,0,12,0">
          <Canvas Width="16" Height="14">
            <Rectangle Canvas.Left="0" Canvas.Top="0" Width="12" Height="3" RadiusX="1.5" RadiusY="1.5" Fill="#3D9BFF"/>
            <Rectangle Canvas.Left="4" Canvas.Top="5.5" Width="12" Height="3" RadiusX="1.5" RadiusY="1.5" Fill="#F5F7FB"/>
            <Rectangle Canvas.Left="0" Canvas.Top="11" Width="9" Height="3" RadiusX="1.5" RadiusY="1.5" Fill="#FF4D5E"/>
          </Canvas>
        </Border>
        <TextBlock x:Name="Title" Text="Veyra wird aktualisiert" Foreground="#F5F7FB" FontSize="16" FontWeight="SemiBold" VerticalAlignment="Center"/>
      </StackPanel>
      <TextBlock x:Name="Sub" Grid.Row="1" Margin="42,2,0,0" Foreground="#8A93A6" FontSize="12.5"/>
      <Grid Grid.Row="3" Margin="0,0,0,10">
        <Grid.ColumnDefinitions>
          <ColumnDefinition Width="*"/>
          <ColumnDefinition Width="Auto"/>
        </Grid.ColumnDefinitions>
        <TextBlock x:Name="Status" Grid.Column="0" Text="Warte, bis Veyra geschlossen ist …" Foreground="#C9CFDC" FontSize="12.5"/>
        <TextBlock x:Name="Percent" Grid.Column="1" Text="" Foreground="#8A93A6" FontSize="12.5"/>
      </Grid>
      <Grid Grid.Row="4" Height="6" x:Name="Track">
        <Border CornerRadius="3" Background="#17FFFFFF"/>
        <Border x:Name="Fill" CornerRadius="3" HorizontalAlignment="Left" Width="0">
          <Border.Background>
            <LinearGradientBrush StartPoint="0,0" EndPoint="1,0">
              <GradientStop Color="#0A84FF" Offset="0"/>
              <GradientStop Color="#5AB0FF" Offset="1"/>
            </LinearGradientBrush>
          </Border.Background>
        </Border>
      </Grid>
      <Button x:Name="CloseBtn" Grid.Row="2" HorizontalAlignment="Right" VerticalAlignment="Bottom" Visibility="Collapsed" Content="Schließen"
              Foreground="#F5F7FB" Background="#1AFFFFFF" BorderThickness="0" Padding="16,6" Cursor="Hand">
        <Button.Template>
          <ControlTemplate TargetType="Button">
            <Border CornerRadius="15" Background="{TemplateBinding Background}" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
          </ControlTemplate>
        </Button.Template>
      </Button>
    </Grid>
  </Border>
</Window>
'@

$window = [Windows.Markup.XamlReader]::Parse($xaml)
$find = { param($n) $window.FindName($n) }
$titleText = & $find 'Title'
$sub = & $find 'Sub'
$status = & $find 'Status'
$percent = & $find 'Percent'
$fill = & $find 'Fill'
$track = & $find 'Track'
$closeBtn = & $find 'CloseBtn'
$window.Title = $T.title; $titleText.Text = $T.title; $status.Text = $T.waiting

# Veyra-Schrift Inter (Kopie im Temp-Ordner, damit der Programmordner frei bleibt)
if ($Font -and (Test-Path $Font)) {
  try {
    $dir = (Split-Path $Font -Parent).Replace('\', '/')
    $window.FontFamily = New-Object Windows.Media.FontFamily ([Uri]("file:///$dir/")), './#Inter'
  } catch { Write-Log "Schrift: $_" }
} else {
  $window.FontFamily = New-Object Windows.Media.FontFamily 'Segoe UI'
}
$sub.Text = if ($From -and $To) { "Version $From  →  $To" } elseif ($To) { "Version $To" } else { '' }
$window.Add_MouseLeftButtonDown({ try { $window.DragMove() } catch {} })
$closeBtn.Add_Click({ $window.Close() })

function Get-DirBytes([string]$path) {
  if (-not $path -or -not [IO.Directory]::Exists($path)) { return [int64]0 }
  $sum = [int64]0
  try {
    foreach ($f in [IO.Directory]::EnumerateFiles($path, '*', [IO.SearchOption]::AllDirectories)) {
      try { $sum += (New-Object IO.FileInfo $f).Length } catch {}
    }
  } catch {}
  return $sum
}

$state = @{
  Phase = 'wait'; Shown = 0.0; Target = 0.0; Started = $null; Proc = $null
  Expected = [Math]::Max([int64]1, (Get-DirBytes $InstallDir)); MinSeen = [int64]::MaxValue; WaitSince = Get-Date
  DoneAt = $null; LastScan = [datetime]::MinValue
}
Write-Log "Programmordner jetzt $($state.Expected) Bytes"

function Set-Progress([double]$p) {
  $state.Target = [Math]::Max($state.Target, [Math]::Min(1.0, $p))
}

$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(60)
$timer.Add_Tick({
  try {
    $now = Get-Date
    switch ($state.Phase) {
      'wait' {
        $alive = $false
        if ($WaitPid -gt 0) { $alive = [bool](Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) }
        Set-Progress 0.03
        if (-not $alive -or ($now - $state.WaitSince).TotalSeconds -gt 30) {
          $state.Started = $now
          $state.Phase = 'install'
          $status.Text = $T.removing
          if ($DryRun) {
            Write-Log 'Probelauf: Setup wird nicht gestartet'
          } else {
            $state.Proc = Start-Process -FilePath $Setup -ArgumentList $SetupArgs -PassThru
            Write-Log "Setup gestartet (PID $($state.Proc.Id))"
          }
        }
      }
      'install' {
        $t = ($now - $state.Started).TotalSeconds
        # Zeit als Untergrenze: nähert sich langsam 90 % (falls die Ordnergröße nichts verrät)
        Set-Progress (0.05 + 0.85 * (1 - [Math]::Exp(-$t / 25)))
        if ($DryRun) {
          Set-Progress ([Math]::Min(1.0, $t / 6))
          if ($t -gt 2) { $status.Text = $T.installing }
          if ($t -ge 6) { $state.Phase = 'done'; $state.DoneAt = $now }
        } else {
          if (($now - $state.LastScan).TotalMilliseconds -ge 600) {
            $state.LastScan = $now
            $bytes = Get-DirBytes $InstallDir
            if ($bytes -lt $state.MinSeen) { $state.MinSeen = $bytes }
            if ($state.MinSeen -lt $state.Expected * 0.5) {
              # alte Version ist weg → neue wird entpackt
              $part = ($bytes - $state.MinSeen) / [double][Math]::Max(1, $state.Expected - $state.MinSeen)
              if ($part -gt 0.02) { $status.Text = $T.installing }
              Set-Progress (0.15 + 0.82 * [Math]::Min(1.0, $part))
            } else {
              Set-Progress (0.15 * (1 - $bytes / [double]$state.Expected) / 0.5)
            }
          }
          if ($state.Proc.HasExited) {
            $code = $state.Proc.ExitCode
            Write-Log "Setup beendet mit $code"
            if ($code -eq 0) { $state.Phase = 'done'; $state.DoneAt = $now }
            else {
              $state.Phase = 'failed'
              $titleText.Text = $T.failedTitle
              $status.Text = $T.failed.Replace('{code}', [string]$code)
              $status.TextWrapping = 'Wrap'
              $percent.Text = ''
              $fill.Background = New-Object Windows.Media.SolidColorBrush ([Windows.Media.Color]::FromRgb(255, 77, 94))
              $closeBtn.Visibility = 'Visible'
            }
          }
        }
      }
      'done' {
        Set-Progress 1.0
        $status.Text = $T.done
        if (($now - $state.DoneAt).TotalSeconds -gt 2.6) { $timer.Stop(); $window.Close() }
      }
    }
    # Balken gleitet weich zum Ziel (nie rückwärts)
    $state.Shown += ($state.Target - $state.Shown) * 0.12
    if ($state.Target - $state.Shown -lt 0.002) { $state.Shown = $state.Target }
    $fill.Width = [Math]::Max(0, $track.ActualWidth * $state.Shown)
    if ($state.Phase -ne 'failed') { $percent.Text = '{0} %' -f [int][Math]::Round($state.Shown * 100) }
  } catch {
    Write-Log "Fehler: $_"
  }
})

$window.Add_ContentRendered({ $timer.Start() })
if ($Snapshot) {
  $snap = New-Object Windows.Threading.DispatcherTimer
  $snap.Interval = [TimeSpan]::FromSeconds(3)
  $snap.Add_Tick({
    $snap.Stop()
    $bmp = New-Object Windows.Media.Imaging.RenderTargetBitmap ([int]$window.ActualWidth), ([int]$window.ActualHeight), 96, 96, ([Windows.Media.PixelFormats]::Pbgra32)
    $bmp.Render($window.Content)
    $enc = New-Object Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($bmp))
    $fs = [IO.File]::Create($Snapshot); $enc.Save($fs); $fs.Close()
  })
  $snap.Start()
}
# Sicherheitsnetz: nach 10 Minuten zu, egal was ist
$guard = New-Object Windows.Threading.DispatcherTimer
$guard.Interval = [TimeSpan]::FromMinutes(10)
$guard.Add_Tick({ Write-Log 'Zeit abgelaufen'; $window.Close() })
$guard.Start()

[void]$window.ShowDialog()
Write-Log 'Fenster zu'
