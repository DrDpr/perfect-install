import { spawn } from 'node:child_process';
import { tool } from './tools.mjs';

// Shows one Windows notification, described by the PFI_* variables ping.mjs sets. Runs as its own process:
// PowerShell does nothing when started detached, and a normal child dies with pfi. This one outlives pfi and waits.
// Windows drops notifications from senders it doesn't know, so the first one adds pfi's name and icon for this user
// (one registry key, HKCU\Software\Classes\AppUserModelId\perfect-install).
// Success uses Windows' calendar sound. Failure uses its email sound and stays up longer.
const PS = `
$bad = [bool]$env:PFI_BAD
Add-Type -AssemblyName System.Drawing
$pic = ''
try { if ($env:PFI_EXE -and (Test-Path -LiteralPath $env:PFI_EXE)) { [System.Drawing.Icon]::ExtractAssociatedIcon($env:PFI_EXE).ToBitmap().Save($env:PFI_ICON); $pic = $env:PFI_ICON } } catch { }
try {
  $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
  $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
  function Esc($s) { [System.Security.SecurityElement]::Escape($s) }
  $img = if ($pic) { '<image placement="appLogoOverride" src="' + (Esc $pic) + '"/>' }
  $log = if ($env:PFI_LOG) { '<actions><action content="Open the log" activationType="protocol" arguments="' + (Esc $env:PFI_LOG) + '"/></actions>' }
  $long = if ($bad) { ' duration="long"' }
  $sound = '<audio src="ms-winsoundevent:Notification.' + $(if ($bad) { 'Mail' } else { 'Reminder' }) + '"/>'
  $x = New-Object Windows.Data.Xml.Dom.XmlDocument
  $x.LoadXml('<toast' + $long + '><visual><binding template="ToastGeneric"><text>' + (Esc $env:PFI_TITLE) + '</text><text>' + (Esc $env:PFI_TEXT) + '</text>' + $img + '</binding></visual>' + $log + $sound + '</toast>')
  $t = New-Object Windows.UI.Notifications.ToastNotification $x
  $t.Group = 'pfi'; $t.Tag = 'pfi'
  $key = 'HKCU:\\Software\\Classes\\AppUserModelId\\perfect-install'
  if (-not (Test-Path $key)) { $null = New-Item $key -Force; Set-ItemProperty $key DisplayName 'perfect-install' }
  try { if ($env:PFI_OWN_ICON -and (Get-ItemProperty $key).IconUri -ne $env:PFI_OWN_ICON) { Set-ItemProperty $key IconUri $env:PFI_OWN_ICON } } catch { }
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('perfect-install').Show($t)
  Start-Sleep -Seconds 3
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  $n = New-Object System.Windows.Forms.NotifyIcon
  $n.Icon = [System.Drawing.SystemIcons]::Information
  $n.BalloonTipIcon = if ($bad) { 'Error' } else { 'Info' }
  $n.BalloonTipTitle = $env:PFI_TITLE; $n.BalloonTipText = $env:PFI_TEXT; $n.Visible = $true
  $n.ShowBalloonTip(6000); Start-Sleep -Seconds 6; $n.Dispose()
}`;

spawn(tool('powershell'), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
