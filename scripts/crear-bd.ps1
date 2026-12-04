# =============================================================================
# Rost-AI · Crea la base de datos local y el archivo .env
#
# Uso (desde la carpeta del proyecto):
#   powershell -ExecutionPolicy Bypass -File scripts\crear-bd.ps1
#
# Pide la contraseña del usuario "postgres" (la que pusiste al instalar PostgreSQL).
# Crea el usuario "rostai" (sin privilegios de superusuario) con una contraseña
# aleatoria, la base "rostai" y el archivo .env con llaves nuevas.
# La contraseña de postgres no se guarda en ningún lado.
# =============================================================================
$ErrorActionPreference = 'Stop'
$raiz = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $raiz '.env'

if (Test-Path $envPath) {
  Write-Host ".env ya existe. Si quieres crear todo de nuevo, renómbralo y vuelve a ejecutar este script." -ForegroundColor Yellow
  exit 1
}

$psql = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $psql) { Write-Host 'No encontré psql.exe en C:\Program Files\PostgreSQL.' -ForegroundColor Red; exit 1 }

$puerto = Read-Host 'Puerto de PostgreSQL [5432]'
if (-not $puerto) { $puerto = '5432' }
$seguro = Read-Host 'Contraseña del usuario postgres' -AsSecureString
$env:PGPASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro))

function Hex([int]$bytes) {
  $b = New-Object byte[] $bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
  -join ($b | ForEach-Object { $_.ToString('x2') })
}
$claveBd = Hex 18

try {
  & $psql.FullName -h localhost -p $puerto -U postgres -v ON_ERROR_STOP=1 -q -c "select 1" | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo conectar: revisa la contraseña y el puerto.' }

  $existe = & $psql.FullName -h localhost -p $puerto -U postgres -tAc "select 1 from pg_roles where rolname = 'rostai'"
  if ($existe -eq '1') {
    & $psql.FullName -h localhost -p $puerto -U postgres -v ON_ERROR_STOP=1 -q -c "alter role rostai with login nosuperuser password '$claveBd'"
  } else {
    & $psql.FullName -h localhost -p $puerto -U postgres -v ON_ERROR_STOP=1 -q -c "create role rostai login nosuperuser password '$claveBd'"
  }
  $bd = & $psql.FullName -h localhost -p $puerto -U postgres -tAc "select 1 from pg_database where datname = 'rostai'"
  if ($bd -ne '1') {
    & $psql.FullName -h localhost -p $puerto -U postgres -v ON_ERROR_STOP=1 -q -c "create database rostai owner rostai encoding 'UTF8'"
  }
  # Extensiones que necesita el esquema (requieren privilegios de postgres)
  & $psql.FullName -h localhost -p $puerto -U postgres -d rostai -v ON_ERROR_STOP=1 -q -c "create extension if not exists pgcrypto; create extension if not exists citext;"
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear la base de datos.' }
} finally {
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

$contenido = (Get-Content (Join-Path $raiz '.env.example') -Raw) `
  -replace 'DATABASE_URL=.*', "DATABASE_URL=postgres://rostai:$claveBd@localhost:$puerto/rostai" `
  -replace 'APP_LLAVE=.*', "APP_LLAVE=$(Hex 32)" `
  -replace 'BIOMETRIA_TOKEN=.*', "BIOMETRIA_TOKEN=$(Hex 24)"
[IO.File]::WriteAllText($envPath, $contenido, (New-Object Text.UTF8Encoding $false))

Write-Host ''
Write-Host 'Listo: base "rostai" creada y .env generado.' -ForegroundColor Green
Write-Host 'IMPORTANTE: guarda una copia de APP_LLAVE (en .env) en un lugar seguro. Sin ella no se pueden leer los rostros ni las API keys.' -ForegroundColor Yellow
Write-Host 'Siguiente paso: npm run db:migrar  y  npm run db:semilla'
