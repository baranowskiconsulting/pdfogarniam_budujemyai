# pdfogarniam - integracja z Windows: "Otworz za pomoca" dla plikow PDF i pozycja w menu prawego przycisku.
# Rejestruje tylko dla biezacego uzytkownika (HKCU). NIE zmienia domyslnego programu do PDF:
# zeby PDF-y otwieraly sie dwuklikiem w pdfogarniam, wybierz to sam w "Otworz za pomoca > Zawsze".
# Uzycie:
#   powershell -ExecutionPolicy Bypass -File narzedzia\windows-otworz-za-pomoca.ps1 -Akcja dodaj [-Exe <sciezka do pdfogarniam.exe>]
#   powershell -ExecutionPolicy Bypass -File narzedzia\windows-otworz-za-pomoca.ps1 -Akcja usun
# Plik celowo bez polskich liter (PowerShell 5.1 czyta pliki bez BOM jako ANSI).
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('dodaj', 'usun')]
    [string]$Akcja,
    [string]$Exe
)

$ErrorActionPreference = 'Stop'
$Repo = Split-Path -Parent $PSScriptRoot
if (-not $Exe) { $Exe = Join-Path $Repo 'app\src-tauri\target\debug\pdfogarniam.exe' }

$NazwaApki = 'pdfogarniam'
$NazwaMenu = 'Otw' + [char]0x00F3 + 'rz w pdfogarniam'
$KluczApp = 'HKCU:\Software\Classes\Applications\pdfogarniam.exe'
$ProgId = 'pdfogarniam.pdf'
$KluczProgId = "HKCU:\Software\Classes\$ProgId"
$KluczOpenWith = 'HKCU:\Software\Classes\.pdf\OpenWithProgids'
$KluczMenu = 'HKCU:\Software\Classes\SystemFileAssociations\.pdf\shell\pdfogarniam'

# odswiezenie ikon i list "Otworz za pomoca" w Eksploratorze
Add-Type -Namespace Pdfogarniam -Name Powloka -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll")]
public static extern void SHChangeNotify(int wEventId, int uFlags, System.IntPtr dwItem1, System.IntPtr dwItem2);
'@

function Dodaj {
    if (-not (Test-Path $Exe)) { throw "Nie ma pliku: $Exe" }
    $Exe = (Resolve-Path $Exe).Path
    $polecenie = '"' + $Exe + '" "%1"'
    $ikona = '"' + $Exe + '",0'

    # 1) program na liscie "Otworz za pomoca"
    New-Item -Path "$KluczApp\shell\open\command" -Force | Out-Null
    Set-ItemProperty -Path $KluczApp -Name 'FriendlyAppName' -Value $NazwaApki
    Set-ItemProperty -Path "$KluczApp\shell\open\command" -Name '(default)' -Value $polecenie
    New-Item -Path "$KluczApp\DefaultIcon" -Force | Out-Null
    Set-ItemProperty -Path "$KluczApp\DefaultIcon" -Name '(default)' -Value $ikona
    New-Item -Path "$KluczApp\SupportedTypes" -Force | Out-Null
    Set-ItemProperty -Path "$KluczApp\SupportedTypes" -Name '.pdf' -Value ''

    # 2) typ pliku pdfogarniam.pdf podpiety pod .pdf jako mozliwy program (bez zmiany domyslnego)
    New-Item -Path "$KluczProgId\shell\open\command" -Force | Out-Null
    Set-ItemProperty -Path $KluczProgId -Name '(default)' -Value 'Dokument PDF'
    Set-ItemProperty -Path "$KluczProgId\shell\open" -Name 'FriendlyAppName' -Value $NazwaApki
    Set-ItemProperty -Path "$KluczProgId\shell\open\command" -Name '(default)' -Value $polecenie
    New-Item -Path "$KluczProgId\DefaultIcon" -Force | Out-Null
    Set-ItemProperty -Path "$KluczProgId\DefaultIcon" -Name '(default)' -Value $ikona
    New-Item -Path $KluczOpenWith -Force | Out-Null
    New-ItemProperty -Path $KluczOpenWith -Name $ProgId -Value '' -PropertyType String -Force | Out-Null

    # 3) "Otworz w pdfogarniam" w menu prawego przycisku na pliku PDF
    New-Item -Path "$KluczMenu\command" -Force | Out-Null
    Set-ItemProperty -Path $KluczMenu -Name '(default)' -Value $NazwaMenu
    Set-ItemProperty -Path $KluczMenu -Name 'Icon' -Value $ikona
    Set-ItemProperty -Path "$KluczMenu\command" -Name '(default)' -Value $polecenie

    [Pdfogarniam.Powloka]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
    Write-Host "Dodano pdfogarniam do 'Otworz za pomoca' dla plikow PDF ($Exe)."
    Write-Host "W menu prawego przycisku: 'Otworz w pdfogarniam' (Windows 11: Pokaz wiecej opcji albo Shift + prawy przycisk)."
    Write-Host "Domyslny program do PDF bez zmian. Zeby PDF otwieral sie dwuklikiem w pdfogarniam:"
    Write-Host "prawy przycisk na PDF > Otworz za pomoca > Wybierz inna aplikacje > pdfogarniam > Zawsze."
}

function Usun {
    foreach ($k in $KluczApp, $KluczProgId, $KluczMenu) {
        if (Test-Path $k) { Remove-Item -Path $k -Recurse -Force }
    }
    if (Test-Path $KluczOpenWith) {
        Remove-ItemProperty -Path $KluczOpenWith -Name $ProgId -ErrorAction SilentlyContinue
    }
    [Pdfogarniam.Powloka]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
    Write-Host 'Usunieto pdfogarniam z "Otworz za pomoca" i z menu prawego przycisku.'
}

if ($Akcja -eq 'dodaj') { Dodaj } else { Usun }
